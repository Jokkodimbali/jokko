import { createHash } from 'node:crypto';
import { PaymentCommandService } from './payment-command.service';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentAmount } from '../../domain/value-objects/payment-amount.vo';
import {
  PaymentMethod,
  PaymentStatus,
} from '../../domain/value-objects/payment-types.vo';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';

const MINUTE = 60 * 1000;

describe('PaymentCommandService', () => {
  const command = {
    bookingId: 'booking-1',
    clientId: 'client-1',
    professionalId: 'professional-1',
    amount: 10_000,
    method: PaymentMethod.WAVE,
    idempotencyKey: 'key-1',
  };

  /** A payment as loaded from the database in a given state. */
  const loadedPayment = (
    status: PaymentStatus,
    overrides: Partial<{
      gatewayReference: string | null;
      updatedAt: Date;
      method: PaymentMethod;
    }> = {},
  ) =>
    Payment.reconstitute({
      id: 'payment-1',
      bookingId: command.bookingId,
      clientId: command.clientId,
      professionalId: command.professionalId,
      method: overrides.method ?? PaymentMethod.WAVE,
      status,
      escrowStatus: 'LOCKED' as never,
      amount: command.amount,
      commissionAmount: 1000,
      netAmount: 9000,
      transactionReference: 'PAY_1700000000000_ABCDEF123456',
      gatewayReference:
        overrides.gatewayReference === undefined
          ? 'gateway-old'
          : overrides.gatewayReference,
      processedAt: null,
      escrowReleasedAt: null,
      disputedAt: null,
      refundReason: null,
      createdAt: new Date(Date.now() - 60 * MINUTE),
      updatedAt: overrides.updatedAt ?? new Date(),
    });

  function setup() {
    const store: { payment: Payment | null } = { payment: null };
    const repository = {
      findByBookingId: jest.fn(async () => store.payment),
      findById: jest.fn(async () => store.payment),
      findByTransactionReference: jest.fn(async () => store.payment),
      save: jest.fn(async (payment: Payment) => {
        store.payment = payment;
      }),
    };
    const gateway = {
      initiatePayment: jest.fn().mockResolvedValue({
        success: true,
        gatewayReference: 'gateway-new',
        paymentUrl: 'https://pay.example/new',
      }),
      verifyPayment: jest.fn(),
    };
    const workflow = {
      markReservationAsPaid: jest.fn().mockResolvedValue({
        kind: 'paid',
        result: {
          reservationId: 'booking-1',
          clientId: 'client-1',
          professionalUserId: 'pro-user',
          serviceName: 'Plomberie',
        },
      }),
    };
    const idempotency = {
      begin: jest.fn().mockResolvedValue({ outcome: 'acquired' }),
      complete: jest.fn().mockResolvedValue(undefined),
      fail: jest.fn().mockResolvedValue(undefined),
    };
    const dispatcher = { publishMany: jest.fn() };
    const notifications = {
      notifyEscrowConfirmed: jest.fn().mockResolvedValue(undefined),
    };
    const users = {
      findMeById: jest.fn().mockResolvedValue({
        nom: 'Awa',
        email: null,
        numeroTelephone: '+221770000000',
      }),
    };
    const service = new PaymentCommandService(
      repository as never,
      gateway as never,
      workflow as never,
      idempotency as never,
      dispatcher as never,
      notifications as never,
      users as never,
    );
    return {
      service,
      store,
      repository,
      gateway,
      workflow,
      idempotency,
      notifications,
    };
  }

  describe('initiatePayment', () => {
    it('creates a payment and completes the idempotency key', async () => {
      const { service, repository, idempotency } = setup();

      const result = await service.initiatePayment(command);

      expect(result.paymentUrl).toBe('https://pay.example/new');
      expect(result.payment.status).toBe(PaymentStatus.PROCESSING);
      expect(result.payment.gatewayReference).toBe('gateway-new');
      expect(repository.save).toHaveBeenCalled();
      expect(idempotency.complete).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ gatewayReference: 'gateway-new' }),
      );
    });

    it('scopes the idempotency key to the client so two users never collide', async () => {
      const { service, idempotency } = setup();

      await service.initiatePayment(command);

      const used = idempotency.begin.mock.calls[0][0].key as string;
      expect(used).toBe(
        createHash('sha256').update('client-1:key-1').digest('hex'),
      );
      expect(used).not.toContain('key-1');
    });

    it('requires an idempotency key', async () => {
      const { service } = setup();
      await expect(
        service.initiatePayment({ ...command, idempotencyKey: '  ' }),
      ).rejects.toMatchObject({ code: 'PAYMENT_IDEMPOTENCY_KEY_REQUIRED' });
    });

    it('rejects an amount that is not a whole number of FCFA before any state change', async () => {
      const { service, idempotency, repository } = setup();

      await expect(
        service.initiatePayment({ ...command, amount: 10_000.5 }),
      ).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_NOT_WHOLE_XOF' });

      expect(idempotency.begin).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('replays the stored response of an identical completed request', async () => {
      const { service, store, idempotency, gateway } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);
      idempotency.begin.mockResolvedValue({
        outcome: 'replay',
        response: {
          paymentId: 'payment-1',
          paymentUrl: 'https://pay.example/old',
          gatewayReference: 'gateway-old',
        },
      });

      const result = await service.initiatePayment(command);

      expect(result.paymentUrl).toBe('https://pay.example/old');
      expect(gateway.initiatePayment).not.toHaveBeenCalled();
    });

    it('rejects a key reused with a different request', async () => {
      const { service, idempotency } = setup();
      idempotency.begin.mockResolvedValue({ outcome: 'conflict' });
      await expect(service.initiatePayment(command)).rejects.toMatchObject({
        code: 'PAYMENT_IDEMPOTENCY_CONFLICT',
      });
    });

    it('reports an identical request that is genuinely still running', async () => {
      const { service, idempotency } = setup();
      idempotency.begin.mockResolvedValue({ outcome: 'in_progress' });
      await expect(service.initiatePayment(command)).rejects.toMatchObject({
        code: 'PAYMENT_IDEMPOTENCY_IN_PROGRESS',
      });
    });

    it('lets the client pay again after a failed attempt on the same reservation', async () => {
      const { service, store, gateway } = setup();
      store.payment = loadedPayment(PaymentStatus.FAILED);

      const result = await service.initiatePayment({
        ...command,
        method: PaymentMethod.ORANGE_MONEY,
      });

      expect(result.payment.id).toBe('payment-1');
      expect(result.payment.method).toBe(PaymentMethod.ORANGE_MONEY);
      expect(result.payment.gatewayReference).toBe('gateway-new');
      expect(gateway.initiatePayment).toHaveBeenCalledTimes(1);
    });

    it('replaces an attempt abandoned for more than 30 minutes', async () => {
      const { service, store } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING, {
        updatedAt: new Date(Date.now() - 31 * MINUTE),
        gatewayReference: null,
      });

      const result = await service.initiatePayment(command);

      expect(result.payment.gatewayReference).toBe('gateway-new');
    });

    it('refuses a second payment while a recent attempt may still succeed', async () => {
      const { service, store, gateway, idempotency } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);

      await expect(service.initiatePayment(command)).rejects.toMatchObject({
        code: 'PAYMENT_IN_PROGRESS',
      });

      expect(gateway.initiatePayment).not.toHaveBeenCalled();
      // The key must be released so the client is not locked out afterwards.
      expect(idempotency.fail).toHaveBeenCalled();
    });

    it.each([PaymentStatus.SUCCESS, PaymentStatus.REFUNDED])(
      'never charges a %s payment again',
      async (status) => {
        const { service, store, gateway } = setup();
        store.payment = loadedPayment(status);

        await expect(service.initiatePayment(command)).rejects.toMatchObject({
          code: 'PAYMENT_ALREADY_PROCESSED',
        });
        expect(gateway.initiatePayment).not.toHaveBeenCalled();
      },
    );

    it('refuses to retry on a payment that belongs to another client', async () => {
      const { service, store } = setup();
      store.payment = loadedPayment(PaymentStatus.FAILED);

      await expect(
        service.initiatePayment({ ...command, clientId: 'intruder' }),
      ).rejects.toMatchObject({ code: 'PAYMENT_UNAUTHORIZED_ACCESS' });
    });

    it('releases the idempotency key and marks the payment failed when the gateway refuses', async () => {
      const { service, store, gateway, idempotency } = setup();
      gateway.initiatePayment.mockResolvedValue({
        success: false,
        error: 'down',
      });

      await expect(service.initiatePayment(command)).rejects.toMatchObject({
        code: 'PAYMENT_GATEWAY_ERROR',
      });

      expect(store.payment?.status).toBe(PaymentStatus.FAILED);
      expect(idempotency.fail).toHaveBeenCalledTimes(1);
    });
  });

  describe('processPaymentWebhook', () => {
    it('captures the payment and moves the reservation, notifying both parties', async () => {
      const { service, store, workflow, notifications } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.SUCCESS,
      );

      expect(payment.status).toBe(PaymentStatus.SUCCESS);
      expect(workflow.markReservationAsPaid).toHaveBeenCalledTimes(1);
      expect(notifications.notifyEscrowConfirmed).toHaveBeenCalledTimes(1);
    });

    it('ignores a late FAILED notification after the money was captured', async () => {
      const { service, store, repository, workflow } = setup();
      store.payment = loadedPayment(PaymentStatus.SUCCESS);

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.FAILED,
      );

      expect(payment.status).toBe(PaymentStatus.SUCCESS);
      expect(repository.save).not.toHaveBeenCalled();
      expect(workflow.markReservationAsPaid).not.toHaveBeenCalled();
    });

    it('ignores a late CANCELLED notification after a refund', async () => {
      const { service, store, repository } = setup();
      store.payment = loadedPayment(PaymentStatus.REFUNDED);

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.CANCELLED,
      );

      expect(payment.status).toBe(PaymentStatus.REFUNDED);
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('repairs the reservation when a replayed SUCCESS finds the payment already captured', async () => {
      const { service, store, workflow, repository } = setup();
      store.payment = loadedPayment(PaymentStatus.SUCCESS);

      await service.processPaymentWebhook('gateway-old', PaymentStatus.SUCCESS);

      expect(repository.save).not.toHaveBeenCalled();
      expect(workflow.markReservationAsPaid).toHaveBeenCalledTimes(1);
    });

    it('does not notify twice when the reservation was already paid', async () => {
      const { service, store, workflow, notifications } = setup();
      store.payment = loadedPayment(PaymentStatus.SUCCESS);
      workflow.markReservationAsPaid.mockResolvedValue({
        kind: 'already_paid',
      });

      await service.processPaymentWebhook('gateway-old', PaymentStatus.SUCCESS);

      expect(notifications.notifyEscrowConfirmed).not.toHaveBeenCalled();
    });

    it('keeps the captured payment when the reservation can no longer be paid', async () => {
      const { service, store, workflow, notifications } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);
      workflow.markReservationAsPaid.mockResolvedValue({
        kind: 'not_payable',
        reservationStatus: 'ANNULEE',
      });

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.SUCCESS,
      );

      expect(payment.status).toBe(PaymentStatus.SUCCESS);
      expect(notifications.notifyEscrowConfirmed).not.toHaveBeenCalled();
    });

    it('retries when it loses an optimistic-lock race', async () => {
      const { service, store, repository } = setup();
      // Every retry reloads the row, exactly like a real new request would.
      repository.findByTransactionReference.mockImplementation(async () =>
        loadedPayment(PaymentStatus.PROCESSING),
      );
      repository.save
        .mockRejectedValueOnce(PaymentDomainError.concurrentUpdate())
        .mockImplementation(async (payment: Payment) => {
          store.payment = payment;
        });

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.SUCCESS,
      );

      expect(repository.save).toHaveBeenCalledTimes(2);
      expect(payment.status).toBe(PaymentStatus.SUCCESS);
    });

    it('gives up after repeated concurrent updates instead of looping forever', async () => {
      const { service, repository } = setup();
      // Every retry reloads the row, exactly like a real new request would.
      repository.findByTransactionReference.mockImplementation(async () =>
        loadedPayment(PaymentStatus.PROCESSING),
      );
      repository.save.mockRejectedValue(PaymentDomainError.concurrentUpdate());

      await expect(
        service.processPaymentWebhook('gateway-old', PaymentStatus.SUCCESS),
      ).rejects.toMatchObject({ code: 'PAYMENT_CONCURRENT_UPDATE' });
      expect(repository.save).toHaveBeenCalledTimes(3);
    });

    it('accepts a payment confirmed after the attempt had been marked failed', async () => {
      const { service, store } = setup();
      store.payment = loadedPayment(PaymentStatus.FAILED);

      const payment = await service.processPaymentWebhook(
        'gateway-old',
        PaymentStatus.SUCCESS,
      );

      expect(payment.status).toBe(PaymentStatus.SUCCESS);
    });
  });

  describe('expireStaleAttempt', () => {
    it('marks an abandoned attempt failed so the client can retry', async () => {
      const { service, store } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING, {
        updatedAt: new Date(Date.now() - 45 * MINUTE),
        method: PaymentMethod.ORANGE_MONEY,
      });

      await service.expireStaleAttempt('payment-1');

      expect(store.payment.status).toBe(PaymentStatus.FAILED);
    });

    it('records the capture instead when Wave says it was paid after all', async () => {
      const { service, store, gateway } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING, {
        updatedAt: new Date(Date.now() - 45 * MINUTE),
      });
      gateway.verifyPayment.mockResolvedValue({
        success: true,
        gatewayReference: 'gateway-old',
        data: {
          currency: 'XOF',
          amount: command.amount,
          client_reference: 'payment-1',
          payment_status: 'succeeded',
          checkout_status: 'complete',
        },
      });

      await service.expireStaleAttempt('payment-1');

      expect(store.payment.status).toBe(PaymentStatus.SUCCESS);
    });

    it('leaves a recent attempt alone', async () => {
      const { service, store, repository } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);

      await service.expireStaleAttempt('payment-1');

      expect(repository.save).not.toHaveBeenCalled();
    });
  });

  describe('verifyReservationPayment', () => {
    it('repairs the reservation of an already captured payment', async () => {
      const { service, store, workflow } = setup();
      store.payment = loadedPayment(PaymentStatus.SUCCESS);

      await expect(
        service.verifyReservationPayment('booking-1', 'client-1'),
      ).resolves.toEqual({ paid: true });
      expect(workflow.markReservationAsPaid).toHaveBeenCalledTimes(1);
    });

    it('does not treat the simulated gateway as a Wave capture', async () => {
      const { service, store, gateway } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);
      gateway.verifyPayment.mockResolvedValue({
        success: true,
        gatewayReference: 'gateway-old',
        data: { status: 'SUCCESS', simulated: true },
      });

      await expect(
        service.verifyReservationPayment('booking-1', 'client-1'),
      ).resolves.toEqual({ paid: false });
    });

    it('rejects a Wave payment whose amount does not match', async () => {
      const { service, store, gateway } = setup();
      store.payment = loadedPayment(PaymentStatus.PROCESSING);
      gateway.verifyPayment.mockResolvedValue({
        success: true,
        gatewayReference: 'gateway-old',
        data: {
          currency: 'XOF',
          amount: 1,
          client_reference: 'payment-1',
          payment_status: 'succeeded',
          checkout_status: 'complete',
        },
      });

      await expect(
        service.verifyReservationPayment('booking-1', 'client-1'),
      ).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_ERROR' });
    });
  });
});

describe('Payment helpers used by the command service', () => {
  it('builds payments with a whole-FCFA commission', () => {
    const payment = Payment.create({
      id: 'p',
      bookingId: 'b',
      clientId: 'c',
      professionalId: 'pr',
      method: PaymentMethod.WAVE,
      amount: PaymentAmount.create(15_005),
    });
    expect(Number.isInteger(payment.commissionAmount.getValue())).toBe(true);
    expect(
      payment.commissionAmount.getValue() + payment.netAmount.getValue(),
    ).toBe(15_005);
  });
});
