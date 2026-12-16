import { Injectable } from '@nestjs/common';
import { Prisma, StatutIdempotence } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  type PaymentIdempotencyBeginResult,
  type PaymentIdempotencyPort,
  type PaymentInitiationCache,
} from '../../application/ports/payment-idempotency.port';

const isPaymentInitiationCache = (
  value: Prisma.JsonValue | null,
): value is PaymentInitiationCache => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.paymentId === 'string' &&
    typeof record.paymentUrl === 'string' &&
    typeof record.gatewayReference === 'string'
  );
};

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

@Injectable()
export class PaymentIdempotencyRepository implements PaymentIdempotencyPort {
  constructor(private readonly prisma: PrismaService) {}

  async begin(params: {
    key: string;
    scope: string;
    requestHash: string;
    expiresAt: Date;
    staleAfterMs: number;
  }): Promise<PaymentIdempotencyBeginResult> {
    try {
      await this.prisma.cleIdempotence.create({
        data: {
          cle: params.key,
          portee: params.scope,
          hashRequete: params.requestHash,
          expireLe: params.expiresAt,
        },
      });
      return { outcome: 'acquired' };
    } catch (error) {
      // The unique constraint on the key is what makes two simultaneous
      // requests safe: only one create wins, the other falls through here.
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }

    const existing = await this.prisma.cleIdempotence.findUnique({
      where: { cle: params.key },
    });
    if (!existing) {
      // Deleted between the failed insert and the read: let the caller retry.
      return { outcome: 'in_progress' };
    }

    if (existing.hashRequete !== params.requestHash) {
      return { outcome: 'conflict' };
    }

    const now = new Date();
    if (
      existing.statut === StatutIdempotence.TERMINE &&
      existing.expireLe > now &&
      isPaymentInitiationCache(existing.reponse)
    ) {
      return { outcome: 'replay', response: existing.reponse };
    }

    const isStaleInFlight =
      existing.statut === StatutIdempotence.EN_COURS &&
      now.getTime() - existing.misAJourLe.getTime() > params.staleAfterMs;
    const isTakeable =
      existing.statut === StatutIdempotence.ECHEC ||
      existing.expireLe <= now ||
      existing.statut === StatutIdempotence.TERMINE ||
      isStaleInFlight;

    if (!isTakeable) {
      return { outcome: 'in_progress' };
    }

    // Compare-and-swap on the state we just read: exactly one caller wins.
    const taken = await this.prisma.cleIdempotence.updateMany({
      where: {
        cle: params.key,
        statut: existing.statut,
        misAJourLe: existing.misAJourLe,
      },
      data: {
        statut: StatutIdempotence.EN_COURS,
        hashRequete: params.requestHash,
        portee: params.scope,
        reponse: Prisma.DbNull,
        expireLe: params.expiresAt,
      },
    });

    return taken.count === 1
      ? { outcome: 'acquired' }
      : { outcome: 'in_progress' };
  }

  async complete(key: string, response: PaymentInitiationCache): Promise<void> {
    await this.prisma.cleIdempotence.update({
      where: { cle: key },
      data: {
        statut: StatutIdempotence.TERMINE,
        reponse: response,
      },
    });
  }

  async fail(key: string): Promise<void> {
    await this.prisma.cleIdempotence.update({
      where: { cle: key },
      data: { statut: StatutIdempotence.ECHEC },
    });
  }
}
