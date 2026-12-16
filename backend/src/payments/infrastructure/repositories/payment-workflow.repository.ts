import { Inject, Injectable } from '@nestjs/common';
import { StatutReservation } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  DOMAINE_EVENT_BUS,
  type DomaineEventBusPort,
} from '../../../core/events/domaine-event-bus.port';
import {
  type PaymentReservationWorkflowOutcome,
  type PaymentWorkflowPort,
} from '../../application/ports/payment-workflow.port';
import { type Payment } from '../../domain/entities/payment.entity';

/** Reservation states that already include a captured payment. */
const PAID_OR_LATER_STATUSES: StatutReservation[] = [
  StatutReservation.PAYEE_SEQUESTRE,
  StatutReservation.EN_COURS,
  StatutReservation.TERMINEE,
  StatutReservation.LITIGE,
];

@Injectable()
export class PaymentWorkflowRepository implements PaymentWorkflowPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOMAINE_EVENT_BUS)
    private readonly eventBus: DomaineEventBusPort,
  ) {}

  async markReservationAsPaid(
    payment: Payment,
  ): Promise<PaymentReservationWorkflowOutcome> {
    // Single conditional write: the status check and the update cannot be
    // interleaved with another request touching the same reservation.
    const claimed = await this.prisma.reservation.updateMany({
      where: {
        id: payment.bookingId,
        statut: StatutReservation.CONFIRMEE,
      },
      data: { statut: StatutReservation.PAYEE_SEQUESTRE },
    });

    const reservation = await this.prisma.reservation.findUnique({
      where: { id: payment.bookingId },
      include: {
        service: true,
        professionnel: { include: { utilisateur: true } },
      },
    });

    if (!reservation) {
      return { kind: 'reservation_missing' };
    }

    if (claimed.count === 0) {
      return PAID_OR_LATER_STATUSES.includes(reservation.statut)
        ? { kind: 'already_paid' }
        : { kind: 'not_payable', reservationStatus: reservation.statut };
    }

    await this.eventBus.publier({
      nom: 'reservations.updated',
      dateOccurrence: new Date(),
      payload: {
        reservationId: reservation.id,
        clientId: reservation.clientId,
        professionalId: reservation.professionnelId,
      },
    });

    return {
      kind: 'paid',
      result: {
        reservationId: reservation.id,
        clientId: reservation.clientId,
        professionalUserId: reservation.professionnel.utilisateurId,
        serviceName: reservation.service.nom,
      },
    };
  }
}
