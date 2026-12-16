import { Inject, Injectable } from '@nestjs/common';
import {
  EscrowStatus,
  StatutPaiement,
  StatutReservation,
  TypeTransactionPortefeuille,
} from '@prisma/client';
import { OnEvent } from '@nestjs/event-emitter';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { appHttpException } from '../../../core/http/app-http.exception';
import { domainMessage } from '../../../core/messages/domain-message.catalog';
import { PaymentMethod } from '../../domain/value-objects/payment-types.vo';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  PAYMENT_GATEWAY_PORT,
  type PaymentGateway,
} from '../ports/payment-gateway.port';
import { DeliveryCancellationService } from './delivery-cancellation.service';

type WalletRecovery = {
  disputeId: string;
  paymentId: string;
  professionalId: string;
  amount: number;
};

/** Performs the external client refund before a dispute can be finalised. */
@Injectable()
export class DisputeRefundService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_GATEWAY_PORT)
    private readonly paymentGateway: PaymentGateway,
    private readonly config: ConfigService,
    private readonly deliveries: DeliveryCancellationService,
  ) {}

  /**
   * Simulated refunds are legitimate while the whole gateway is simulated
   * (no real money was ever collected). Against a real provider they are
   * refused: a refund that never reached the provider must not be recorded
   * as done.
   */
  private allowSimulatedRefunds(): boolean {
    const mode =
      this.config.get<string>('PAYMENT_GATEWAY_MODE') ??
      (this.config.get<string>('NODE_ENV') === 'production'
        ? 'external'
        : 'mock');
    return mode === 'mock';
  }

  /** Admin-initiated refund of a captured payment still held in escrow. */
  async refundForAdmin(input: {
    paymentId: string;
    reason: string;
  }): Promise<void> {
    const payment = await this.prisma.paiement.findUnique({
      where: { id: input.paymentId },
      select: {
        id: true,
        montant: true,
        statut: true,
        reservationId: true,
        reservation: { select: { statut: true } },
      },
    });
    if (!payment) {
      throw appHttpException('PAYMENTS_REFUND_PAYMENT_MISSING');
    }
    if (
      payment.statut !== StatutPaiement.SUCCES &&
      payment.statut !== StatutPaiement.REMBOURSE
    ) {
      throw appHttpException('PAYMENTS_CANCELLATION_REFUND_NOT_AVAILABLE');
    }

    // An open dispute decides who gets the money: refunding around it would
    // leave the dispute impossible to close.
    if (payment.reservation.statut === StatutReservation.LITIGE) {
      throw appHttpException('PAYMENTS_REFUND_REQUIRES_DISPUTE_RESOLUTION');
    }

    await this.processRefund({
      paymentId: payment.id,
      amount: Number(payment.montant),
      reason: input.reason,
      idempotencyKey: `admin-refund:${payment.id}`,
      reservationId: payment.reservationId,
      markPaymentRefunded: true,
    });

    // The client got the money back: the service must no longer be performed.
    await this.prisma.reservation.updateMany({
      where: {
        id: payment.reservationId,
        statut: {
          in: [
            StatutReservation.CONFIRMEE,
            StatutReservation.PAYEE_SEQUESTRE,
            StatutReservation.EN_COURS,
          ],
        },
      },
      data: {
        statut: StatutReservation.ANNULEE,
        raisonAnnulation: input.reason,
      },
    });
    await this.deliveries.switchToPickup(payment.reservationId);
  }

  async refundForDispute(input: {
    disputeId: string;
    paymentId: string;
    amount: number;
    reason: string;
  }): Promise<void> {
    if (input.amount <= 0) return;

    await this.processRefund({
      paymentId: input.paymentId,
      amount: input.amount,
      reason: input.reason,
      idempotencyKey: `dispute-refund:${input.disputeId}`,
      disputeId: input.disputeId,
    });
  }

  async refundForCancellation(input: {
    reservationId: string;
    reason: string;
    paymentRequired?: boolean;
    cancelledByClient?: boolean;
  }): Promise<void> {
    if (
      input.cancelledByClient === false &&
      (await this.deliveries.reopenAfterCourierCancellation(
        input.reservationId,
      ))
    ) {
      return;
    }

    const payment = await this.prisma.paiement.findUnique({
      where: { reservationId: input.reservationId },
      select: { id: true, montant: true, statut: true },
    });
    if (!payment) {
      if (input.paymentRequired)
        throw appHttpException('PAYMENTS_CANCELLATION_PAYMENT_MISSING');
      return;
    }
    if (payment.statut === StatutPaiement.EN_ATTENTE) {
      // Nothing was collected yet. If it gets captured after the cancellation,
      // the maintenance job refunds payments of closed reservations.
      if (!input.paymentRequired) return;
      throw appHttpException('PAYMENTS_CANCELLATION_PAYMENT_PENDING');
    }
    if (payment.statut === StatutPaiement.ECHEC) {
      if (input.paymentRequired)
        throw appHttpException('PAYMENTS_CANCELLATION_PAYMENT_MISSING');
      return;
    }
    if (
      payment.statut !== StatutPaiement.SUCCES &&
      payment.statut !== StatutPaiement.REMBOURSE
    ) {
      throw appHttpException('PAYMENTS_CANCELLATION_REFUND_NOT_AVAILABLE');
    }
    if (Number(payment.montant) <= 0) {
      throw appHttpException('PAYMENTS_CANCELLATION_REFUND_INVALID_AMOUNT');
    }

    await this.processRefund({
      paymentId: payment.id,
      amount: Number(payment.montant),
      reason: input.reason,
      idempotencyKey: `reservation-cancellation-refund:${input.reservationId}`,
      reservationId: input.reservationId,
      markPaymentRefunded: true,
    });
    await this.deliveries.switchToPickup(input.reservationId);
  }

  private async processRefund(input: {
    paymentId: string;
    amount: number;
    reason: string;
    idempotencyKey: string;
    disputeId?: string;
    reservationId?: string;
    markPaymentRefunded?: boolean;
  }): Promise<void> {
    const refundKey = input.disputeId
      ? { litigeId: input.disputeId }
      : { reservationId: input.reservationId! };
    const existing = await this.prisma.remboursementPaiement.findUnique({
      where: refundKey,
    });
    if (existing?.statut === 'TERMINE') {
      if (existing.estSimule && !this.allowSimulatedRefunds()) {
        throw appHttpException('PAYMENTS_REAL_REFUND_PROVIDER_REQUIRED');
      }
      if (input.markPaymentRefunded) {
        await this.markCancellationPaymentRefunded(
          input.paymentId,
          input.reason,
        );
      }
      return;
    }
    if (existing?.statut === 'EN_COURS') {
      throw appHttpException('PAYMENTS_REFUND_IN_PROGRESS');
    }

    const payment = await this.prisma.paiement.findUnique({
      where: { id: input.paymentId },
      select: {
        gatewayReference: true,
        referenceFournisseur: true,
        escrowStatus: true,
        methode: true,
        montant: true,
        montantNet: true,
        professionalId: true,
      },
    });
    if (!payment?.gatewayReference && !payment?.referenceFournisseur) {
      throw appHttpException('PAYMENTS_REFUND_REFERENCE_MISSING');
    }
    // Once released, only a dispute can still refund the client: the share
    // already paid to the professional is taken back from their wallet.
    const released =
      payment.escrowStatus === 'RELEASED' && Boolean(input.disputeId);
    if (!released && !['LOCKED', 'DISPUTED'].includes(payment.escrowStatus)) {
      throw appHttpException('PAYMENTS_REFUND_ESCROW_NOT_AVAILABLE');
    }

    // One payment can be refunded once, whatever the entry point (dispute,
    // cancellation, admin): another refund already running or done blocks it.
    const otherRefund = await this.prisma.remboursementPaiement.findFirst({
      where: {
        paiementId: input.paymentId,
        statut: { in: ['EN_COURS', 'TERMINE'] },
        ...(existing ? { id: { not: existing.id } } : {}),
      },
      select: { id: true },
    });
    if (otherRefund) {
      throw appHttpException('PAYMENTS_REFUND_ALREADY_EXISTS');
    }

    // Reserved before calling the provider, so that a withdrawal running at the
    // same time cannot spend the money the client is about to get back.
    const recovery =
      released && input.disputeId
        ? {
            disputeId: input.disputeId,
            paymentId: input.paymentId,
            professionalId: payment.professionalId,
            amount: this.professionalShare(
              input.amount,
              Number(payment.montant),
              Number(payment.montantNet),
            ),
          }
        : null;
    if (recovery) await this.reserveWalletRecovery(recovery);

    const refund = existing
      ? await this.prisma.remboursementPaiement.update({
          where: { id: existing.id },
          data: {
            statut: 'EN_COURS',
            erreur: null,
            montant: input.amount,
            motif: input.reason,
          },
        })
      : await this.prisma.remboursementPaiement.create({
          data: {
            id: randomUUID(),
            paiementId: input.paymentId,
            ...refundKey,
            montant: input.amount,
            motif: input.reason,
            cleIdempotence: input.idempotencyKey,
          },
        });

    try {
      const response = await this.paymentGateway.processRefund({
        gatewayReference:
          payment.gatewayReference ?? payment.referenceFournisseur!,
        amount: input.amount,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        ...(payment.methode
          ? {
              method:
                payment.methode === 'ORANGE_MONEY'
                  ? PaymentMethod.ORANGE_MONEY
                  : payment.methode === 'CARTE'
                    ? PaymentMethod.CARD
                    : PaymentMethod.WAVE,
            }
          : {}),
      });
      if (!response.success) {
        throw new Error(response.error || 'PAYMENTS_REFUND_PROVIDER_REJECTED');
      }
      const simulated = response.data?.['simulated'] === true;
      if (simulated && !this.allowSimulatedRefunds()) {
        throw appHttpException('PAYMENTS_REAL_REFUND_PROVIDER_REQUIRED');
      }
      await this.prisma.remboursementPaiement.update({
        where: { id: refund.id },
        data: {
          statut: 'TERMINE',
          estSimule: simulated,
          referenceFournisseur: response.gatewayReference ?? null,
          termineLe: new Date(),
        },
      });
    } catch (error) {
      await this.prisma.remboursementPaiement.update({
        where: { id: refund.id },
        data: {
          statut: 'ECHEC',
          erreur:
            error instanceof Error ? error.message : 'PAYMENTS_REFUND_FAILED',
        },
      });
      if (recovery) await this.cancelWalletRecovery(recovery);
      throw error;
    }
    if (input.markPaymentRefunded) {
      await this.markCancellationPaymentRefunded(input.paymentId, input.reason);
    }
  }

  private professionalShare(
    refund: number,
    gross: number,
    net: number,
  ): number {
    const round = (value: number) => Math.round(value * 100) / 100;
    return round(net - round(net * (1 - refund / gross)));
  }

  private async reserveWalletRecovery(recovery: WalletRecovery) {
    const prefix = `wallet:dispute-reversal:${recovery.disputeId}:`;
    await this.prisma.$transaction(async (tx) => {
      const entries = await tx.transactionPortefeuille.findMany({
        where: { reference: { startsWith: prefix } },
        select: { montant: true },
      });
      if (entries.reduce((sum, entry) => sum + Number(entry.montant), 0) < 0) {
        return;
      }

      const debited = await tx.profilProfessionnel.updateMany({
        where: {
          id: recovery.professionalId,
          soldePortefeuille: { gte: recovery.amount },
        },
        data: { soldePortefeuille: { decrement: recovery.amount } },
      });
      if (debited.count !== 1) {
        throw appHttpException('PAYMENTS_REFUND_WALLET_INSUFFICIENT');
      }
      const profile = await tx.profilProfessionnel.findUniqueOrThrow({
        where: { id: recovery.professionalId },
        select: { soldePortefeuille: true },
      });
      await tx.transactionPortefeuille.create({
        data: {
          profilProfessionnelId: recovery.professionalId,
          paiementId: recovery.paymentId,
          type: TypeTransactionPortefeuille.AJUSTEMENT,
          montant: -recovery.amount,
          soldeApres: profile.soldePortefeuille,
          description: domainMessage('DISPUTE_WALLET_RECOVERY_DESCRIPTION'),
          reference: `${prefix}${entries.length + 1}`,
        },
      });
    });
  }

  private async cancelWalletRecovery(recovery: WalletRecovery) {
    const prefix = `wallet:dispute-reversal:${recovery.disputeId}:`;
    await this.prisma.$transaction(async (tx) => {
      const entries = await tx.transactionPortefeuille.findMany({
        where: { reference: { startsWith: prefix } },
        select: { montant: true },
      });
      const taken = -entries.reduce(
        (sum, entry) => sum + Number(entry.montant),
        0,
      );
      if (taken <= 0) return;

      const profile = await tx.profilProfessionnel.update({
        where: { id: recovery.professionalId },
        data: { soldePortefeuille: { increment: taken } },
        select: { soldePortefeuille: true },
      });
      await tx.transactionPortefeuille.create({
        data: {
          profilProfessionnelId: recovery.professionalId,
          paiementId: recovery.paymentId,
          type: TypeTransactionPortefeuille.AJUSTEMENT,
          montant: taken,
          soldeApres: profile.soldePortefeuille,
          description: domainMessage(
            'DISPUTE_WALLET_RECOVERY_CANCELLED_DESCRIPTION',
          ),
          reference: `${prefix}${entries.length + 1}`,
        },
      });
    });
  }

  private async markCancellationPaymentRefunded(
    paymentId: string,
    reason: string,
  ): Promise<void> {
    const result = await this.prisma.paiement.updateMany({
      where: {
        id: paymentId,
        statut: StatutPaiement.SUCCES,
        escrowStatus: { in: [EscrowStatus.LOCKED, EscrowStatus.DISPUTED] },
      },
      data: {
        statut: StatutPaiement.REMBOURSE,
        escrowStatus: EscrowStatus.REFUNDED,
        raisonRemboursement: reason,
      },
    });
    if (result.count > 0) return;
    const payment = await this.prisma.paiement.findUnique({
      where: { id: paymentId },
      select: { statut: true, escrowStatus: true },
    });
    if (
      payment?.statut !== StatutPaiement.REMBOURSE ||
      payment.escrowStatus !== EscrowStatus.REFUNDED
    ) {
      throw appHttpException('PAYMENTS_CANCELLATION_REFUND_STATUS_NOT_UPDATED');
    }
  }

  @OnEvent('disputes.refund.requested', { suppressErrors: false })
  async handleRefundRequested(input: {
    disputeId: string;
    paymentId: string;
    amount: number;
    reason: string;
  }): Promise<void> {
    await this.refundForDispute(input);
  }

  @OnEvent('reservations.cancellation.refund.requested', {
    suppressErrors: false,
  })
  async handleCancellationRefundRequested(input: {
    reservationId: string;
    reason: string;
    paymentRequired?: boolean;
    cancelledByClient?: boolean;
  }): Promise<void> {
    await this.refundForCancellation(input);
  }
}
