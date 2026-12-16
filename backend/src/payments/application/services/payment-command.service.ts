import { Injectable, Inject, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import {
  type PaymentsRepository,
  PAYMENTS_REPOSITORY_PORT,
} from '../ports/payments-repository.port';
import {
  type PaymentGateway,
  PAYMENT_GATEWAY_PORT,
} from '../ports/payment-gateway.port';
import {
  type PaymentWorkflowPort,
  PAYMENT_WORKFLOW_PORT,
} from '../ports/payment-workflow.port';
import {
  type PaymentIdempotencyPort,
  PAYMENT_IDEMPOTENCY_PORT,
  type PaymentInitiationCache,
} from '../ports/payment-idempotency.port';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentAmount } from '../../domain/value-objects/payment-amount.vo';
import { TransactionReference } from '../../domain/value-objects/transaction-reference.vo';
import {
  PaymentMethod,
  PaymentStatus,
} from '../../domain/value-objects/payment-types.vo';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';
import { ConflictError } from '../../../shared/domain/errors/domain-error';
import {
  DOMAIN_EVENT_DISPATCHER,
  type DomainEventDispatcher,
} from '../../../shared/domain/events/domain-event-dispatcher';
import { PaymentNotificationService } from '../../../notifications/application/services/payment-notification.service';
import {
  USERS_REPOSITORY_PORT,
  type UsersRepositoryPort,
} from '../../../users/application/ports/users-repository.port';

/** A payment attempt that did not complete within this window is dead. */
const STALE_PAYMENT_ATTEMPT_MS = 30 * 60 * 1000;
/** An idempotency key without progress for this long belongs to a crash. */
const STALE_IDEMPOTENCY_MS = 2 * 60 * 1000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CONCURRENT_UPDATE_RETRIES = 3;

@Injectable()
export class PaymentCommandService {
  private readonly logger = new Logger(PaymentCommandService.name);

  constructor(
    @Inject(PAYMENTS_REPOSITORY_PORT)
    private readonly paymentsRepository: PaymentsRepository,
    @Inject(PAYMENT_GATEWAY_PORT)
    private readonly paymentGateway: PaymentGateway,
    @Inject(PAYMENT_WORKFLOW_PORT)
    private readonly paymentWorkflow: PaymentWorkflowPort,
    @Inject(PAYMENT_IDEMPOTENCY_PORT)
    private readonly paymentIdempotency: PaymentIdempotencyPort,
    @Inject(DOMAIN_EVENT_DISPATCHER)
    private readonly domainEventDispatcher: DomainEventDispatcher,
    private readonly paymentNotificationService: PaymentNotificationService,
    @Inject(USERS_REPOSITORY_PORT)
    private readonly usersRepository: UsersRepositoryPort,
  ) {}

  async initiatePayment(command: {
    bookingId: string;
    clientId: string;
    professionalId: string;
    amount: number;
    commissionRate?: number;
    method: PaymentMethod;
    callbackUrl?: string;
    successUrl?: string;
    cancelUrl?: string;
    idempotencyKey?: string;
  }): Promise<{
    payment: Payment;
    paymentUrl: string;
    gatewayReference: string;
  }> {
    const rawKey = command.idempotencyKey?.trim();
    if (!rawKey) {
      throw PaymentDomainError.idempotencyKeyRequired();
    }
    // Keys are namespaced per user: another account reusing (or guessing) the
    // same header value can neither replay nor block this client's payment.
    const idempotencyKey = this.scopeIdempotencyKey(command.clientId, rawKey);

    // Validate before touching any state so a rejected amount never leaves a
    // key or a payment behind.
    const amount = PaymentAmount.createWholeXof(command.amount);

    const claim = await this.paymentIdempotency.begin({
      key: idempotencyKey,
      scope: `payments:initiate:${command.clientId}`,
      requestHash: this.buildInitiationRequestHash(command),
      expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      staleAfterMs: STALE_IDEMPOTENCY_MS,
    });

    if (claim.outcome === 'conflict') {
      throw PaymentDomainError.idempotencyConflict();
    }
    if (claim.outcome === 'in_progress') {
      throw PaymentDomainError.idempotencyInProgress();
    }
    if (claim.outcome === 'replay') {
      const payment = await this.paymentsRepository.findById(
        claim.response.paymentId,
      );
      if (!payment) {
        throw PaymentDomainError.paymentNotFound(claim.response.paymentId);
      }
      return {
        payment,
        paymentUrl: claim.response.paymentUrl,
        gatewayReference: claim.response.gatewayReference,
      };
    }

    try {
      return await this.runInitiation(command, amount, idempotencyKey);
    } catch (error) {
      // Whatever went wrong, release the key: the client must be able to
      // retry instead of being locked out for 24 hours.
      await this.paymentIdempotency.fail(idempotencyKey).catch((failure) => {
        this.logger.error(
          `Unable to release idempotency key: ${String(failure)}`,
        );
      });
      throw error;
    }
  }

  private async runInitiation(
    command: {
      bookingId: string;
      clientId: string;
      professionalId: string;
      commissionRate?: number;
      method: PaymentMethod;
      amount: number;
      callbackUrl?: string;
      successUrl?: string;
      cancelUrl?: string;
    },
    amount: PaymentAmount,
    idempotencyKey: string,
  ): Promise<{
    payment: Payment;
    paymentUrl: string;
    gatewayReference: string;
  }> {
    const client = await this.usersRepository.findMeById(command.clientId);
    if (!client) {
      throw PaymentDomainError.unauthorizedAccess(command.clientId);
    }

    const existing = await this.paymentsRepository.findByBookingId(
      command.bookingId,
    );

    let payment: Payment;
    if (existing) {
      if (existing.clientId !== command.clientId) {
        throw PaymentDomainError.unauthorizedAccess(command.clientId);
      }
      if (!existing.amount.equals(amount)) {
        throw PaymentDomainError.invalidAmount(
          'Le montant de la reservation a change depuis la derniere tentative.',
        );
      }
      // A dead attempt may hide a payment the provider captured late: settle
      // that first instead of opening a second charge.
      await this.settleStaleAttemptIfPaid(existing);
      existing.retryAttempt({
        method: command.method,
        staleAfterMs: STALE_PAYMENT_ATTEMPT_MS,
      });
      payment = existing;
    } else {
      payment = Payment.create({
        id: randomUUID(),
        bookingId: command.bookingId,
        clientId: command.clientId,
        professionalId: command.professionalId,
        method: command.method,
        amount,
        commissionRate: command.commissionRate,
      });
    }

    payment.markAsProcessing(TransactionReference.generate('PAY'));
    await this.paymentsRepository.save(payment);
    this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
    payment.clearDomainEvents();

    const gatewayResponse = await this.paymentGateway.initiatePayment({
      amount: command.amount,
      currency: 'XOF', // FCFA
      description: `Paiement reservation ${command.bookingId}`,
      customerName: client.nom,
      customerEmail: client.email ?? undefined,
      customerPhone: client.numeroTelephone,
      callbackUrl: command.callbackUrl,
      successUrl: command.successUrl,
      cancelUrl: command.cancelUrl,
      metadata: {
        paymentId: payment.id,
        bookingId: command.bookingId,
      },
      method: command.method,
    });

    if (
      !gatewayResponse.success ||
      !gatewayResponse.paymentUrl ||
      !gatewayResponse.gatewayReference
    ) {
      payment.markAsFailed(PaymentDomainError.gatewayUnknownError().message);
      await this.paymentsRepository.save(payment);
      this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
      payment.clearDomainEvents();
      throw gatewayResponse.error
        ? PaymentDomainError.gatewayError(String(gatewayResponse.error))
        : PaymentDomainError.gatewayUnknownError();
    }

    payment.attachGatewayReference(gatewayResponse.gatewayReference);
    await this.paymentsRepository.save(payment);

    const response: PaymentInitiationCache = {
      paymentId: payment.id,
      paymentUrl: gatewayResponse.paymentUrl,
      gatewayReference: gatewayResponse.gatewayReference,
    };

    await this.paymentIdempotency.complete(idempotencyKey, response);

    return {
      payment,
      paymentUrl: response.paymentUrl,
      gatewayReference: response.gatewayReference,
    };
  }

  /**
   * Applies a provider notification. Safe to call any number of times and in
   * any order: a settled payment never regresses, and the reservation is
   * (re)synchronised even when a previous run crashed half-way.
   */
  async processPaymentWebhook(
    gatewayReference: string,
    status: PaymentStatus,
  ): Promise<Payment> {
    const payment = await this.withConcurrencyRetry(async () => {
      const current =
        await this.paymentsRepository.findByTransactionReference(
          gatewayReference,
        );
      if (!current) {
        throw PaymentDomainError.paymentNotFound(gatewayReference);
      }

      if (current.isSettled() && status !== PaymentStatus.SUCCESS) {
        // Late FAILED/CANCELLED after a capture or a refund: acknowledge the
        // provider but never undo the money movement.
        this.logger.warn(
          `Ignored late "${status}" notification for settled payment ${current.id}`,
        );
        return current;
      }
      if (current.status === PaymentStatus.REFUNDED) {
        return current;
      }

      const statusBefore = current.status;
      if (status === PaymentStatus.SUCCESS) {
        current.markAsSuccess(gatewayReference);
      } else if (status === PaymentStatus.FAILED) {
        current.markAsFailed(PaymentDomainError.failedByProvider().message);
      } else if (status === PaymentStatus.CANCELLED) {
        current.markAsCancelled();
      }

      // A replay that changes nothing must not rewrite the row.
      if (current.status !== statusBefore) {
        await this.paymentsRepository.save(current);
      }
      return current;
    });

    if (payment.isSuccessful() && status === PaymentStatus.SUCCESS) {
      await this.syncReservationWithCapturedPayment(payment);
    }

    this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
    payment.clearDomainEvents();

    return payment;
  }

  /**
   * Closes an abandoned attempt: if the provider says it was paid after all
   * the capture is recorded, otherwise the attempt is marked failed so the
   * client can start a new one.
   */
  async expireStaleAttempt(paymentId: string): Promise<void> {
    await this.withConcurrencyRetry(async () => {
      const payment = await this.paymentsRepository.findById(paymentId);
      if (!payment || !payment.isAttemptStale(STALE_PAYMENT_ATTEMPT_MS)) {
        return;
      }

      if (
        payment.gatewayReference &&
        payment.method === PaymentMethod.WAVE &&
        (await this.isWavePaymentCaptured(payment))
      ) {
        await this.processPaymentWebhook(
          payment.gatewayReference,
          PaymentStatus.SUCCESS,
        );
        return;
      }

      payment.markAsFailed('PAYMENT_ATTEMPT_EXPIRED');
      await this.paymentsRepository.save(payment);
      this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
      payment.clearDomainEvents();
    });
  }

  /**
   * Moves the reservation to PAYEE_SEQUESTRE. Idempotent, so it is also the
   * repair path for a payment captured while the reservation update failed.
   */
  async syncReservationWithCapturedPayment(payment: Payment): Promise<void> {
    const outcome = await this.paymentWorkflow.markReservationAsPaid(payment);

    if (outcome.kind === 'paid') {
      await this.paymentNotificationService.notifyEscrowConfirmed({
        clientId: outcome.result.clientId,
        professionalUserId: outcome.result.professionalUserId,
        reservationId: outcome.result.reservationId,
        paymentId: payment.id,
        serviceName: outcome.result.serviceName,
        amount: payment.amount.getValue(),
        escrowStatus: payment.escrowStatus,
      });
      return;
    }

    if (outcome.kind === 'not_payable') {
      // Money was captured for a reservation that can no longer be paid. The
      // payment stays SUCCESS (it is real money); the maintenance job refunds
      // payments captured on cancelled reservations.
      this.logger.error(
        `Payment ${payment.id} captured but reservation ${payment.bookingId} is ${outcome.reservationStatus}: refund required`,
      );
    }
  }

  /**
   * Before a stale attempt is replaced, ask the provider whether the client
   * actually paid it. Only providers with a verification API can answer.
   */
  private async settleStaleAttemptIfPaid(payment: Payment): Promise<void> {
    if (
      !payment.isAttemptStale(STALE_PAYMENT_ATTEMPT_MS) ||
      !payment.gatewayReference ||
      payment.method !== PaymentMethod.WAVE
    ) {
      return;
    }

    if (await this.isWavePaymentCaptured(payment)) {
      await this.processPaymentWebhook(
        payment.gatewayReference,
        PaymentStatus.SUCCESS,
      );
      throw PaymentDomainError.alreadyProcessed();
    }
  }

  async verifyReservationPayment(
    bookingId: string,
    clientId: string,
  ): Promise<{ paid: boolean }> {
    const payment = await this.paymentsRepository.findByBookingId(bookingId);
    if (!payment || payment.clientId !== clientId) {
      throw PaymentDomainError.unauthorizedAccess(clientId);
    }
    if (payment.isSuccessful()) {
      // Already captured: make sure the reservation followed (repairs a run
      // that crashed between the two writes).
      await this.syncReservationWithCapturedPayment(payment);
      return { paid: true };
    }
    if (payment.method !== PaymentMethod.WAVE || !payment.gatewayReference) {
      return { paid: false };
    }
    if (!(await this.isWavePaymentCaptured(payment))) {
      return { paid: false };
    }
    await this.processPaymentWebhook(
      payment.gatewayReference,
      PaymentStatus.SUCCESS,
    );
    return { paid: true };
  }

  async simulateReservationPayment(
    bookingId: string,
    clientId: string,
  ): Promise<{ paid: boolean }> {
    const payment = await this.paymentsRepository.findByBookingId(bookingId);
    if (!payment || payment.clientId !== clientId) {
      throw PaymentDomainError.unauthorizedAccess(clientId);
    }
    if (payment.isSuccessful()) {
      await this.syncReservationWithCapturedPayment(payment);
      return { paid: true };
    }
    if (!payment.gatewayReference) {
      throw PaymentDomainError.gatewayError('PAYMENT_SIMULATION_NOT_INITIATED');
    }
    await this.processPaymentWebhook(
      payment.gatewayReference,
      PaymentStatus.SUCCESS,
    );
    return { paid: true };
  }

  /**
   * Asks Wave for the checkout state and validates that what was charged is
   * exactly what we asked for (currency, amount, our own payment id).
   */
  private async isWavePaymentCaptured(payment: Payment): Promise<boolean> {
    const response = await this.paymentGateway.verifyPayment(
      payment.gatewayReference!,
    );
    if (
      !response.success ||
      response.gatewayReference !== payment.gatewayReference
    ) {
      throw PaymentDomainError.gatewayError(
        response.error ?? 'WAVE_VERIFICATION_FAILED',
      );
    }
    const data = response.data;
    if (data?.['simulated'] === true) {
      // The simulated gateway has nothing to verify: capture is driven by the
      // simulate endpoint, never inferred from a poll.
      return false;
    }
    if (
      data?.['currency'] !== 'XOF' ||
      Number(data['amount']) !== payment.amount.getValue() ||
      data['client_reference'] !== payment.id
    ) {
      throw PaymentDomainError.gatewayError('WAVE_PAYMENT_DETAILS_MISMATCH');
    }
    return (
      data['payment_status'] === 'succeeded' &&
      data['checkout_status'] === 'complete'
    );
  }

  private scopeIdempotencyKey(clientId: string, key: string): string {
    return createHash('sha256').update(`${clientId}:${key}`).digest('hex');
  }

  /** Retries a read-modify-write that lost an optimistic-lock race. */
  private async withConcurrencyRetry<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const isConcurrent =
          error instanceof ConflictError &&
          error.code === 'PAYMENT_CONCURRENT_UPDATE';
        if (!isConcurrent || attempt >= MAX_CONCURRENT_UPDATE_RETRIES) {
          throw error;
        }
      }
    }
  }

  private buildInitiationRequestHash(command: {
    bookingId: string;
    clientId: string;
    professionalId: string;
    amount: number;
    method: PaymentMethod;
  }): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          bookingId: command.bookingId,
          clientId: command.clientId,
          professionalId: command.professionalId,
          amount: command.amount,
          method: command.method,
        }),
      )
      .digest('hex');
  }
}
