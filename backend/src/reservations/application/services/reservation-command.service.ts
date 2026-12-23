import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EscrowStatus,
  StatutDevisMateriel,
  StatutPaiement,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import {
  DOMAINE_EVENT_BUS,
  type DomaineEventBusPort,
} from '../../../core/events/domaine-event-bus.port';
import { appHttpException } from '../../../core/http/app-http.exception';
import { DomainError } from '../../../shared/domain/errors/domain-error';
import { trimString } from '../../../shared/utils/string.utils';
import {
  PROFESSIONALS_REPOSITORY_PORT,
  type ProfessionalProfileView,
  type ProfessionalsRepositoryPort,
} from '../../../professionals/application/ports/professionals-repository.port';
import { NegotiationsFacade } from '../../../negotiations/application/services/negotiations-facade.service';
import type {
  CancelReservationCommand,
  CompleteReservationCommand,
  CreateReservationCommand,
  CreateReservationFromNegotiationCommand,
  ProposeReservationPriceAdjustmentCommand,
  RescheduleReservationCommand,
  SubmitReservationReviewCommand,
} from '../commands/reservations.commands';
import {
  ReservationEntity,
  type Reservation,
} from '../../domain/entities/reservation.entity';
import {
  RESERVATIONS_REPOSITORY_PORT,
  type ReservationsRepositoryPort,
} from '../ports/reservations-repository.port';
import { ReservationClientNotificationService } from '../../../notifications/application/services/reservation-client-notification.service';
import { ReservationAppService } from './reservation-app-service.base';
import { DisputesFacade } from '../../../disputes/application/services/disputes-facade.service';
import { LiveTrackingFacade } from '../../../live-tracking/application/services/live-tracking-facade.service';
import {
  ProviderArrivedEvent,
  ServiceCompletedEvent,
  ServiceStartedEvent,
} from '../../domain/events/reservation-mission.events';
import { PrismaService } from '../../../prisma/prisma.service';
import { TeleconsultationDocumentService } from '../../../shared/media/teleconsultation-document.service';
import { ReservationQueryService } from './reservation-query.service';
import { DeliveryPricingService } from '../../../maps/application/delivery-pricing.service';
import { extractAppointmentNoteValue } from '../../../live-tracking/application/services/tracking-parcel-destination.helper';
import {
  isParcelCodeValid,
  parcelCode,
  type ParcelCheckpoint,
} from './parcel-code';

const MIN_CONSULTATION_CALL_MS = 30_000;

/** Read back by the web app: keep the wording. */
const PARCEL_RETURNED_NOTE = "Colis retourne a l'expediteur.";

@Injectable()
export class ReservationCommandService extends ReservationAppService {
  private static readonly TELECONSULTATION_COMPLETED_MARKER =
    '---JOKKO_TELECONSULTATION_COMPLETED---';
  constructor(
    @Inject(RESERVATIONS_REPOSITORY_PORT)
    reservationsRepository: ReservationsRepositoryPort,
    @Inject(PROFESSIONALS_REPOSITORY_PORT)
    professionalsRepository: ProfessionalsRepositoryPort,
    @Inject(DOMAINE_EVENT_BUS)
    private readonly eventBus: DomaineEventBusPort,
    private readonly negotiationsFacade: NegotiationsFacade,
    private readonly reservationClientNotificationService: ReservationClientNotificationService,
    private readonly disputesFacade: DisputesFacade,
    private readonly liveTrackingFacade: LiveTrackingFacade,
    private readonly prisma: PrismaService,
    private readonly teleconsultationDocuments: TeleconsultationDocumentService,
    private readonly realtimeEvents: EventEmitter2,
    private readonly reservationQueryService: ReservationQueryService,
    private readonly config: ConfigService,
    private readonly deliveryPricing: DeliveryPricingService,
  ) {
    super(reservationsRepository, professionalsRepository);
  }

  async createReservation(
    requestUser: AuthUser,
    command: CreateReservationCommand,
  ) {
    this.assertClientCoordinates(
      command.clientLatitude,
      command.clientLongitude,
    );
    this.assertClientRole(requestUser.role);

    if (requestUser.role === 'PRESTATAIRE' || requestUser.role === 'MEDECIN') {
      const ownProfessionalProfile = await this.getProfessionalProfileOrThrow(
        requestUser.sub,
      );
      if (ownProfessionalProfile.id === command.professionnelId) {
        throw appHttpException('RESERVATIONS_SELF_BOOKING_FORBIDDEN');
      }
    }

    const professional = await this.getVerifiedProfessionalOrThrow(
      command.professionnelId,
    );
    const service = await this.getServiceOrThrow(command.serviceId);
    // New profiles start with unpriced services: nobody can pay a 0 F booking.
    if (!(Number(service.prix) > 0)) {
      throw appHttpException('RESERVATIONS_SERVICE_PRICE_MISSING');
    }
    this.assertReceivingAddressKnown(
      professional,
      service,
      command.typeConsultation,
    );

    if (!service.estDisponible) {
      throw appHttpException('RESERVATIONS_SERVICE_NOT_AVAILABLE');
    }

    if (service.profilProfessionnelId !== command.professionnelId) {
      throw appHttpException('RESERVATIONS_SERVICE_PROFESSIONAL_MISMATCH');
    }

    if (
      command.typeConsultation === 'TELECONSULTATION' &&
      !service.teleconsultationActive
    ) {
      throw new BadRequestException(
        "Ce motif n'est pas disponible en téléconsultation.",
      );
    }
    if (
      command.typeConsultation !== 'TELECONSULTATION' &&
      service.teleconsultationActive
    ) {
      throw new BadRequestException(
        'Ce motif est réservé à la téléconsultation.',
      );
    }

    const scheduledAt = this.parseDateOrThrow(command.dateHeure);
    // A direct booking is not validated by the professional: it must fit the
    // hours the professional published (negotiated ones are accepted by them).
    if (scheduledAt.getTime() > Date.now()) {
      const availability = await this.reservationQueryService.checkAvailability(
        {
          professionalId: professional.id,
          dateHeure: scheduledAt.toISOString(),
          dureeMinutes: command.dureeMinutes,
        },
      );
      if (!availability.withinAvailability) {
        throw appHttpException('RESERVATIONS_OUTSIDE_AVAILABILITY');
      }
    }

    try {
      const reservation = ReservationEntity.create({
        id: randomUUID(),
        clientId: requestUser.sub,
        professionnelId: command.professionnelId,
        serviceId: command.serviceId,
        dateHeure: scheduledAt,
        adresseClient: command.adresseClient,
        clientLatitude: command.clientLatitude ?? null,
        clientLongitude: command.clientLongitude ?? null,
        dureeMinutes: command.dureeMinutes,
        notes: trimString(command.notes) ?? null,
        typeConsultation: command.typeConsultation ?? 'CONSULTATION',
        prixConvenu: await this.bookingPrice(service, command.notes),
      });

      const createdReservation = await this.reservationsRepository.save(
        reservation.toView(),
      );
      await this.publishReservationChanged(
        createdReservation,
        'reservations.created',
      );
      await this.notifyNewReservation(createdReservation, service.nom);

      return createdReservation;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  /** What a parcel booking will cost, computed the way it will be billed. */
  async quoteParcelDelivery(input: {
    serviceId: string;
    pickupAddress: string;
    dropoffAddress: string;
  }) {
    const service = await this.getServiceOrThrow(input.serviceId);
    if (service.modeDeplacement !== 'TRANSPORT_COLIS') {
      throw appHttpException('VALIDATION_REQUEST_INVALID');
    }
    if (!(Number(service.prix) > 0)) {
      throw appHttpException('RESERVATIONS_SERVICE_PRICE_MISSING');
    }
    return this.quoteParcel(
      Number(service.prix),
      input.pickupAddress,
      input.dropoffAddress,
    );
  }

  /** A parcel service is priced per kilometre; every other one has a flat price. */
  private async bookingPrice(
    service: { prix: number | string; modeDeplacement?: string | null },
    notes: string | null | undefined,
  ): Promise<number> {
    if (service.modeDeplacement !== 'TRANSPORT_COLIS') {
      return Number(service.prix);
    }
    const pickup = extractAppointmentNoteValue(notes ?? null, 'Depart colis');
    const dropoff = extractAppointmentNoteValue(
      notes ?? null,
      'Arrivee destinataire',
    );
    if (!pickup || !dropoff) {
      throw appHttpException('RESERVATIONS_PARCEL_ADDRESSES_REQUIRED');
    }
    const quote = await this.quoteParcel(Number(service.prix), pickup, dropoff);
    return quote.amount;
  }

  private quoteParcel(
    pricePerKm: number,
    pickupAddress: string,
    dropoffAddress: string,
  ) {
    return this.deliveryPricing.quote({
      pickupAddress,
      dropoffAddress,
      pricePerKm,
      minimumAmount: 500,
    });
  }

  private async notifyNewReservation(
    reservation: Reservation,
    serviceName: string,
  ): Promise<void> {
    const professional = await this.getVerifiedProfessionalOrThrow(
      reservation.professionnelId,
    );
    const detailed = await this.reservationsRepository.findDetailedById(
      reservation.id,
    );
    await this.reservationClientNotificationService.notifyReservationConfirmed({
      reservationId: reservation.id,
      clientId: reservation.clientId,
      serviceName,
      professionalName:
        professional.nomEntreprise || professional.utilisateur.nom,
      dateHeure: reservation.dateHeure,
      adresseClient: reservation.adresseClient,
    });
    await this.reservationClientNotificationService.notifyReservationCreatedForProfessional(
      {
        reservationId: reservation.id,
        professionalUserId: professional.utilisateur.id,
        clientName: detailed?.client.nom ?? 'Le client',
        serviceName,
        dateHeure: reservation.dateHeure,
        typeConsultation: reservation.typeConsultation,
      },
    );
  }

  private assertClientCoordinates(
    latitude?: number | null,
    longitude?: number | null,
  ): void {
    const hasLatitude = typeof latitude === 'number';
    const hasLongitude = typeof longitude === 'number';
    if (hasLatitude !== hasLongitude) {
      throw appHttpException('SEARCH_COORDINATES_PAIR_REQUIRED');
    }
    if (
      !hasLatitude ||
      latitude === null ||
      latitude === undefined ||
      longitude === null ||
      longitude === undefined
    )
      return;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < 12.0 ||
      latitude > 17.2 ||
      longitude < -18.7 ||
      longitude > -11.0
    ) {
      throw appHttpException('MAPS_COORDINATES_INVALID');
    }
  }

  createReservationFromNegotiation(
    requestUser: AuthUser,
    command: CreateReservationFromNegotiationCommand,
  ) {
    this.assertClientCoordinates(
      command.clientLatitude,
      command.clientLongitude,
    );
    this.assertClientRole(requestUser.role);
    return this.createReservationFromAcceptedNegotiation(requestUser, command);
  }

  confirmReservation(requestUser: AuthUser, reservationId: string) {
    void requestUser;
    void reservationId;
    throw appHttpException('RESERVATIONS_CONFIRMATION_NOT_REQUIRED');
  }

  async cancelReservation(
    requestUser: AuthUser,
    reservationId: string,
    command: CancelReservationCommand,
  ) {
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.cancel(trimString(command.reason) ?? null);
      const refundResults = await this.realtimeEvents.emitAsync(
        'reservations.cancellation.refund.requested',
        {
          reservationId: reservation.id,
          reason: trimString(command.reason) ?? 'Annulation de la réservation',
          paymentRequired:
            reservation.statut === 'PAYEE_SEQUESTRE' ||
            reservation.statut === 'EN_COURS',
          cancelledByClient: requestUser.sub === reservation.clientId,
        },
      );
      if (refundResults.length !== 1) {
        throw new Error('PAYMENTS_CANCELLATION_REFUND_HANDLER_UNAVAILABLE');
      }
      const updated = await this.reservationsRepository.update(entity.toView());
      await this.liveTrackingFacade.finalizeReservationTracking({
        reservationId: updated.id,
        professionalId: updated.professionnelId,
        trackingStatus: 'ANNULEE',
        nextPresenceStatus: 'EN_LIGNE',
      });
      // Notify client
      const professional = await this.getVerifiedProfessionalOrThrow(
        reservation.professionnelId,
      );
      const service = await this.getServiceOrThrow(reservation.serviceId);
      await this.reservationClientNotificationService.notifyReservationCancelled(
        {
          reservationId: updated.id,
          clientId: updated.clientId,
          serviceName: service.nom,
          professionalName: professional.utilisateur.nom,
          dateHeure: updated.dateHeure,
          adresseClient: updated.adresseClient,
          cancelledByProfessional:
            (requestUser.role === 'PRESTATAIRE' ||
              requestUser.role === 'MEDECIN') &&
            requestUser.sub !== updated.clientId,
        },
      );
      if (
        reservation.statut === 'PAYEE_SEQUESTRE' ||
        reservation.statut === 'EN_COURS'
      ) {
        const refund = await this.prisma.remboursementPaiement.findUnique({
          where: { reservationId: updated.id },
          select: {
            statut: true,
            estSimule: true,
            montant: true,
            referenceFournisseur: true,
            paiement: { select: { methode: true } },
          },
        });
        if (refund?.statut === 'TERMINE' && !refund.estSimule) {
          await this.reservationClientNotificationService.notifyReservationRefunded(
            {
              reservationId: updated.id,
              clientId: updated.clientId,
              amount: Number(refund.montant),
              method: refund.paiement.methode,
              reference: refund.referenceFournisseur,
            },
          );
        }
      }
      if (requestUser.sub === updated.clientId) {
        const detailedReservation =
          await this.reservationsRepository.findDetailedById(updated.id);
        await this.reservationClientNotificationService.notifyReservationCancelledForProfessional(
          {
            reservationId: updated.id,
            professionalUserId: professional.utilisateur.id,
            clientName: detailedReservation?.client.nom ?? 'Le client',
            serviceName: service.nom,
            dateHeure: updated.dateHeure,
            reason: updated.raisonAnnulation,
          },
        );
      }
      if (requestUser.sub !== updated.clientId) {
        await this.reservationClientNotificationService.notifyTripStatus({
          reservationId: updated.id,
          recipientUserId: professional.utilisateur.id,
          serviceName: service.nom,
          travellerRole: 'PROFESSIONNEL',
          tripStatus: 'ANNULEE',
        });
      }

      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async rescheduleReservation(
    requestUser: AuthUser,
    reservationId: string,
    command: RescheduleReservationCommand,
  ) {
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    const newDateTime = this.parseDateOrThrow(command.newDateTime);

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      const isProfessionalOwner =
        (requestUser.role === 'PRESTATAIRE' ||
          requestUser.role === 'MEDECIN') &&
        (await this.getProfessionalProfileOrThrow(requestUser.sub)).id ===
          reservation.professionnelId;
      entity.reschedule(newDateTime, isProfessionalOwner);
      const availability = await this.reservationQueryService.checkAvailability(
        {
          professionalId: reservation.professionnelId,
          dateHeure: newDateTime.toISOString(),
          dureeMinutes: reservation.dureeMinutes,
          excludeReservationId: reservation.id,
        },
      );
      if (!availability.available) {
        throw appHttpException(
          availability.withinAvailability
            ? 'RESERVATIONS_TIME_SLOT_UNAVAILABLE'
            : 'RESERVATIONS_OUTSIDE_AVAILABILITY',
        );
      }
      const updated = await this.reservationsRepository.update(entity.toView());
      const professional = await this.getVerifiedProfessionalOrThrow(
        updated.professionnelId,
      );
      const service = await this.getServiceOrThrow(updated.serviceId);
      await this.reservationClientNotificationService.notifyReservationRescheduled(
        {
          reservationId: updated.id,
          clientId: updated.clientId,
          serviceName: service.nom,
          professionalName: professional.utilisateur.nom,
          dateHeure: updated.dateHeure,
          adresseClient: updated.adresseClient,
        },
      );
      await this.publishReservationChanged(updated, 'reservations.updated');
      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async proposePriceAdjustment(
    requestUser: AuthUser,
    reservationId: string,
    command: ProposeReservationPriceAdjustmentCommand,
  ) {
    this.assertProfessionalRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    const professional = await this.assertProfessionalOwnsReservation(
      requestUser,
      reservation,
    );

    if (
      await this.reservationsRepository.hasPaymentForReservation(reservationId)
    ) {
      throw appHttpException(
        'RESERVATIONS_PRICE_ADJUSTMENT_FORBIDDEN_AFTER_PAYMENT',
      );
    }

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.proposePriceAdjustment({
        proposedPrice: command.proposedPrice,
        reason: trimString(command.reason) ?? null,
      });
      const updated = await this.reservationsRepository.update(entity.toView());
      const service = await this.getServiceOrThrow(updated.serviceId);
      await this.reservationClientNotificationService.notifyPriceAdjustmentProposed(
        {
          reservationId: updated.id,
          clientId: updated.clientId,
          serviceName: service.nom,
          professionalName: professional.utilisateur.nom,
          dateHeure: updated.dateHeure,
          adresseClient: updated.adresseClient,
          currentPrice: reservation.prixConvenu,
          proposedPrice: updated.prixAjustementPropose ?? command.proposedPrice,
          reason: updated.raisonAjustementPrix,
        },
      );

      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async acceptPriceAdjustment(requestUser: AuthUser, reservationId: string) {
    this.assertClientRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    if (reservation.clientId !== requestUser.sub) {
      throw appHttpException('RESERVATIONS_UNAUTHORIZED');
    }

    if (
      await this.reservationsRepository.hasPaymentForReservation(reservationId)
    ) {
      throw appHttpException(
        'RESERVATIONS_PRICE_ADJUSTMENT_FORBIDDEN_AFTER_PAYMENT',
      );
    }

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.acceptPriceAdjustment();
      const updated = await this.reservationsRepository.update(entity.toView());
      const professional = await this.getVerifiedProfessionalOrThrow(
        updated.professionnelId,
      );
      const service = await this.getServiceOrThrow(updated.serviceId);
      await this.reservationClientNotificationService.notifyPriceAdjustmentAccepted(
        {
          reservationId: updated.id,
          professionalUserId: professional.utilisateur.id,
          serviceName: service.nom,
          proposedPrice: updated.prixConvenu ?? 0,
          reason: reservation.raisonAjustementPrix,
        },
      );

      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async rejectPriceAdjustment(requestUser: AuthUser, reservationId: string) {
    this.assertClientRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    if (reservation.clientId !== requestUser.sub) {
      throw appHttpException('RESERVATIONS_UNAUTHORIZED');
    }

    if (
      await this.reservationsRepository.hasPaymentForReservation(reservationId)
    ) {
      throw appHttpException(
        'RESERVATIONS_PRICE_ADJUSTMENT_FORBIDDEN_AFTER_PAYMENT',
      );
    }

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      const proposedPrice = reservation.prixAjustementPropose ?? 0;
      entity.rejectPriceAdjustment();
      const updated = await this.reservationsRepository.update(entity.toView());
      const professional = await this.getVerifiedProfessionalOrThrow(
        updated.professionnelId,
      );
      const service = await this.getServiceOrThrow(updated.serviceId);
      await this.reservationClientNotificationService.notifyPriceAdjustmentRejected(
        {
          reservationId: updated.id,
          professionalUserId: professional.utilisateur.id,
          serviceName: service.nom,
          proposedPrice,
          reason: reservation.raisonAjustementPrix,
        },
      );

      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async completeReservation(
    requestUser: AuthUser,
    reservationId: string,
    command: CompleteReservationCommand = {},
  ) {
    this.assertProfessionalRole(requestUser.role);
    if (command.prescription) {
      this.assertDoctorRole(requestUser.role);
    }
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    await this.assertProfessionalOwnsReservation(requestUser, reservation);
    this.assertTeleconsultationCompletedBeforePrescription(reservation);
    // Completing releases the money: a courier proves the hand-over first.
    const returned = await this.isParcelReturn(reservation, command.parcelCode);
    if (!returned) {
      await this.assertParcelCode(reservation, 'DEPOT', command.parcelCode);
    }

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.markAsCompleted();
      const updated = await this.reservationsRepository.update({
        ...entity.toView(),
        notes: this.mergeMedicalPrescriptionIntoNotes(
          returned
            ? `${PARCEL_RETURNED_NOTE} ${entity.notes ?? ''}`
            : entity.notes,
          command.prescription,
        ),
        ...this.medicalPrescriptionColumns(command.prescription),
      });
      await this.liveTrackingFacade.finalizeReservationTracking({
        reservationId: updated.id,
        professionalId: updated.professionnelId,
        trackingStatus: 'TERMINEE',
        nextPresenceStatus: 'EN_LIGNE',
      });
      const professional = await this.getVerifiedProfessionalOrThrow(
        updated.professionnelId,
      );
      const service = await this.getServiceOrThrow(updated.serviceId);
      const professionalName =
        professional.nomEntreprise ||
        professional.utilisateur.nom ||
        'Le prestataire';
      const delivery = this.deliveryNotificationDetails(
        updated.notes,
        service.nom,
      );
      if (returned) {
        await this.reservationClientNotificationService.notifyParcelReturned({
          reservationId: updated.id,
          clientId: updated.clientId,
          professionalUserId: professional.utilisateur.id,
        });
      } else if (delivery) {
        for (const recipient of [
          { userId: updated.clientId, isTraveller: false },
          { userId: professional.utilisateur.id, isTraveller: true },
        ]) {
          await this.reservationClientNotificationService.notifyTripStatus({
            reservationId: updated.id,
            recipientUserId: recipient.userId,
            serviceName: delivery.serviceName,
            travellerRole: 'PROFESSIONNEL',
            travellerName: professionalName,
            recipientIsTraveller: recipient.isTraveller,
            deliveryStage: 'DROPOFF',
            deliveryItemLabel: delivery.deliveryItemLabel,
            tripStatus: 'TERMINEE',
          });
        }
      } else {
        await this.reservationClientNotificationService.notifyReservationCompleted(
          {
            reservationId: updated.id,
            clientId: updated.clientId,
            serviceName: service.nom,
            professionalName,
            dateHeure: updated.dateHeure,
            adresseClient: updated.adresseClient,
          },
        );
        await this.reservationClientNotificationService.notifyTripStatus({
          reservationId: updated.id,
          recipientUserId: professional.utilisateur.id,
          serviceName: service.nom,
          travellerRole: 'PROFESSIONNEL',
          tripStatus: 'TERMINEE',
        });
      }
      await this.eventBus.publier(
        new ServiceCompletedEvent({
          reservationId: updated.id,
          clientUserId: updated.clientId,
          professionalId: updated.professionnelId,
        }),
      );

      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async saveMedicalPrescription(
    requestUser: AuthUser,
    reservationId: string,
    command: CompleteReservationCommand = {},
  ) {
    this.assertDoctorRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    await this.assertProfessionalOwnsReservation(requestUser, reservation);
    this.assertTeleconsultationCompletedBeforePrescription(reservation);
    // An unpaid, cancelled or missed appointment gives no right to a
    // prescription: nobody was examined.
    if (
      !['PAYEE_SEQUESTRE', 'EN_COURS', 'TERMINEE'].includes(reservation.statut)
    ) {
      throw appHttpException('RESERVATIONS_PRESCRIPTION_NOT_ALLOWED');
    }

    const notes = this.mergeMedicalPrescriptionIntoNotes(
      reservation.notes,
      command.prescription,
    );
    return this.reservationsRepository.update({
      ...reservation,
      notes,
      ...this.medicalPrescriptionColumns(command.prescription),
    });
  }

  async confirmTeleconsultationCompleted(
    requestUser: AuthUser,
    reservationId: string,
  ) {
    if (requestUser.role !== 'MEDECIN') {
      throw new BadRequestException(
        'Seul le médecin peut confirmer la fin de la téléconsultation.',
      );
    }
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    await this.assertProfessionalOwnsReservation(requestUser, reservation);

    if (reservation.typeConsultation !== 'TELECONSULTATION') {
      throw new BadRequestException(
        "Cette réservation n'est pas une téléconsultation.",
      );
    }
    if (reservation.statut !== 'EN_COURS') {
      throw new BadRequestException(
        'La téléconsultation doit être en cours pour pouvoir la terminer.',
      );
    }

    const videoCalls = await this.prisma.appel.findMany({
      where: {
        // One conversation per patient and doctor, attached to their first
        // booking: match the people, the dates below pick this consultation.
        conversation: {
          clientId: reservation.clientId,
          prestataireId: requestUser.sub,
        },
        type: 'VIDEO',
        statut: 'TERMINE',
        accepteLe: { not: null },
        // From the start of the consultation: later saves must not erase the call.
        sonneLe: {
          gte: reservation.prestationDemarreeLe ?? reservation.misAJourLe,
        },
      },
      orderBy: { termineLe: 'desc' },
      take: 20,
      select: { accepteLe: true, termineLe: true },
    });
    // A call answered and dropped at once (no network, no video service) is not
    // a consultation, and completing releases the money.
    const consulted = videoCalls.some(
      (call) =>
        call.accepteLe !== null &&
        call.termineLe !== null &&
        call.termineLe.getTime() - call.accepteLe.getTime() >=
          MIN_CONSULTATION_CALL_MS,
    );
    if (!consulted) {
      throw new BadRequestException(
        "L'appel vidéo avec le patient doit avoir eu lieu (au moins 30 secondes) avant de confirmer la fin de la téléconsultation.",
      );
    }

    await this.teleconsultationDocuments.deleteAllForReservation(
      reservation.id,
    );

    const marker = ReservationCommandService.TELECONSULTATION_COMPLETED_MARKER;
    const notes = reservation.notes?.includes(marker)
      ? reservation.notes
      : [reservation.notes?.trim(), marker].filter(Boolean).join('\n\n');
    const updated = await this.reservationsRepository.update({
      ...reservation,
      notes,
    });
    await this.publishReservationChanged(updated, 'reservations.updated');
    return updated;
  }

  private medicalPrescriptionColumns(
    prescription: CompleteReservationCommand['prescription'],
  ): Partial<
    Pick<
      Reservation,
      | 'actesPrescriptionMedicale'
      | 'vaccinsPrescriptionMedicale'
      | 'traitementsPrescriptionMedicale'
    >
  > {
    if (!prescription) return {};

    return {
      actesPrescriptionMedicale: this.cleanMedicalPrescriptionItems(
        prescription.acts,
      ),
      vaccinsPrescriptionMedicale: this.cleanMedicalPrescriptionItems(
        prescription.vaccines,
      ),
      traitementsPrescriptionMedicale: this.cleanMedicalPrescriptionItems(
        prescription.treatments,
      ),
    };
  }

  private assertTeleconsultationCompletedBeforePrescription(
    reservation: Reservation,
  ): void {
    if (reservation.typeConsultation !== 'TELECONSULTATION') return;

    if (
      !reservation.notes?.includes(
        ReservationCommandService.TELECONSULTATION_COMPLETED_MARKER,
      )
    ) {
      throw new BadRequestException(
        'La téléconsultation doit être acceptée et terminée avant la prescription.',
      );
    }
  }

  private mergeMedicalPrescriptionIntoNotes(
    notes: string | null,
    prescription: CompleteReservationCommand['prescription'],
  ): string | null {
    if (!prescription) return notes;

    const payload = {
      acts: this.cleanMedicalPrescriptionItems(prescription.acts),
      vaccines: this.cleanMedicalPrescriptionItems(prescription.vaccines),
      treatments: this.cleanMedicalPrescriptionItems(prescription.treatments),
    };
    const hasContent =
      payload.acts.length > 0 ||
      payload.vaccines.length > 0 ||
      payload.treatments.length > 0;
    if (!hasContent) return notes;

    const baseNotes = (notes ?? '')
      .replace(
        /\n?---JOKKO_MEDICAL_PRESCRIPTION---[\s\S]*?---END_JOKKO_MEDICAL_PRESCRIPTION---/g,
        '',
      )
      .trim();
    const block = [
      '---JOKKO_MEDICAL_PRESCRIPTION---',
      JSON.stringify(payload),
      '---END_JOKKO_MEDICAL_PRESCRIPTION---',
    ].join('\n');

    return baseNotes ? `${baseNotes}\n\n${block}` : block;
  }

  private cleanMedicalPrescriptionItems(items: unknown): string[] {
    if (!Array.isArray(items)) return [];

    return Array.from(
      new Set(
        items
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item) => item.length >= 2)
          .map((item) => item.slice(0, 500)),
      ),
    ).slice(0, 50);
  }

  async submitReview(
    requestUser: AuthUser,
    reservationId: string,
    command: SubmitReservationReviewCommand,
  ) {
    this.assertClientRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );

    if (reservation.clientId !== requestUser.sub) {
      throw appHttpException('RESERVATIONS_UNAUTHORIZED');
    }

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.submitClientReview({
        rating: command.rating,
        review: trimString(command.review) ?? null,
      });
      return await this.reservationsRepository.submitClientReview(
        entity.toView(),
      );
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async markNoShow(requestUser: AuthUser, reservationId: string) {
    this.assertProfessionalRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    await this.assertProfessionalOwnsReservation(requestUser, reservation);

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.markAsNoShow();
      const updated = await this.reservationsRepository.update(entity.toView());
      await this.liveTrackingFacade.finalizeReservationTracking({
        reservationId: updated.id,
        professionalId: updated.professionnelId,
        trackingStatus: 'ANNULEE',
        nextPresenceStatus: 'EN_LIGNE',
      });
      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  /**
   * A client must never be able to declare their own reservation paid. With a
   * real gateway only a captured payment (recorded by the provider's webhook
   * or verified with the provider) unlocks this transition; the simulated
   * gateway keeps the manual shortcut so the product can be exercised
   * end-to-end without any payment provider.
   */
  private async assertPaymentAllowsMarkAsPaid(
    reservationId: string,
  ): Promise<void> {
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';
    const mode =
      this.config.get<string>('PAYMENT_GATEWAY_MODE') ??
      (isProduction ? 'external' : 'mock');
    // The shortcut without a payment only exists on a developer machine: even a
    // production running simulated payments requires a captured one.
    if (mode === 'mock' && !isProduction) {
      return;
    }

    const payment = await this.prisma.paiement.findUnique({
      where: { reservationId },
      select: { statut: true },
    });
    if (payment?.statut !== StatutPaiement.SUCCES) {
      throw new ConflictException('RESERVATIONS_PAYMENT_NOT_CAPTURED');
    }
  }

  async markAsPaid(requestUser: AuthUser, reservationId: string) {
    this.assertClientRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    if (reservation.clientId !== requestUser.sub) {
      throw appHttpException('RESERVATIONS_UNAUTHORIZED');
    }
    await this.assertPaymentAllowsMarkAsPaid(reservationId);

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.markAsPaid();
      const updated = await this.reservationsRepository.update(entity.toView());
      await this.prisma.paiement.updateMany({
        where: {
          reservationId,
          statut: StatutPaiement.EN_ATTENTE,
          escrowStatus: EscrowStatus.LOCKED,
        },
        data: {
          statut: StatutPaiement.SUCCES,
          processedAt: new Date(),
          misAJourLe: new Date(),
        },
      });
      await this.publishReservationChanged(updated, 'reservations.updated');
      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  async startReservation(
    requestUser: AuthUser,
    reservationId: string,
    parcelCodeInput?: string,
  ) {
    this.assertProfessionalRole(requestUser.role);
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );
    await this.assertProfessionalOwnsReservation(requestUser, reservation);
    const isTeleconsultation =
      reservation.typeConsultation === 'TELECONSULTATION';
    if (!isTeleconsultation) {
      await this.assertTravelerArrivedBeforeStart(requestUser, reservationId);
    }
    await this.assertParcelCode(reservation, 'RETRAIT', parcelCodeInput);

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.startReservation();
      const updated = await this.reservationsRepository.update(entity.toView());
      const isParcelTransport = await this.isParcelReservation(reservation);
      if (!isTeleconsultation && !isParcelTransport) {
        await this.liveTrackingFacade.finalizeReservationTracking({
          reservationId: updated.id,
          professionalId: updated.professionnelId,
          trackingStatus: 'TERMINEE',
          nextPresenceStatus: 'EN_PRESTATION',
        });
      }
      if (!isTeleconsultation && isParcelTransport) {
        // Le retrait ouvre un second trajet : reprendre immediatement la
        // session au point de retrait rend la carte coherente avant le
        // prochain echantillon GPS du livreur.
        await this.liveTrackingFacade.resumeParcelTrackingAfterPickup({
          reservationId: updated.id,
          professionalId: updated.professionnelId,
        });
      }
      if (!isTeleconsultation) {
        await this.eventBus.publier(
          new ProviderArrivedEvent({
            reservationId: updated.id,
            clientUserId: updated.clientId,
            professionalId: updated.professionnelId,
          }),
        );
      }
      await this.eventBus.publier(
        new ServiceStartedEvent({
          reservationId: updated.id,
          clientUserId: updated.clientId,
          professionalId: updated.professionnelId,
        }),
      );
      const professional = await this.getVerifiedProfessionalOrThrow(
        updated.professionnelId,
      );
      const service = await this.getServiceOrThrow(updated.serviceId);
      if (!isParcelTransport) {
        await this.reservationClientNotificationService.notifyReservationStarted(
          {
            reservationId: updated.id,
            clientId: updated.clientId,
            professionalUserId: professional.utilisateur.id,
            professionalName: professional.utilisateur.nom,
            serviceName: service.nom,
          },
        );
      }
      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  private deliveryNotificationDetails(
    notes: string | null,
    fallbackServiceName: string,
  ): { serviceName: string; deliveryItemLabel: string } | null {
    if (!this.isParcelTransportReservation(notes)) return null;

    const deliveryType = notes
      ?.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/(?:^|\.\s*|\n)Type de livraison\s*:\s*([^.]*)/i)?.[1]
      ?.trim()
      .toLocaleLowerCase('fr');

    if (deliveryType === 'medicaments' || deliveryType === 'medicament') {
      return {
        serviceName: 'Livraison de médicaments',
        deliveryItemLabel: 'les médicaments',
      };
    }
    if (
      deliveryType === 'materiel' ||
      deliveryType === 'materiel de prestation'
    ) {
      return {
        serviceName: 'Livraison de matériel',
        deliveryItemLabel: 'le matériel',
      };
    }
    return {
      serviceName: fallbackServiceName,
      deliveryItemLabel: 'le colis',
    };
  }

  private isParcelTransportReservation(notes: string | null): boolean {
    const normalized = notes
      ?.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('fr');

    return Boolean(
      normalized?.includes('depart colis') &&
      normalized.includes('arrivee destinataire'),
    );
  }

  /** The codes a participant may show; the courier never receives them. */
  async getParcelCodes(requestUser: AuthUser, reservationId: string) {
    const reservation =
      await this.reservationsRepository.findById(reservationId);
    if (!reservation) throw appHttpException('RESERVATIONS_NOT_FOUND');

    const isClient = reservation.clientId === requestUser.sub;
    const isMerchant =
      !isClient &&
      (await this.isDeliveryMerchant(requestUser.sub, reservationId));
    if (!isClient && !isMerchant) {
      throw appHttpException('RESERVATIONS_FORBIDDEN_ROLE');
    }
    if (
      !(await this.isParcelReservation(reservation)) ||
      ['TERMINEE', 'ANNULEE', 'NO_SHOW'].includes(reservation.statut)
    ) {
      return { pickupCode: null, dropoffCode: null, returnCode: null };
    }

    const secret = this.parcelCodeSecret();
    return {
      pickupCode:
        reservation.statut === 'EN_COURS'
          ? null
          : parcelCode(secret, reservationId, 'RETRAIT'),
      // The shop only hands over: the drop-off code belongs to the client.
      dropoffCode: isClient ? parcelCode(secret, reservationId, 'DEPOT') : null,
      // Only once the courier holds the parcel, and never for a shop order:
      // that one would be marked delivered.
      returnCode:
        isClient &&
        reservation.statut === 'EN_COURS' &&
        !(await this.hasDeliveryOrder(reservationId))
          ? parcelCode(secret, reservationId, 'RETOUR')
          : null,
    };
  }

  private async hasDeliveryOrder(reservationId: string): Promise<boolean> {
    const where = { reservationLivraisonId: reservationId };
    const [pharmacyOrder, materialOrder] = await Promise.all([
      this.prisma.commandePharmacie.findFirst({ where, select: { id: true } }),
      this.prisma.commandeMateriel.findFirst({ where, select: { id: true } }),
    ]);
    return Boolean(pharmacyOrder || materialOrder);
  }

  /** The courier brought the parcel back and the sender gave the return code. */
  private async isParcelReturn(
    reservation: { id: string; serviceId: string; notes: string | null },
    received: string | undefined,
  ): Promise<boolean> {
    if (!received?.trim()) return false;
    if (!(await this.isParcelReservation(reservation))) return false;
    const expected = parcelCode(
      this.parcelCodeSecret(),
      reservation.id,
      'RETOUR',
    );
    return (
      isParcelCodeValid(expected, received) &&
      !(await this.hasDeliveryOrder(reservation.id))
    );
  }

  private async isDeliveryMerchant(
    userId: string,
    reservationId: string,
  ): Promise<boolean> {
    const [pharmacyOrder, materialOrder] = await Promise.all([
      this.prisma.commandePharmacie.findFirst({
        where: {
          reservationLivraisonId: reservationId,
          pharmacie: { utilisateurId: userId },
        },
        select: { id: true },
      }),
      this.prisma.commandeMateriel.findFirst({
        where: {
          reservationLivraisonId: reservationId,
          quincaillerie: { utilisateurId: userId },
        },
        select: { id: true },
      }),
    ]);
    return Boolean(pharmacyOrder || materialOrder);
  }

  private async isParcelReservation(reservation: {
    serviceId: string;
    notes: string | null;
  }): Promise<boolean> {
    if (this.isParcelTransportReservation(reservation.notes)) return true;
    const service = await this.getServiceOrThrow(reservation.serviceId);
    return service.modeDeplacement === 'TRANSPORT_COLIS';
  }

  private parcelCodeSecret(): string {
    return this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  private async assertParcelCode(
    reservation: { id: string; serviceId: string; notes: string | null },
    checkpoint: ParcelCheckpoint,
    received: string | undefined,
  ): Promise<void> {
    if (!(await this.isParcelReservation(reservation))) return;
    if (!received?.trim()) {
      throw appHttpException('RESERVATIONS_PARCEL_CODE_REQUIRED');
    }
    const expected = parcelCode(
      this.parcelCodeSecret(),
      reservation.id,
      checkpoint,
    );
    if (!isParcelCodeValid(expected, received)) {
      throw appHttpException('RESERVATIONS_PARCEL_CODE_INVALID');
    }
  }

  private async assertTravelerArrivedBeforeStart(
    requestUser: AuthUser,
    reservationId: string,
  ): Promise<void> {
    const tracking = await this.liveTrackingFacade.getReservationTracking(
      requestUser,
      reservationId,
    );
    // Une arrivee explicite clot la session de trajet en TERMINEE avant le
    // demarrage de la prestation. Accepter cet etat evite de refuser la
    // transition « Sur place » -> EN_COURS. EN_ROUTE reste autorise pour les
    // parcours historiques et le retrait des colis.
    if (
      tracking.trackingStatus !== 'EN_ROUTE' &&
      tracking.trackingStatus !== 'TERMINEE'
    ) {
      throw appHttpException('RESERVATIONS_ARRIVAL_REQUIRED');
    }
  }

  async openDispute(
    requestUser: AuthUser,
    reservationId: string,
    reason: string,
  ) {
    const reservation = await this.getAccessibleReservationOrThrow(
      requestUser,
      reservationId,
    );

    try {
      const entity = ReservationEntity.reconstitute(reservation);
      entity.openDispute(reason);
      const updated = await this.reservationsRepository.update(entity.toView());
      await this.liveTrackingFacade.finalizeReservationTracking({
        reservationId: updated.id,
        professionalId: updated.professionnelId,
        trackingStatus: 'ANNULEE',
        nextPresenceStatus: 'EN_LIGNE',
      });
      const paymentId =
        await this.reservationsRepository.findPaymentIdForReservation(
          reservationId,
        );
      await this.disputesFacade.openForReservation({
        reservationId: updated.id,
        reporterUserId: requestUser.sub,
        paymentId,
        reason,
      });
      return updated;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  /**
   * When the client travels to the professional, the client needs an address to
   * go to: refuse the booking while the professional has not filled one in.
   */
  private assertReceivingAddressKnown(
    professional: ProfessionalProfileView,
    service: { modeDeplacement?: string | null },
    typeConsultation?: string,
  ): void {
    if (
      service.modeDeplacement !== 'CLIENT_SE_DEPLACE' ||
      typeConsultation === 'TELECONSULTATION'
    ) {
      return;
    }

    // "Adresse non renseignée" is what a signup without address stores: it is
    // not an address, neither in the account nor in the profile city.
    const isRealAddress = (value: string | null | undefined) => {
      const normalized = (value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
      return normalized !== '' && normalized !== 'adresse non renseignee';
    };
    if (
      !isRealAddress(professional.utilisateur?.adresse) &&
      !isRealAddress(professional.ville)
    ) {
      throw appHttpException('RESERVATIONS_PROFESSIONAL_ADDRESS_MISSING');
    }
  }

  private handleDomainError(error: unknown): never | void {
    if (!(error instanceof DomainError)) {
      return;
    }

    // Since ReservationDomainError extends appHttpException, just re-throw
    throw error;
  }

  private async assertProfessionalOwnsReservation(
    requestUser: AuthUser,
    reservation: { professionnelId: string },
  ) {
    const professional = await this.getProfessionalProfileOrThrow(
      requestUser.sub,
    );
    if (reservation.professionnelId !== professional.id) {
      throw appHttpException('RESERVATIONS_UNAUTHORIZED');
    }

    return professional;
  }

  private async createReservationFromAcceptedNegotiation(
    requestUser: AuthUser,
    command: CreateReservationFromNegotiationCommand,
  ) {
    const existingConversion = await this.prisma.negotiation.findUnique({
      where: { id: command.negotiationId },
      select: { clientId: true, reservationId: true },
    });
    if (!existingConversion) {
      throw appHttpException('NEGOTIATIONS_NOT_FOUND');
    }
    if (existingConversion.clientId !== requestUser.sub) {
      throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
    }
    if (existingConversion.reservationId) {
      return this.getReservationOrThrow(existingConversion.reservationId);
    }

    const negotiation =
      await this.negotiationsFacade.getAcceptedNegotiationForReservation(
        requestUser,
        command.negotiationId,
      );
    const professional = await this.getVerifiedProfessionalOrThrow(
      negotiation.professionnelId,
    );
    const service = await this.getServiceOrThrow(negotiation.serviceId);
    this.assertReceivingAddressKnown(professional, service);
    const details = this.resolveAcceptedNegotiationReservationDetails(
      negotiation,
      command,
    );
    const scheduledAt = this.parseDateOrThrow(details.dateHeure);

    try {
      const reservation = ReservationEntity.create({
        id: randomUUID(),
        clientId: requestUser.sub,
        professionnelId: negotiation.professionnelId,
        serviceId: negotiation.serviceId,
        dateHeure: scheduledAt,
        adresseClient: details.adresseClient,
        clientLatitude: command.clientLatitude ?? null,
        clientLongitude: command.clientLongitude ?? null,
        dureeMinutes: details.dureeMinutes,
        notes: trimString(command.notes) ?? null,
        prixConvenu: negotiation.montantAccepte ?? negotiation.montantCourant,
      });

      const createdReservation =
        await this.reservationsRepository.saveFromNegotiation(
          reservation.toView(),
          negotiation.id,
        );
      if (!createdReservation) {
        const completedConversion = await this.prisma.negotiation.findUnique({
          where: { id: negotiation.id },
          select: { reservationId: true },
        });
        if (completedConversion?.reservationId) {
          return this.getReservationOrThrow(completedConversion.reservationId);
        }
        throw appHttpException('NEGOTIATIONS_ALREADY_CONVERTED');
      }

      // Quotes are accepted only once the booking really exists.
      await this.prisma.devisMaterielNegotiation.updateMany({
        where: {
          negotiationId: negotiation.id,
          statut: StatutDevisMateriel.EN_ATTENTE,
        },
        data: { statut: StatutDevisMateriel.VALIDE },
      });

      await this.eventBus.publier({
        nom: 'negotiations.converted',
        dateOccurrence: new Date(),
        payload: {
          negotiationId: negotiation.id,
          reservationId: createdReservation.id,
          clientId: createdReservation.clientId,
          professionalId: createdReservation.professionnelId,
          amount: negotiation.montantAccepte ?? negotiation.montantCourant,
        },
      });
      await this.publishReservationChanged(
        createdReservation,
        'reservations.created',
      );
      await this.notifyNewReservation(createdReservation, service.nom);

      return createdReservation;
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }
  }

  private resolveAcceptedNegotiationReservationDetails(
    negotiation: {
      dateHeureProposee: Date | string | null;
      adresseClientProposee: string | null;
      dureeMinutesProposee: number | null;
    },
    command: CreateReservationFromNegotiationCommand,
  ): {
    dateHeure: string;
    adresseClient: string;
    dureeMinutes: number;
  } {
    const negotiatedDate = negotiation.dateHeureProposee
      ? new Date(negotiation.dateHeureProposee)
      : null;
    const requestedDate = this.parseDateOrThrow(command.dateHeure);

    const negotiatedDateIsFuture =
      negotiatedDate !== null &&
      !Number.isNaN(negotiatedDate.getTime()) &&
      negotiatedDate.getTime() > Date.now();

    if (
      negotiatedDateIsFuture &&
      negotiatedDate.getTime() !== requestedDate.getTime()
    ) {
      throw appHttpException('RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH');
    }

    const negotiatedAddress = trimString(negotiation.adresseClientProposee);
    const requestedAddress = trimString(command.adresseClient);
    if (
      negotiatedAddress &&
      requestedAddress &&
      negotiatedAddress.toLowerCase() !== requestedAddress.toLowerCase()
    ) {
      throw appHttpException('RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH');
    }

    if (
      negotiation.dureeMinutesProposee !== null &&
      negotiation.dureeMinutesProposee !== command.dureeMinutes
    ) {
      throw appHttpException('RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH');
    }

    return {
      dateHeure: negotiatedDateIsFuture
        ? negotiatedDate.toISOString()
        : command.dateHeure,
      adresseClient:
        negotiatedAddress ?? requestedAddress ?? command.adresseClient,
      dureeMinutes: negotiation.dureeMinutesProposee ?? command.dureeMinutes,
    };
  }

  private async publishReservationChanged(
    reservation: Reservation,
    eventName: 'reservations.created' | 'reservations.updated',
  ): Promise<void> {
    await this.eventBus.publier({
      nom: eventName,
      dateOccurrence: new Date(),
      payload: {
        reservationId: reservation.id,
        clientId: reservation.clientId,
        professionalId: reservation.professionnelId,
      },
    });
  }
}
