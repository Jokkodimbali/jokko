import { Prisma, StatutReservation, StatutRetrait } from '@prisma/client';
import { UsersRepository } from './users.repository';

describe('UsersRepository', () => {
  const tx = {
    utilisateur: { update: jest.fn() },
    sessionAuthentification: { updateMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(),
    profilProfessionnel: { findUnique: jest.fn() },
    reservation: { count: jest.fn() },
    demandeRetrait: { count: jest.fn() },
  };
  let repository: UsersRepository;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    repository = new UsersRepository(prisma as never);
  });

  describe('updatePasswordHashById', () => {
    it('stores the hash and revokes every open session in one transaction', async () => {
      const result = await repository.updatePasswordHashById('u1', 'new-hash');

      expect(result).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.utilisateur.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { motDePasseHash: 'new-hash' },
        select: { id: true },
      });
      expect(tx.sessionAuthentification.updateMany).toHaveBeenCalledWith({
        where: { utilisateurId: 'u1', revoqueLe: null },
        data: { revoqueLe: expect.any(Date) },
      });
    });

    it('reports an unknown account without revoking anything', async () => {
      tx.utilisateur.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('missing', {
          code: 'P2025',
          clientVersion: 'test',
        }),
      );

      const result = await repository.updatePasswordHashById('ghost', 'hash');

      expect(result).toBe(false);
      expect(tx.sessionAuthentification.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('getAccountDeletionBlockers', () => {
    it('counts unsettled reservations on both sides and the professional wallet', async () => {
      prisma.profilProfessionnel.findUnique.mockResolvedValue({
        id: 'p1',
        soldePortefeuille: '12500.50',
      });
      prisma.reservation.count.mockResolvedValue(2);
      prisma.demandeRetrait.count.mockResolvedValue(1);

      const blockers = await repository.getAccountDeletionBlockers('u1');

      expect(blockers).toEqual({
        activeReservations: 2,
        walletBalance: 12500.5,
        pendingWithdrawals: 1,
      });
      expect(prisma.reservation.count).toHaveBeenCalledWith({
        where: {
          statut: {
            in: [
              StatutReservation.CONFIRMEE,
              StatutReservation.PAYEE_SEQUESTRE,
              StatutReservation.EN_COURS,
              StatutReservation.LITIGE,
            ],
          },
          OR: [{ clientId: 'u1' }, { professionnelId: 'p1' }],
        },
      });
      expect(prisma.demandeRetrait.count).toHaveBeenCalledWith({
        where: {
          profilProfessionnelId: 'p1',
          statut: { in: [StatutRetrait.EN_ATTENTE, StatutRetrait.EN_COURS] },
        },
      });
    });

    it('only looks at client reservations for an account without professional profile', async () => {
      prisma.profilProfessionnel.findUnique.mockResolvedValue(null);
      prisma.reservation.count.mockResolvedValue(0);

      const blockers = await repository.getAccountDeletionBlockers('u1');

      expect(blockers).toEqual({
        activeReservations: 0,
        walletBalance: 0,
        pendingWithdrawals: 0,
      });
      expect(prisma.reservation.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ OR: [{ clientId: 'u1' }] }),
        }),
      );
      expect(prisma.demandeRetrait.count).not.toHaveBeenCalled();
    });
  });
});
