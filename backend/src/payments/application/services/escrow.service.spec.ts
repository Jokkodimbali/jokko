import { EscrowService } from './escrow.service';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentAmount } from '../../domain/value-objects/payment-amount.vo';
import { PaymentMethod } from '../../domain/value-objects/payment-types.vo';

describe('EscrowService release notifications', () => {
  function setup(delayHours?: string) {
    const payment = Payment.create({
      id: 'payment-id',
      bookingId: 'booking-id',
      clientId: 'client-user-id',
      professionalId: 'professional-profile-id',
      method: PaymentMethod.WAVE,
      amount: PaymentAmount.create(10000),
    });
    payment.markAsSuccess('gateway-ref');
    payment.clearDomainEvents();
    const repository = {
      findById: jest.fn().mockResolvedValue(payment),
      findByBookingId: jest.fn().mockResolvedValue(payment),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const dispatcher = { publishMany: jest.fn(), publish: jest.fn() };
    const ledger = {
      creditReleasedEscrow: jest.fn().mockResolvedValue(undefined),
    };
    const notifications = {
      createManyInAppNotifications: jest
        .fn()
        .mockImplementation(async (inputs) => {
          for (const input of inputs) {
            if (
              !['client-user-id', 'professional-user-id'].includes(input.userId)
            ) {
              throw new Error('Notification recipient must reference a user');
            }
          }
        }),
    };
    const prisma = {
      profilProfessionnel: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ utilisateurId: 'professional-user-id' }),
      },
      reservation: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ service: { nom: 'Consultation' } }),
      },
    };
    const config = {
      get: jest.fn((key: string) =>
        key === 'ESCROW_RELEASE_DELAY_HOURS' ? delayHours : undefined,
      ),
    };
    const disputeRefunds = { refundForAdmin: jest.fn() };
    const service = new EscrowService(
      repository as never,
      dispatcher as never,
      ledger as never,
      notifications as never,
      prisma as never,
      config as never,
      disputeRefunds as never,
    );
    return {
      service,
      payment,
      ledger,
      notifications,
      prisma,
      repository,
      dispatcher,
      disputeRefunds,
    };
  }

  it('credits the profile and addresses notifications to the client and professional user accounts', async () => {
    const { service, payment, ledger, notifications, prisma } = setup();
    await expect(service.releaseEscrow(payment.id)).resolves.toBe(payment);
    expect(payment.isEscrowReleased()).toBe(true);
    expect(ledger.creditReleasedEscrow).toHaveBeenCalledTimes(1);
    expect(ledger.creditReleasedEscrow).toHaveBeenCalledWith(payment);
    expect(prisma.profilProfessionnel.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'professional-profile-id' },
      select: { utilisateurId: true },
    });
    expect(notifications.createManyInAppNotifications).toHaveBeenCalledWith([
      expect.objectContaining({ userId: 'client-user-id' }),
      expect.objectContaining({
        userId: 'professional-user-id',
        data: expect.objectContaining({ walletCredit: true }),
      }),
    ]);
  });

  it('does not credit the wallet when the professional account cannot be resolved', async () => {
    const { service, payment, ledger, notifications, prisma } = setup();
    prisma.profilProfessionnel.findUniqueOrThrow.mockRejectedValue(
      new Error('Profile missing'),
    );
    await expect(service.releaseEscrow(payment.id)).rejects.toThrow(
      'Profile missing',
    );
    expect(payment.isEscrowLocked()).toBe(true);
    expect(ledger.creditReleasedEscrow).not.toHaveBeenCalled();
    expect(notifications.createManyInAppNotifications).not.toHaveBeenCalled();
  });

  const completedEvent = (payment: Payment) => ({
    nom: 'tracking.service.completed' as const,
    payload: {
      reservationId: payment.bookingId,
      clientUserId: payment.clientId,
      professionalId: payment.professionalId,
    },
    dateOccurrence: new Date(),
  });

  it('releases the funds as soon as the service is completed by default', async () => {
    const { service, payment, ledger, repository } = setup();

    await service.scheduleCompletedReservationEscrow(completedEvent(payment));

    expect(payment.isEscrowReleased()).toBe(true);
    expect(ledger.creditReleasedEscrow).toHaveBeenCalledTimes(1);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('does not release twice when the completion event is replayed', async () => {
    const { service, payment, ledger } = setup();

    await service.scheduleCompletedReservationEscrow(completedEvent(payment));
    await service.scheduleCompletedReservationEscrow(completedEvent(payment));

    expect(ledger.creditReleasedEscrow).toHaveBeenCalledTimes(1);
  });

  it('leaves the payment locked for the maintenance retry when the release fails', async () => {
    const { service, payment, ledger } = setup();
    ledger.creditReleasedEscrow.mockRejectedValue(new Error('db down'));

    await expect(
      service.scheduleCompletedReservationEscrow(completedEvent(payment)),
    ).resolves.toBeUndefined();
  });

  it('opens a contestation window instead of paying the provider when a delay is configured', async () => {
    const { service, payment, ledger, repository } = setup('24');
    const before = Date.now();

    await service.scheduleCompletedReservationEscrow(completedEvent(payment));

    expect(payment.isEscrowLocked()).toBe(true);
    expect(ledger.creditReleasedEscrow).not.toHaveBeenCalled();
    const releasableAt = payment.escrowReleasableAt!.getTime();
    expect(releasableAt).toBeGreaterThanOrEqual(before + 24 * 3600 * 1000);
    expect(payment.isEscrowReleaseWindowElapsed()).toBe(false);
    expect(repository.save).toHaveBeenCalledWith(payment);
  });

  it('does not move the window when the completion event is replayed', async () => {
    const { service, payment, repository } = setup('24');

    await service.scheduleCompletedReservationEscrow(completedEvent(payment));
    const firstWindow = payment.escrowReleasableAt;
    await service.scheduleCompletedReservationEscrow(completedEvent(payment));

    expect(payment.escrowReleasableAt).toBe(firstWindow);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('refunds through the payment provider before publishing the refund', async () => {
    const { service, payment, repository, disputeRefunds, dispatcher } =
      setup();
    disputeRefunds.refundForAdmin.mockResolvedValue(undefined);
    repository.findById.mockResolvedValue(payment);

    await service.refundPayment(payment.id, 'Geste commercial');

    expect(disputeRefunds.refundForAdmin).toHaveBeenCalledWith({
      paymentId: payment.id,
      reason: 'Geste commercial',
    });
    expect(dispatcher.publish).toHaveBeenCalledTimes(1);
  });

  it('does not publish a refund when the provider refund fails', async () => {
    const { service, payment, repository, disputeRefunds, dispatcher } =
      setup();
    disputeRefunds.refundForAdmin.mockRejectedValue(new Error('provider down'));
    repository.findById.mockResolvedValue(payment);

    await expect(service.refundPayment(payment.id)).rejects.toThrow(
      'provider down',
    );
    expect(dispatcher.publish).not.toHaveBeenCalled();
  });
});
