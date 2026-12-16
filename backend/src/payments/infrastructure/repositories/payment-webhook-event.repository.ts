import { Injectable } from '@nestjs/common';
import { Prisma, StatutWebhookPaiement } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  type PaymentWebhookEventPort,
  type PaymentWebhookEventRecord,
} from '../../application/ports/payment-webhook-event.port';

const STALE_IN_FLIGHT_MS = 5 * 60 * 1000;

const toJsonPayload = (
  payload: Record<string, unknown>,
): Prisma.InputJsonValue => structuredClone(payload) as Prisma.InputJsonValue;

@Injectable()
export class PaymentWebhookEventRepository implements PaymentWebhookEventPort {
  constructor(private readonly prisma: PrismaService) {}

  async recordReceived(params: {
    eventKey: string;
    provider: string;
    providerReference: string;
    providerStatus: string;
    signatureValid: boolean;
    payload: Record<string, unknown>;
  }): Promise<PaymentWebhookEventRecord> {
    const existing = await this.prisma.evenementWebhookPaiement.findUnique({
      where: { cleEvenement: params.eventKey },
    });

    if (existing) {
      const staleInFlight =
        existing.statut === StatutWebhookPaiement.RECU &&
        Date.now() - existing.recuLe.getTime() > STALE_IN_FLIGHT_MS;
      const retriable =
        existing.statut === StatutWebhookPaiement.ECHEC || staleInFlight;

      // A webhook whose processing failed (or whose worker died) must be
      // processable again when the provider retries it; only events that
      // were actually handled are replays. The conditional update makes sure
      // that two concurrent retries cannot both take over the event.
      if (retriable) {
        const claimed = await this.prisma.evenementWebhookPaiement.updateMany({
          where: { id: existing.id, statut: existing.statut },
          data: {
            statut: StatutWebhookPaiement.RECU,
            erreur: null,
            recuLe: new Date(),
          },
        });
        if (claimed.count === 1) {
          return {
            id: existing.id,
            eventKey: existing.cleEvenement,
            providerReference: existing.referenceFournisseur,
            providerStatus: existing.statutProvider,
            isReplay: false,
          };
        }
      }

      return {
        id: existing.id,
        eventKey: existing.cleEvenement,
        providerReference: existing.referenceFournisseur,
        providerStatus: existing.statutProvider,
        isReplay: true,
      };
    }

    let created;
    try {
      created = await this.prisma.evenementWebhookPaiement.create({
        data: {
          cleEvenement: params.eventKey,
          fournisseur: params.provider,
          referenceFournisseur: params.providerReference,
          statutProvider: params.providerStatus,
          signatureValide: params.signatureValid,
          payload: toJsonPayload(params.payload),
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Two identical deliveries raced: the other one handles the event.
        return {
          id: params.eventKey,
          eventKey: params.eventKey,
          providerReference: params.providerReference,
          providerStatus: params.providerStatus,
          isReplay: true,
        };
      }
      throw error;
    }

    return {
      id: created.id,
      eventKey: created.cleEvenement,
      providerReference: created.referenceFournisseur,
      providerStatus: created.statutProvider,
      isReplay: false,
    };
  }

  async markProcessed(eventKey: string): Promise<void> {
    await this.prisma.evenementWebhookPaiement.update({
      where: { cleEvenement: eventKey },
      data: {
        statut: StatutWebhookPaiement.TRAITE,
        traiteLe: new Date(),
      },
    });
  }

  async markFailed(eventKey: string, error: string): Promise<void> {
    await this.prisma.evenementWebhookPaiement.update({
      where: { cleEvenement: eventKey },
      data: {
        statut: StatutWebhookPaiement.ECHEC,
        erreur: error,
        traiteLe: new Date(),
      },
    });
  }
}
