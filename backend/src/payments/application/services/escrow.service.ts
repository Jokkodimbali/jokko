import { Injectable, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import {
  PAYMENTS_REPOSITORY_PORT,
  type PaymentsRepository,
} from '../ports/payments-repository.port';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';
import { ConflictError } from '../../../shared/domain/errors/domain-error';
import { DEFAULT_ESCROW_RELEASE_DELAY_HOURS } from '../../domain/payment.constants';
import { DisputeRefundService } from './dispute-refund.service';
import { EscrowRefundedEvent } from '../../domain/events/payment.events';
import {
  DOMAIN_EVENT_DISPATCHER,
  type DomainEventDispatcher,
} from '../../../shared/domain/events/domain-event-dispatcher';
import {
  WALLET_LEDGER_PORT,
  type WalletLedgerPort,
} from '../ports/wallet-ledger.port';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { NOTIFICATION_TYPES } from '../../../notifications/domain/entities/notification.entity';
import { PrismaService } from '../../../prisma/prisma.service';
import { ServiceCompletedEvent } from '../../../reservations/domain/events/reservation-mission.events';

@Injectable()
export class EscrowService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY_PORT)
    private readonly paymentsRepository: PaymentsRepository,
    @Inject(DOMAIN_EVENT_DISPATCHER)
    private readonly domainEventDispatcher: DomainEventDispatcher,
    @Inject(WALLET_LEDGER_PORT)
    private readonly walletLedger: WalletLedgerPort,
    private readonly notificationsService: NotificationsService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly disputeRefunds: DisputeRefundService,
  ) {}

  private readonly logger = new Logger(EscrowService.name);

  /** Length of the client's contestation window after a completed service. */
  getReleaseDelayMs(): number {
    const hours = Number(
      this.config.get<string>('ESCROW_RELEASE_DELAY_HOURS') ??
        DEFAULT_ESCROW_RELEASE_DELAY_HOURS,
    );
    const safeHours =
      Number.isFinite(hours) && hours >= 0
        ? hours
        : DEFAULT_ESCROW_RELEASE_DELAY_HOURS;
    return safeHours * 60 * 60 * 1000;
  }

  /**
   * By default (ESCROW_RELEASE_DELAY_HOURS=0) the funds are released as soon
   * as the service is completed. With a positive delay, completion only opens
   * a contestation window instead: the client may confirm earlier, a dispute
   * freezes the funds, otherwise the maintenance job releases them when the
   * window ends. Replays are harmless in both modes.
   */
  @OnEvent('tracking.service.completed')
  async scheduleCompletedReservationEscrow(
    event: ServiceCompletedEvent,
  ): Promise<void> {
    if (this.getReleaseDelayMs() === 0) {
      await this.releaseCompletedReservationEscrow(event.payload.reservationId);
      return;
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const payment = await this.paymentsRepository.findByBookingId(
        event.payload.reservationId,
      );
      if (!payment?.canReleaseEscrow() || payment.escrowReleasableAt) {
        return;
      }

      payment.scheduleEscrowRelease(
        new Date(Date.now() + this.getReleaseDelayMs()),
      );
      try {
        await this.paymentsRepository.save(payment);
        return;
      } catch (error) {
        const isConcurrent =
          error instanceof ConflictError &&
          error.code === 'PAYMENT_CONCURRENT_UPDATE';
        if (!isConcurrent || attempt === 3) {
          this.logger.error(
            `Unable to schedule escrow release for ${payment.id}: ${String(error)}`,
          );
          return;
        }
      }
    }
  }

  /**
   * Immediate release on completion. A failure is logged, not thrown: the
   * maintenance job retries any captured, completed, undisputed payment that
   * is still locked, so the provider is never left unpaid.
   */
  private async releaseCompletedReservationEscrow(
    reservationId: string,
  ): Promise<void> {
    const payment =
      await this.paymentsRepository.findByBookingId(reservationId);
    if (!payment?.canReleaseEscrow()) {
      return;
    }

    try {
      await this.releaseEscrow(payment.id);
    } catch (error) {
      this.logger.error(
        `Unable to release escrow ${payment.id} on completion: ${String(error)}`,
      );
    }
  }

  async releaseEscrow(paymentId: string): Promise<Payment> {
    const payment = await this.paymentsRepository.findById(paymentId);
    if (!payment) {
      throw PaymentDomainError.escrowNotFound(paymentId);
    }

    if (!payment.canReleaseEscrow()) {
      throw PaymentDomainError.escrowAlreadyReleased();
    }

    const professional =
      await this.prisma.profilProfessionnel.findUniqueOrThrow({
        where: { id: payment.professionalId },
        select: { utilisateurId: true },
      });

    payment.releaseEscrow();
    await this.walletLedger.creditReleasedEscrow(payment);
    this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
    payment.clearDomainEvents();

    const reservation = await this.prisma.reservation.findUnique({
      where: { id: payment.bookingId },
      select: { service: { select: { nom: true } } },
    });
    const serviceName = reservation?.service.nom;
    await this.notificationsService.createManyInAppNotifications([
      {
        userId: payment.clientId,
        type: NOTIFICATION_TYPES.PAIEMENT_LIBERE,
        title: 'Paiement libéré',
        body: 'Le paiement sécurisé de votre prestation a été libéré.',
        data: {
          paymentId: payment.id,
          reservationId: payment.bookingId,
          serviceName,
        },
      },
      {
        userId: professional.utilisateurId,
        type: NOTIFICATION_TYPES.PAIEMENT_LIBERE,
        title: 'Paiement reçu',
        body: 'Le paiement de la prestation a été crédité dans votre portefeuille.',
        data: {
          paymentId: payment.id,
          reservationId: payment.bookingId,
          amount: payment.netAmount.getValue(),
          walletCredit: true,
          serviceName,
        },
      },
    ]);

    return payment;
  }

  async disputeEscrow(paymentId: string, reason?: string): Promise<Payment> {
    const payment = await this.paymentsRepository.findById(paymentId);
    if (!payment) {
      throw PaymentDomainError.escrowNotFound(paymentId);
    }

    if (!payment.isEscrowLocked()) {
      throw PaymentDomainError.escrowAlreadyDisputed();
    }

    payment.disputeEscrow(reason);
    await this.paymentsRepository.save(payment);
    this.domainEventDispatcher.publishMany([...payment.getDomainEvents()]);
    payment.clearDomainEvents();

    return payment;
  }

  /**
   * Admin refund: the client is really refunded through the payment provider
   * first; the payment is only marked REFUNDED once that succeeded.
   */
  async refundPayment(paymentId: string, reason?: string): Promise<Payment> {
    const payment = await this.paymentsRepository.findById(paymentId);
    if (!payment) {
      throw PaymentDomainError.escrowNotFound(paymentId);
    }

    if (!payment.canBeRefunded()) {
      throw PaymentDomainError.escrowAlreadyReleased();
    }

    const refundReason = reason?.trim() || 'Remboursement administrateur';
    await this.disputeRefunds.refundForAdmin({
      paymentId,
      reason: refundReason,
    });

    const refunded = await this.paymentsRepository.findById(paymentId);
    if (!refunded) {
      throw PaymentDomainError.escrowNotFound(paymentId);
    }
    this.domainEventDispatcher.publish(
      new EscrowRefundedEvent(refunded.id, refunded.bookingId, refundReason),
    );

    return refunded;
  }

  async getPendingEscrowReleases(): Promise<Payment[]> {
    return this.paymentsRepository.findPendingEscrowReleases();
  }

  async processAutomaticEscrowRelease(paymentId: string): Promise<Payment> {
    return this.releaseEscrow(paymentId);
  }

  async getEscrowStatus(paymentId: string): Promise<{
    isLocked: boolean;
    isReleased: boolean;
    isDisputed: boolean;
    releasedAt?: Date;
    disputedAt?: Date;
  }> {
    const payment = await this.paymentsRepository.findById(paymentId);
    if (!payment) {
      throw PaymentDomainError.escrowNotFound(paymentId);
    }

    return {
      isLocked: payment.isEscrowLocked(),
      isReleased: payment.isEscrowReleased(),
      isDisputed: payment.isEscrowDisputed(),
      releasedAt: payment.escrowReleasedAt || undefined,
      disputedAt: payment.disputedAt || undefined,
    };
  }
}
