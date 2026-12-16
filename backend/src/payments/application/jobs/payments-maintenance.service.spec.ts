import { PaymentsMaintenanceService } from './payments-maintenance.service';

describe('PaymentsMaintenanceService', () => {
  let repository: {
    findExpiredPayments: jest.Mock;
    findCapturedPaymentsWithUnpaidReservation: jest.Mock;
    findCapturedPaymentsOnClosedReservations: jest.Mock;
    findDueEscrowReleases: jest.Mock;
  };
  let paymentCommand: {
    expireStaleAttempt: jest.Mock;
    syncReservationWithCapturedPayment: jest.Mock;
  };
  let escrow: { getReleaseDelayMs: jest.Mock; releaseEscrow: jest.Mock };
  let disputeRefunds: { refundForCancellation: jest.Mock };
  let prisma: { cleIdempotence: { deleteMany: jest.Mock } };
  let settings: Record<string, string | undefined>;
  let service: PaymentsMaintenanceService;

  const config = {
    get: (name: string): string | undefined => settings[name],
  };

  beforeEach(() => {
    repository = {
      findExpiredPayments: jest.fn().mockResolvedValue([]),
      findCapturedPaymentsWithUnpaidReservation: jest
        .fn()
        .mockResolvedValue([]),
      findCapturedPaymentsOnClosedReservations: jest.fn().mockResolvedValue([]),
      findDueEscrowReleases: jest.fn().mockResolvedValue([]),
    };
    paymentCommand = {
      expireStaleAttempt: jest.fn().mockResolvedValue(undefined),
      syncReservationWithCapturedPayment: jest
        .fn()
        .mockResolvedValue(undefined),
    };
    escrow = {
      getReleaseDelayMs: jest.fn().mockReturnValue(48 * 60 * 60 * 1000),
      releaseEscrow: jest.fn().mockResolvedValue(undefined),
    };
    disputeRefunds = {
      refundForCancellation: jest.fn().mockResolvedValue(undefined),
    };
    prisma = {
      cleIdempotence: { deleteMany: jest.fn().mockResolvedValue({ count: 3 }) },
    };
    settings = { NODE_ENV: 'production' };

    service = new PaymentsMaintenanceService(
      repository as never,
      paymentCommand as never,
      escrow as never,
      disputeRefunds as never,
      prisma as never,
      config as never,
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    jest.useRealTimers();
  });

  describe('scheduling', () => {
    it('stays off under the test environment', () => {
      jest.useFakeTimers();
      settings = { NODE_ENV: 'test' };

      service.onModuleInit();
      jest.advanceTimersByTime(10 * 60_000);

      expect(repository.findExpiredPayments).not.toHaveBeenCalled();
    });

    it('stays off when explicitly disabled', () => {
      jest.useFakeTimers();
      settings = {
        NODE_ENV: 'production',
        PAYMENTS_MAINTENANCE_ENABLED: 'false',
      };

      service.onModuleInit();
      jest.advanceTimersByTime(10 * 60_000);

      expect(repository.findExpiredPayments).not.toHaveBeenCalled();
    });

    it('runs on the configured interval and stops on destroy', () => {
      jest.useFakeTimers();
      settings = {
        NODE_ENV: 'production',
        PAYMENTS_MAINTENANCE_INTERVAL_MS: '5000',
      };

      service.onModuleInit();
      jest.advanceTimersByTime(5000);
      expect(repository.findExpiredPayments).toHaveBeenCalledTimes(1);

      service.onModuleDestroy();
      jest.advanceTimersByTime(60_000);
      expect(repository.findExpiredPayments).toHaveBeenCalledTimes(1);
    });

    it('falls back to the default interval when the setting is too small', () => {
      jest.useFakeTimers();
      settings = {
        NODE_ENV: 'production',
        PAYMENTS_MAINTENANCE_INTERVAL_MS: '10',
      };

      service.onModuleInit();
      jest.advanceTimersByTime(30_000);

      expect(repository.findExpiredPayments).not.toHaveBeenCalled();
    });
  });

  describe('expireStaleAttempts', () => {
    it('expires every stale attempt and counts them', async () => {
      repository.findExpiredPayments.mockResolvedValue([
        { id: 'p1' },
        { id: 'p2' },
      ]);

      await expect(service.expireStaleAttempts()).resolves.toBe(2);

      expect(paymentCommand.expireStaleAttempt).toHaveBeenCalledWith('p1');
      expect(paymentCommand.expireStaleAttempt).toHaveBeenCalledWith('p2');
    });

    it('keeps going when one payment fails', async () => {
      repository.findExpiredPayments.mockResolvedValue([
        { id: 'p1' },
        { id: 'p2' },
      ]);
      paymentCommand.expireStaleAttempt.mockRejectedValueOnce(
        new Error('boom'),
      );

      await expect(service.expireStaleAttempts()).resolves.toBe(1);

      expect(paymentCommand.expireStaleAttempt).toHaveBeenCalledTimes(2);
    });
  });

  describe('repairUnpaidReservations', () => {
    it('re-syncs the reservation of each captured payment', async () => {
      const payment = { id: 'p1', bookingId: 'b1' };
      repository.findCapturedPaymentsWithUnpaidReservation.mockResolvedValue([
        payment,
      ]);

      await expect(service.repairUnpaidReservations()).resolves.toBe(1);

      expect(
        paymentCommand.syncReservationWithCapturedPayment,
      ).toHaveBeenCalledWith(payment);
    });
  });

  describe('refundOrphanedPayments', () => {
    it('refunds captured money of a cancelled reservation after the grace period', async () => {
      repository.findCapturedPaymentsOnClosedReservations.mockResolvedValue([
        { id: 'p1', bookingId: 'b1' },
      ]);

      await expect(service.refundOrphanedPayments()).resolves.toBe(1);

      const [olderThan] =
        repository.findCapturedPaymentsOnClosedReservations.mock.calls[0];
      expect(olderThan.getTime()).toBeLessThan(Date.now());
      expect(disputeRefunds.refundForCancellation).toHaveBeenCalledWith(
        expect.objectContaining({ reservationId: 'b1' }),
      );
    });

    it('does not count a refund that failed', async () => {
      repository.findCapturedPaymentsOnClosedReservations.mockResolvedValue([
        { id: 'p1', bookingId: 'b1' },
      ]);
      disputeRefunds.refundForCancellation.mockRejectedValue(new Error('gw'));

      await expect(service.refundOrphanedPayments()).resolves.toBe(0);
    });
  });

  describe('releaseDueEscrows', () => {
    it('releases escrows whose contestation window is over', async () => {
      repository.findDueEscrowReleases.mockResolvedValue([
        { id: 'p1' },
        { id: 'p2' },
      ]);

      await expect(service.releaseDueEscrows()).resolves.toBe(2);

      expect(repository.findDueEscrowReleases).toHaveBeenCalledWith(
        expect.any(Date),
        48 * 60 * 60 * 1000,
        expect.any(Number),
      );
      expect(escrow.releaseEscrow).toHaveBeenCalledWith('p1');
      expect(escrow.releaseEscrow).toHaveBeenCalledWith('p2');
    });

    it('skips an escrow a dispute has taken in the meantime', async () => {
      repository.findDueEscrowReleases.mockResolvedValue([
        { id: 'p1' },
        { id: 'p2' },
      ]);
      escrow.releaseEscrow.mockRejectedValueOnce(new Error('disputed'));

      await expect(service.releaseDueEscrows()).resolves.toBe(1);

      expect(escrow.releaseEscrow).toHaveBeenCalledTimes(2);
    });
  });

  describe('purgeIdempotencyKeys', () => {
    it('deletes only keys expired for more than the retention period', async () => {
      await expect(service.purgeIdempotencyKeys()).resolves.toBe(3);

      const { where } = prisma.cleIdempotence.deleteMany.mock.calls[0][0];
      const limit: Date = where.expireLe.lt;
      const sixDaysAgo = Date.now() - 6 * 24 * 60 * 60 * 1000;
      expect(limit.getTime()).toBeLessThan(sixDaysAgo);
    });
  });

  describe('runOnce', () => {
    it('keeps running the other tasks when one of them fails', async () => {
      repository.findExpiredPayments.mockRejectedValue(new Error('db'));

      await service.runOnce();

      expect(
        repository.findCapturedPaymentsWithUnpaidReservation,
      ).toHaveBeenCalled();
      expect(repository.findDueEscrowReleases).toHaveBeenCalled();
      expect(prisma.cleIdempotence.deleteMany).toHaveBeenCalled();
    });

    it('never overlaps two runs', async () => {
      let unblock: () => void = () => undefined;
      repository.findExpiredPayments.mockReturnValue(
        new Promise<never[]>((resolve) => {
          unblock = () => resolve([]);
        }),
      );

      const first = service.runOnce();
      await service.runOnce();
      expect(repository.findExpiredPayments).toHaveBeenCalledTimes(1);

      unblock();
      await first;
    });

    it('can run again once the previous run is finished', async () => {
      await service.runOnce();
      await service.runOnce();

      expect(repository.findExpiredPayments).toHaveBeenCalledTimes(2);
    });
  });
});
