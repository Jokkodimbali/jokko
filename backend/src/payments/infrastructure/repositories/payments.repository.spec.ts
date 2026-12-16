import { Prisma } from '@prisma/client';
import { Payment } from '../../domain/entities/payment.entity';
import { PaymentAmount } from '../../domain/value-objects/payment-amount.vo';
import { PaymentMethod } from '../../domain/value-objects/payment-types.vo';
import { PaymentsRepositoryImpl } from './payments.repository';

const uniqueViolation = (): Prisma.PrismaClientKnownRequestError =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

const newPayment = (): Payment =>
  Payment.create({
    id: 'payment-1',
    bookingId: 'booking-1',
    clientId: 'client-1',
    professionalId: 'professional-1',
    method: PaymentMethod.WAVE,
    amount: PaymentAmount.create(10_000),
  });

describe('PaymentsRepositoryImpl', () => {
  let prisma: {
    paiement: {
      updateMany: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
    };
  };
  let repository: PaymentsRepositoryImpl;

  beforeEach(() => {
    prisma = {
      paiement: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    repository = new PaymentsRepositoryImpl(prisma as never);
  });

  describe('save (optimistic locking)', () => {
    it('only updates the row if its version is still the one that was read', async () => {
      const payment = newPayment();
      const versionRead = payment.version;

      await repository.save(payment);

      expect(prisma.paiement.updateMany).toHaveBeenCalledWith({
        where: { id: 'payment-1', version: versionRead },
        data: expect.objectContaining({ version: { increment: 1 } }),
      });
      expect(payment.version).toBe(versionRead + 1);
      expect(prisma.paiement.create).not.toHaveBeenCalled();
    });

    it('rejects a stale write instead of overwriting a newer state', async () => {
      const payment = newPayment();
      prisma.paiement.updateMany.mockResolvedValue({ count: 0 });
      prisma.paiement.findUnique.mockResolvedValue({ id: 'payment-1' });

      await expect(repository.save(payment)).rejects.toMatchObject({
        code: 'PAYMENT_CONCURRENT_UPDATE',
      });

      expect(prisma.paiement.create).not.toHaveBeenCalled();
    });

    it('inserts the payment the first time it is saved', async () => {
      const payment = newPayment();
      const versionRead = payment.version;
      prisma.paiement.updateMany.mockResolvedValue({ count: 0 });
      prisma.paiement.findUnique.mockResolvedValue(null);

      await repository.save(payment);

      expect(prisma.paiement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: 'payment-1',
          reservationId: 'booking-1',
          montant: 10_000,
          version: versionRead + 1,
        }),
      });
      expect(payment.version).toBe(versionRead + 1);
    });

    it('reports a payment already in progress when two initiations race', async () => {
      const payment = newPayment();
      prisma.paiement.updateMany.mockResolvedValue({ count: 0 });
      prisma.paiement.findUnique.mockResolvedValue(null);
      prisma.paiement.create.mockRejectedValue(uniqueViolation());

      await expect(repository.save(payment)).rejects.toMatchObject({
        code: 'PAYMENT_IN_PROGRESS',
      });
    });

    it('does not hide an unexpected database error', async () => {
      const payment = newPayment();
      prisma.paiement.updateMany.mockResolvedValue({ count: 0 });
      prisma.paiement.findUnique.mockResolvedValue(null);
      prisma.paiement.create.mockRejectedValue(new Error('db down'));

      await expect(repository.save(payment)).rejects.toThrow('db down');
    });
  });

  describe('page size', () => {
    it.each([
      [undefined, 20],
      [0, 20],
      [-5, 20],
      [10, 10],
      [100, 100],
      [5000, 100],
    ])('limit %s asks the database for %s rows', async (limit, expected) => {
      await repository.findByClientId('client-1', { limit });

      expect(prisma.paiement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: expected }),
      );
    });

    it('applies the same cap to the provider history', async () => {
      await repository.findByProfessionalId('pro-1', { limit: 9999 });

      expect(prisma.paiement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 100 }),
      );
    });
  });

  describe('findDueEscrowReleases', () => {
    it('only selects captured, locked payments of completed reservations', async () => {
      const now = new Date('2026-12-15T12:00:00Z');

      await repository.findDueEscrowReleases(now, 48 * 3_600_000, 25);

      const query = prisma.paiement.findMany.mock.calls[0][0];
      expect(query.where).toMatchObject({
        statut: 'SUCCES',
        escrowStatus: 'LOCKED',
        reservation: { statut: 'TERMINEE' },
      });
      expect(query.take).toBe(25);
      // Either the stored window is over, or a legacy row aged past the delay.
      expect(query.where.OR).toEqual([
        { escrowReleasableAt: { lte: now } },
        {
          escrowReleasableAt: null,
          misAJourLe: { lt: new Date(now.getTime() - 48 * 3_600_000) },
        },
      ]);
    });
  });
});
