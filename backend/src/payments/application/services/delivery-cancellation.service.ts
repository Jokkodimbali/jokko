import { Injectable, Logger } from '@nestjs/common';
import {
  EscrowStatus,
  StatutCommandeMateriel,
  StatutCommandePharmacie,
  StatutPaiement,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { MaterialOrderPaymentService } from './material-order-payment.service';
import { PharmacyOrderPaymentService } from './pharmacy-order-payment.service';

/**
 * What happens to a pharmacy or hardware-store order when the courier booking
 * that carries it is cancelled.
 */
@Injectable()
export class DeliveryCancellationService {
  private readonly logger = new Logger(DeliveryCancellationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pharmacyPayments: PharmacyOrderPaymentService,
    private readonly materialPayments: MaterialOrderPaymentService,
  ) {}

  /**
   * The courier gave up: the client has paid and still expects the parcel, so
   * the money stays with the platform and the order is offered again.
   * Returns false when the reservation does not carry an order.
   */
  async reopenAfterCourierCancellation(
    reservationId: string,
  ): Promise<boolean> {
    const pharmacyOrder = await this.prisma.commandePharmacie.findFirst({
      where: { reservationLivraisonId: reservationId },
      select: { id: true },
    });
    const materialOrder = pharmacyOrder
      ? null
      : await this.prisma.commandeMateriel.findFirst({
          where: { reservationLivraisonId: reservationId },
          select: { id: true },
        });
    if (!pharmacyOrder && !materialOrder) return false;

    await this.prisma.$transaction(async (tx) => {
      // The courier will never be paid for this run.
      await tx.paiement.updateMany({
        where: {
          reservationId,
          statut: StatutPaiement.SUCCES,
          escrowStatus: EscrowStatus.LOCKED,
        },
        data: {
          statut: StatutPaiement.REMBOURSE,
          escrowStatus: EscrowStatus.REFUNDED,
          raisonRemboursement:
            'Course annulée par le livreur : commande remise a disposition.',
        },
      });
      if (pharmacyOrder) {
        await tx.commandePharmacie.update({
          where: { id: pharmacyOrder.id },
          data: {
            statut: StatutCommandePharmacie.EN_ATTENTE_TRANSPORTEUR,
            reservationLivraisonId: null,
          },
        });
      } else {
        await tx.commandeMateriel.update({
          where: { id: materialOrder!.id },
          data: {
            statut: StatutCommandeMateriel.EN_ATTENTE_TRANSPORTEUR,
            reservationLivraisonId: null,
          },
        });
      }
    });

    // A failed notification must not undo the cancellation.
    try {
      if (pharmacyOrder) {
        await this.pharmacyPayments.notifyNearbyCouriers(pharmacyOrder.id);
      } else {
        await this.materialPayments.notifyNearbyCouriers(materialOrder!.id);
      }
    } catch (error) {
      this.logger.warn(`Courier notification failed: ${String(error)}`);
    }
    return true;
  }

  /**
   * The client cancelled the delivery and was refunded its fee: the goods are
   * paid for and are now collected from the shop.
   */
  async switchToPickup(reservationId: string): Promise<void> {
    await this.prisma.commandePharmacie.updateMany({
      where: { reservationLivraisonId: reservationId },
      data: {
        statut: StatutCommandePharmacie.PAYEE_PHARMACIE,
        livraisonDemandee: false,
        montantLivraison: null,
        distanceLivraisonKm: null,
        adresseLivraison: null,
        reservationLivraisonId: null,
      },
    });
    await this.prisma.commandeMateriel.updateMany({
      where: { reservationLivraisonId: reservationId },
      data: {
        statut: StatutCommandeMateriel.PAYEE_QUINCAILLERIE,
        livraisonDemandee: false,
        montantLivraison: null,
        distanceLivraisonKm: null,
        adresseLivraison: null,
        reservationLivraisonId: null,
      },
    });
  }
}
