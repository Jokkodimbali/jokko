import { StatutRetrait, TypeTransactionPortefeuille } from '@prisma/client';
import { WalletLedgerRepository } from './wallet-ledger.repository';

type TxMock = {
  transactionPortefeuille: { findUnique: jest.Mock; create: jest.Mock };
  profilProfessionnel: {
    updateMany: jest.Mock;
    findUnique: jest.Mock;
    findUniqueOrThrow: jest.Mock;
    update: jest.Mock;
  };
  paiement: { updateMany: jest.Mock };
  demandeRetrait: { create: jest.Mock; updateMany: jest.Mock };
};

const buildTx = (): TxMock => ({
  transactionPortefeuille: {
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({}),
  },
  profilProfessionnel: {
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    findUnique: jest.fn().mockResolvedValue({ soldePortefeuille: 1000 }),
    findUniqueOrThrow: jest.fn().mockResolvedValue({ soldePortefeuille: 4000 }),
    update: jest.fn().mockResolvedValue({ soldePortefeuille: 9000 }),
  },
  paiement: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  demandeRetrait: {
    create: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  },
});

describe('WalletLedgerRepository', () => {
  let tx: TxMock;
  let prisma: {
    profilProfessionnel: { findUnique: jest.Mock };
    demandeRetrait: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let repository: WalletLedgerRepository;

  beforeEach(() => {
    tx = buildTx();
    prisma = {
      profilProfessionnel: { findUnique: jest.fn() },
      demandeRetrait: { updateMany: jest.fn() },
      $transaction: jest.fn(async (callback: (client: TxMock) => unknown) =>
        callback(tx),
      ),
    };
    repository = new WalletLedgerRepository(prisma as never);
  });

  describe('creditReleasedEscrow', () => {
    const payment = {
      id: 'payment-1',
      professionalId: 'pro-1',
      version: 4,
      escrowReleasedAt: new Date('2026-12-15T10:00:00Z'),
      netAmount: { getValue: () => 9000 },
      markPersisted: jest.fn(),
    };

    beforeEach(() => {
      payment.markPersisted.mockClear();
    });

    it('claims the escrow, credits the wallet and records the movement', async () => {
      await repository.creditReleasedEscrow(payment as never);

      expect(tx.paiement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'payment-1' }),
          data: expect.objectContaining({ version: { increment: 1 } }),
        }),
      );
      expect(tx.profilProfessionnel.update).toHaveBeenCalledWith({
        where: { id: 'pro-1' },
        data: { soldePortefeuille: { increment: 9000 } },
      });
      expect(tx.transactionPortefeuille.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: TypeTransactionPortefeuille.CREDIT_ESCROW,
          montant: 9000,
          reference: 'wallet:release:payment-1',
        }),
      });
      expect(payment.markPersisted).toHaveBeenCalledWith(5);
    });

    it('credits nothing when a dispute or refund already took the escrow', async () => {
      tx.paiement.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.creditReleasedEscrow(payment as never),
      ).rejects.toMatchObject({ code: 'ESCROW_ALREADY_RELEASED' });

      expect(tx.profilProfessionnel.update).not.toHaveBeenCalled();
      expect(tx.transactionPortefeuille.create).not.toHaveBeenCalled();
      expect(payment.markPersisted).not.toHaveBeenCalled();
    });

    it('is idempotent: a second call with the same reference does nothing', async () => {
      tx.transactionPortefeuille.findUnique.mockResolvedValue({ id: 'tx-1' });

      await repository.creditReleasedEscrow(payment as never);

      expect(tx.paiement.updateMany).not.toHaveBeenCalled();
      expect(tx.profilProfessionnel.update).not.toHaveBeenCalled();
    });
  });

  describe('reserveWithdrawal', () => {
    const params = {
      withdrawalId: 'wd-1',
      professionalId: 'pro-1',
      amount: 5000,
      method: 'WAVE' as const,
      requestedAt: new Date('2026-12-15T10:00:00Z'),
    };

    it('debits only when the balance covers the amount, then records both rows', async () => {
      await repository.reserveWithdrawal(params);

      expect(tx.profilProfessionnel.updateMany).toHaveBeenCalledWith({
        where: { id: 'pro-1', soldePortefeuille: { gte: 5000 } },
        data: { soldePortefeuille: { decrement: 5000 } },
      });
      expect(tx.demandeRetrait.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: 'wd-1',
          montant: 5000,
          statut: StatutRetrait.EN_COURS,
        }),
      });
      expect(tx.transactionPortefeuille.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: TypeTransactionPortefeuille.DEBIT_RETRAIT,
          montant: -5000,
          soldeApres: 4000,
          reference: 'wallet:withdrawal:wd-1',
        }),
      });
    });

    it('rejects an overdraft without creating any row', async () => {
      tx.profilProfessionnel.updateMany.mockResolvedValue({ count: 0 });

      await expect(repository.reserveWithdrawal(params)).rejects.toMatchObject({
        code: 'PAYMENT_INSUFFICIENT_FUNDS',
      });

      expect(tx.demandeRetrait.create).not.toHaveBeenCalled();
      expect(tx.transactionPortefeuille.create).not.toHaveBeenCalled();
    });

    it('does not debit twice when the same withdrawal is replayed', async () => {
      tx.transactionPortefeuille.findUnique.mockResolvedValue({ id: 'tx-1' });

      await repository.reserveWithdrawal(params);

      expect(tx.profilProfessionnel.updateMany).not.toHaveBeenCalled();
      expect(tx.demandeRetrait.create).not.toHaveBeenCalled();
    });
  });

  describe('completeWithdrawal', () => {
    it('moves an in-progress withdrawal to TERMINE', async () => {
      prisma.demandeRetrait.updateMany.mockResolvedValue({ count: 1 });

      await repository.completeWithdrawal({
        withdrawalId: 'wd-1',
        processedAt: new Date('2026-12-15T11:00:00Z'),
        gatewayReference: 'SIM_WD_wd-1',
      });

      expect(prisma.demandeRetrait.updateMany).toHaveBeenCalledWith({
        where: { id: 'wd-1', statut: StatutRetrait.EN_COURS },
        data: expect.objectContaining({
          statut: StatutRetrait.TERMINE,
          referenceFournisseur: 'SIM_WD_wd-1',
        }),
      });
    });

    it('refuses to complete a withdrawal that is no longer in progress', async () => {
      prisma.demandeRetrait.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.completeWithdrawal({
          withdrawalId: 'wd-1',
          processedAt: new Date(),
          gatewayReference: 'ref',
        }),
      ).rejects.toMatchObject({ code: 'WITHDRAWAL_ALREADY_PROCESSED' });
    });
  });

  describe('failWithdrawal', () => {
    const params = {
      withdrawalId: 'wd-1',
      professionalId: 'pro-1',
      amount: 5000,
    };

    it('restores the balance of an in-progress withdrawal', async () => {
      await repository.failWithdrawal(params);

      expect(tx.demandeRetrait.updateMany).toHaveBeenCalledWith({
        where: { id: 'wd-1', statut: StatutRetrait.EN_COURS },
        data: expect.objectContaining({ statut: StatutRetrait.ECHEC }),
      });
      expect(tx.profilProfessionnel.update).toHaveBeenCalledWith({
        where: { id: 'pro-1' },
        data: { soldePortefeuille: { increment: 5000 } },
      });
      expect(tx.transactionPortefeuille.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: TypeTransactionPortefeuille.REMBOURSEMENT,
          montant: 5000,
          reference: 'wallet:withdrawal-failed:wd-1',
        }),
      });
    });

    it('never re-credits a withdrawal that already completed', async () => {
      tx.demandeRetrait.updateMany.mockResolvedValue({ count: 0 });

      await repository.failWithdrawal(params);

      expect(tx.profilProfessionnel.update).not.toHaveBeenCalled();
      expect(tx.transactionPortefeuille.create).not.toHaveBeenCalled();
    });

    it('does not credit twice when called again for the same withdrawal', async () => {
      tx.transactionPortefeuille.findUnique.mockResolvedValue({ id: 'tx-2' });

      await repository.failWithdrawal(params);

      expect(tx.demandeRetrait.updateMany).not.toHaveBeenCalled();
      expect(tx.profilProfessionnel.update).not.toHaveBeenCalled();
    });
  });

  describe('getAvailableBalance', () => {
    it('returns 0 for an unknown professional', async () => {
      prisma.profilProfessionnel.findUnique.mockResolvedValue(null);

      await expect(repository.getAvailableBalance('ghost')).resolves.toBe(0);
    });

    it('returns the stored balance as a number', async () => {
      prisma.profilProfessionnel.findUnique.mockResolvedValue({
        soldePortefeuille: '12500',
      });

      await expect(repository.getAvailableBalance('pro-1')).resolves.toBe(
        12500,
      );
    });
  });
});
