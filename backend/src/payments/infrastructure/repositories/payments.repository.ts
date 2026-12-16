import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type EscrowStatus as PrismaEscrowStatus,
  type MethodePaiement,
  type StatutPaiement,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { PaymentsRepository } from '../../application/ports/payments-repository.port';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';
import { Payment } from '../../domain/entities/payment.entity';
import {
  EscrowStatus,
  PaymentMethod,
  PaymentStatus,
} from '../../domain/value-objects/payment-types.vo';

type PaymentRecord = Prisma.PaiementGetPayload<Record<string, never>>;

type ClientPaymentFilters = {
  status?: PaymentStatus;
  method?: PaymentMethod;
  limit?: number;
  offset?: number;
};

type ProfessionalPaymentFilters = {
  status?: PaymentStatus;
  escrowStatus?: EscrowStatus;
  limit?: number;
  offset?: number;
};

const toPrismaMethod = (method: PaymentMethod): MethodePaiement => {
  switch (method) {
    case PaymentMethod.WAVE:
      return 'WAVE';
    case PaymentMethod.ORANGE_MONEY:
      return 'ORANGE_MONEY';
    case PaymentMethod.CARD:
      return 'CARTE';
  }
};

const toPrismaStatus = (status: PaymentStatus): StatutPaiement => {
  switch (status) {
    case PaymentStatus.PENDING:
    case PaymentStatus.PROCESSING:
      return 'EN_ATTENTE';
    case PaymentStatus.SUCCESS:
      return 'SUCCES';
    case PaymentStatus.FAILED:
    case PaymentStatus.CANCELLED:
      return 'ECHEC';
    case PaymentStatus.REFUNDED:
      return 'REMBOURSE';
  }
};

const toDomainStatus = (status: StatutPaiement): PaymentStatus => {
  switch (status) {
    case 'EN_ATTENTE':
      return PaymentStatus.PENDING;
    case 'SUCCES':
      return PaymentStatus.SUCCESS;
    case 'ECHEC':
      return PaymentStatus.FAILED;
    case 'REMBOURSE':
      return PaymentStatus.REFUNDED;
  }
};

const toDomainMethod = (method: MethodePaiement): PaymentMethod => {
  switch (method) {
    case 'WAVE':
      return PaymentMethod.WAVE;
    case 'ORANGE_MONEY':
      return PaymentMethod.ORANGE_MONEY;
    case 'CARTE':
      return PaymentMethod.CARD;
  }
};

const toDomainEscrowStatus = (status: PrismaEscrowStatus): EscrowStatus => {
  return status as EscrowStatus;
};

const toPrismaEscrowStatus = (status: EscrowStatus): PrismaEscrowStatus => {
  return status as PrismaEscrowStatus;
};

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;

/** Never let a client ask for an unbounded page. */
const clampPageSize = (limit?: number): number =>
  limit && limit > 0 ? Math.min(limit, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;

const mapPaymentRecord = (record: PaymentRecord): Payment =>
  Payment.reconstitute({
    id: record.id,
    bookingId: record.reservationId,
    clientId: record.clientId,
    professionalId: record.professionalId,
    method: toDomainMethod(record.methode),
    status: toDomainStatus(record.statut),
    escrowStatus: toDomainEscrowStatus(record.escrowStatus),
    amount: Number(record.montant),
    commissionAmount: Number(record.montantCommission),
    netAmount: Number(record.montantNet),
    transactionReference:
      record.referenceTransaction || record.referenceFournisseur || null,
    gatewayReference: record.gatewayReference || null,
    processedAt: record.processedAt || null,
    escrowReleasedAt: record.escrowReleasedAt || null,
    disputedAt: record.disputedAt || null,
    refundReason: record.raisonRemboursement || null,
    escrowReleasableAt: record.escrowReleasableAt || null,
    version: record.version,
    createdAt: record.creeLe,
    updatedAt: record.misAJourLe || record.creeLe,
  });

@Injectable()
export class PaymentsRepositoryImpl implements PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Optimistic write: the row is only updated when nobody else changed it
   * since it was loaded (`version`), so two concurrent webhooks or a webhook
   * racing a manual verification cannot overwrite each other. A payment that
   * does not exist yet is created.
   */
  async save(payment: Payment): Promise<void> {
    const data = {
      reservationId: payment.bookingId,
      clientId: payment.clientId,
      professionalId: payment.professionalId,
      montant: payment.amount.getValue(),
      montantCommission: payment.commissionAmount.getValue(),
      montantNet: payment.netAmount.getValue(),
      methode: toPrismaMethod(payment.method),
      statut: toPrismaStatus(payment.status),
      escrowStatus: toPrismaEscrowStatus(payment.escrowStatus),
      referenceTransaction: payment.transactionReference?.getValue() || null,
      gatewayReference: payment.gatewayReference || null,
      processedAt: payment.processedAt,
      escrowReleasedAt: payment.escrowReleasedAt,
      disputedAt: payment.disputedAt,
      raisonRemboursement: payment.refundReason,
      escrowReleasableAt: payment.escrowReleasableAt,
    };

    const updated = await this.prisma.paiement.updateMany({
      where: { id: payment.id, version: payment.version },
      data: { ...data, version: { increment: 1 }, misAJourLe: new Date() },
    });

    if (updated.count === 1) {
      payment.markPersisted(payment.version + 1);
      return;
    }

    const existing = await this.prisma.paiement.findUnique({
      where: { id: payment.id },
      select: { id: true },
    });
    if (existing) {
      throw PaymentDomainError.concurrentUpdate();
    }

    try {
      await this.prisma.paiement.create({
        data: { id: payment.id, ...data, version: payment.version + 1 },
      });
      payment.markPersisted(payment.version + 1);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // A payment already exists for this reservation (concurrent initiate).
        throw PaymentDomainError.paymentInProgress();
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Payment | null> {
    const record = await this.prisma.paiement.findUnique({ where: { id } });
    return record ? mapPaymentRecord(record) : null;
  }

  async findByBookingId(bookingId: string): Promise<Payment | null> {
    const record = await this.prisma.paiement.findUnique({
      where: { reservationId: bookingId },
    });
    return record ? mapPaymentRecord(record) : null;
  }

  async findByTransactionReference(reference: string): Promise<Payment | null> {
    const record = await this.prisma.paiement.findFirst({
      where: {
        OR: [
          { referenceTransaction: reference },
          { referenceFournisseur: reference },
          { gatewayReference: reference },
        ],
      },
    });
    return record ? mapPaymentRecord(record) : null;
  }

  async findByClientId(
    clientId?: string,
    filters?: ClientPaymentFilters,
  ): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: this.buildClientWhere(clientId, filters),
      orderBy: { creeLe: 'desc' },
      take: clampPageSize(filters?.limit),
      skip: filters?.offset || 0,
    });

    return records.map(mapPaymentRecord);
  }

  async findByProfessionalId(
    professionalId?: string,
    filters?: ProfessionalPaymentFilters,
  ): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: this.buildProfessionalWhere(professionalId, filters),
      orderBy: { creeLe: 'desc' },
      take: clampPageSize(filters?.limit),
      skip: filters?.offset || 0,
    });

    return records.map(mapPaymentRecord);
  }

  async countByClientId(
    clientId?: string,
    filters?: ClientPaymentFilters,
  ): Promise<number> {
    return this.prisma.paiement.count({
      where: this.buildClientWhere(clientId, filters),
    });
  }

  async countByProfessionalId(
    professionalId?: string,
    filters?: ProfessionalPaymentFilters,
  ): Promise<number> {
    return this.prisma.paiement.count({
      where: this.buildProfessionalWhere(professionalId, filters),
    });
  }

  async updatePaymentStatus(
    id: string,
    status: PaymentStatus,
    gatewayReference?: string,
    processedAt?: Date,
  ): Promise<void> {
    await this.prisma.paiement.update({
      where: { id },
      data: {
        statut: toPrismaStatus(status),
        gatewayReference,
        processedAt,
        misAJourLe: new Date(),
      },
    });
  }

  async updateEscrowStatus(
    id: string,
    escrowStatus: EscrowStatus,
    escrowReleasedAt?: Date,
    disputedAt?: Date,
  ): Promise<void> {
    await this.prisma.paiement.update({
      where: { id },
      data: {
        escrowStatus: toPrismaEscrowStatus(escrowStatus),
        escrowReleasedAt,
        disputedAt,
        misAJourLe: new Date(),
      },
    });
  }

  async findPendingEscrowReleases(): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: {
        statut: 'SUCCES',
        escrowStatus: 'LOCKED',
      },
      orderBy: { creeLe: 'asc' },
    });

    return records.map(mapPaymentRecord);
  }

  /**
   * Captured payments whose contestation window is over and whose service is
   * completed without dispute. Legacy rows without a window fall back to the
   * last update time.
   */
  async findDueEscrowReleases(
    now: Date,
    fallbackWindowMs: number,
    limit: number,
  ): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: {
        statut: 'SUCCES',
        escrowStatus: 'LOCKED',
        reservation: { statut: 'TERMINEE' },
        OR: [
          { escrowReleasableAt: { lte: now } },
          {
            escrowReleasableAt: null,
            misAJourLe: { lt: new Date(now.getTime() - fallbackWindowMs) },
          },
        ],
      },
      orderBy: { creeLe: 'asc' },
      take: limit,
    });

    return records.map(mapPaymentRecord);
  }

  /** Captured payments whose reservation never reached PAYEE_SEQUESTRE. */
  async findCapturedPaymentsWithUnpaidReservation(
    limit: number,
  ): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: {
        statut: 'SUCCES',
        escrowStatus: 'LOCKED',
        reservation: { statut: 'CONFIRMEE' },
      },
      orderBy: { creeLe: 'asc' },
      take: limit,
    });

    return records.map(mapPaymentRecord);
  }

  /**
   * Money captured for a reservation that was cancelled / no-show: it must be
   * refunded. `olderThan` leaves the regular cancellation flow time to refund
   * on its own first.
   */
  async findCapturedPaymentsOnClosedReservations(
    olderThan: Date,
    limit: number,
  ): Promise<Payment[]> {
    const records = await this.prisma.paiement.findMany({
      where: {
        statut: 'SUCCES',
        escrowStatus: 'LOCKED',
        misAJourLe: { lt: olderThan },
        reservation: { statut: { in: ['ANNULEE', 'NO_SHOW'] } },
      },
      orderBy: { creeLe: 'asc' },
      take: limit,
    });

    return records.map(mapPaymentRecord);
  }

  async findExpiredPayments(
    maxAgeMs: number = 30 * 60 * 1000,
    limit = 100,
  ): Promise<Payment[]> {
    const cutoff = new Date(Date.now() - maxAgeMs);

    const records = await this.prisma.paiement.findMany({
      where: {
        statut: 'EN_ATTENTE',
        misAJourLe: { lt: cutoff },
      },
      orderBy: { creeLe: 'asc' },
      take: limit,
    });

    return records.map(mapPaymentRecord);
  }

  async getAdminStatistics(): Promise<{
    totalPayments: number;
    totalRevenue: number;
    totalGrossAmount: number;
    pendingEscrowReleases: number;
    totalEscrowAmount: number;
  }> {
    const [
      totalPayments,
      paymentAggregates,
      pendingEscrowReleases,
      pendingEscrowAggregates,
    ] = await this.prisma.$transaction([
      this.prisma.paiement.count(),
      this.prisma.paiement.aggregate({
        where: { statut: 'SUCCES' },
        _sum: {
          montant: true,
          montantCommission: true,
        },
      }),
      this.prisma.paiement.count({
        where: {
          statut: 'SUCCES',
          escrowStatus: 'LOCKED',
        },
      }),
      this.prisma.paiement.aggregate({
        where: {
          statut: 'SUCCES',
          escrowStatus: 'LOCKED',
        },
        _sum: {
          montantNet: true,
        },
      }),
    ]);

    return {
      totalPayments,
      totalRevenue: Number(paymentAggregates._sum.montantCommission ?? 0),
      totalGrossAmount: Number(paymentAggregates._sum.montant ?? 0),
      pendingEscrowReleases,
      totalEscrowAmount: Number(pendingEscrowAggregates._sum.montantNet ?? 0),
    };
  }

  private buildClientWhere(
    clientId?: string,
    filters?: ClientPaymentFilters,
  ): Prisma.PaiementWhereInput {
    return {
      ...(clientId ? { clientId } : {}),
      ...(filters?.status ? { statut: toPrismaStatus(filters.status) } : {}),
      ...(filters?.method ? { methode: toPrismaMethod(filters.method) } : {}),
    };
  }

  private buildProfessionalWhere(
    professionalId?: string,
    filters?: ProfessionalPaymentFilters,
  ): Prisma.PaiementWhereInput {
    return {
      ...(professionalId ? { professionalId } : {}),
      ...(filters?.status ? { statut: toPrismaStatus(filters.status) } : {}),
      ...(filters?.escrowStatus
        ? { escrowStatus: toPrismaEscrowStatus(filters.escrowStatus) }
        : {}),
    };
  }
}
