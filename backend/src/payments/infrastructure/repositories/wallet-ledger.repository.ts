import { Injectable } from '@nestjs/common';
import {
  EscrowStatus as PrismaEscrowStatus,
  MethodePaiement,
  StatutPaiement,
  StatutRetrait,
  TypeTransactionPortefeuille,
} from '@prisma/client';
import { PAYMENT_NOTIFICATION_MESSAGES } from '../../../core/messages/payment-notification.messages';
import { PrismaService } from '../../../prisma/prisma.service';
import { type WalletLedgerPort } from '../../application/ports/wallet-ledger.port';
import { type Payment } from '../../domain/entities/payment.entity';
import { type WithdrawalMethod } from '../../domain/entities/withdrawal-request.entity';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';

const toPrismaWithdrawalMethod = (method: WithdrawalMethod): MethodePaiement =>
  method === 'WAVE' ? MethodePaiement.WAVE : MethodePaiement.ORANGE_MONEY;

@Injectable()
export class WalletLedgerRepository implements WalletLedgerPort {
  constructor(private readonly prisma: PrismaService) {}

  async getAvailableBalance(professionalId: string): Promise<number> {
    const profile = await this.prisma.profilProfessionnel.findUnique({
      where: { id: professionalId },
      select: { soldePortefeuille: true },
    });

    return profile ? Number(profile.soldePortefeuille) : 0;
  }

  async creditReleasedEscrow(payment: Payment): Promise<void> {
    const reference = `wallet:release:${payment.id}`;

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.transactionPortefeuille.findUnique({
        where: { reference },
      });

      if (existing) {
        return;
      }

      // The release is claimed with a conditional write: if a dispute or a
      // refund got there first the escrow is no longer LOCKED, nothing is
      // credited and the whole transaction is aborted.
      const claimed = await tx.paiement.updateMany({
        where: {
          id: payment.id,
          statut: StatutPaiement.SUCCES,
          escrowStatus: PrismaEscrowStatus.LOCKED,
        },
        data: {
          escrowStatus: PrismaEscrowStatus.RELEASED,
          escrowReleasedAt: payment.escrowReleasedAt,
          version: { increment: 1 },
          misAJourLe: new Date(),
        },
      });
      if (claimed.count !== 1) {
        throw PaymentDomainError.escrowAlreadyReleased();
      }

      const updatedProfile = await tx.profilProfessionnel.update({
        where: { id: payment.professionalId },
        data: {
          soldePortefeuille: {
            increment: payment.netAmount.getValue(),
          },
        },
      });

      await tx.transactionPortefeuille.create({
        data: {
          profilProfessionnelId: payment.professionalId,
          paiementId: payment.id,
          type: TypeTransactionPortefeuille.CREDIT_ESCROW,
          montant: payment.netAmount.getValue(),
          soldeApres: updatedProfile.soldePortefeuille,
          description:
            PAYMENT_NOTIFICATION_MESSAGES.WALLET_ESCROW_RELEASED_DESCRIPTION,
          reference,
        },
      });
    });

    payment.markPersisted(payment.version + 1);
  }

  async reserveWithdrawal(params: {
    withdrawalId: string;
    professionalId: string;
    amount: number;
    method: WithdrawalMethod;
    requestedAt: Date;
  }): Promise<void> {
    const reference = `wallet:withdrawal:${params.withdrawalId}`;

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.transactionPortefeuille.findUnique({
        where: { reference },
      });
      if (existing) {
        return;
      }

      // Debit only if the balance covers the amount, in the same statement:
      // two concurrent withdrawals cannot both pass a stale balance check.
      const debited = await tx.profilProfessionnel.updateMany({
        where: {
          id: params.professionalId,
          soldePortefeuille: { gte: params.amount },
        },
        data: { soldePortefeuille: { decrement: params.amount } },
      });
      if (debited.count !== 1) {
        const profile = await tx.profilProfessionnel.findUnique({
          where: { id: params.professionalId },
          select: { soldePortefeuille: true },
        });
        throw PaymentDomainError.insufficientFunds(
          params.amount,
          profile ? Number(profile.soldePortefeuille) : 0,
        );
      }

      const profile = await tx.profilProfessionnel.findUniqueOrThrow({
        where: { id: params.professionalId },
        select: { soldePortefeuille: true },
      });

      await tx.demandeRetrait.create({
        data: {
          id: params.withdrawalId,
          profilProfessionnelId: params.professionalId,
          montant: params.amount,
          methode: toPrismaWithdrawalMethod(params.method),
          statut: StatutRetrait.EN_COURS,
          demandeLe: params.requestedAt,
        },
      });

      await tx.transactionPortefeuille.create({
        data: {
          profilProfessionnelId: params.professionalId,
          type: TypeTransactionPortefeuille.DEBIT_RETRAIT,
          montant: -params.amount,
          soldeApres: profile.soldePortefeuille,
          description:
            PAYMENT_NOTIFICATION_MESSAGES.WALLET_WITHDRAWAL_DEBIT_DESCRIPTION,
          reference,
        },
      });
    });
  }

  async completeWithdrawal(params: {
    withdrawalId: string;
    processedAt: Date;
    gatewayReference: string;
  }): Promise<void> {
    const completed = await this.prisma.demandeRetrait.updateMany({
      where: { id: params.withdrawalId, statut: StatutRetrait.EN_COURS },
      data: {
        statut: StatutRetrait.TERMINE,
        traiteLe: params.processedAt,
        referenceFournisseur: params.gatewayReference,
      },
    });
    if (completed.count !== 1) {
      throw PaymentDomainError.withdrawalAlreadyProcessed('NOT_IN_PROGRESS');
    }
  }

  async failWithdrawal(params: {
    withdrawalId: string;
    professionalId: string;
    amount: number;
  }): Promise<void> {
    const reference = `wallet:withdrawal-failed:${params.withdrawalId}`;

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.transactionPortefeuille.findUnique({
        where: { reference },
      });
      if (existing) {
        return;
      }

      // Only an in-progress withdrawal can fail; a completed one has already
      // left the platform and must never be re-credited.
      const failed = await tx.demandeRetrait.updateMany({
        where: { id: params.withdrawalId, statut: StatutRetrait.EN_COURS },
        data: { statut: StatutRetrait.ECHEC, traiteLe: new Date() },
      });
      if (failed.count !== 1) {
        return;
      }

      const profile = await tx.profilProfessionnel.update({
        where: { id: params.professionalId },
        data: { soldePortefeuille: { increment: params.amount } },
      });

      await tx.transactionPortefeuille.create({
        data: {
          profilProfessionnelId: params.professionalId,
          type: TypeTransactionPortefeuille.REMBOURSEMENT,
          montant: params.amount,
          soldeApres: profile.soldePortefeuille,
          description: 'Retrait echoue : montant restitue au portefeuille.',
          reference,
        },
      });
    });
  }
}
