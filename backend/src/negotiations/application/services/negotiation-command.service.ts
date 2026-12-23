import { Inject, Injectable } from '@nestjs/common';
import { StatutDevisMateriel } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import {
  DOMAINE_EVENT_BUS,
  type DomaineEventBusPort,
} from '../../../core/events/domaine-event-bus.port';
import { appHttpException } from '../../../core/http/app-http.exception';
import {
  NEGOTIATIONS_REPOSITORY_PORT,
  type NegotiationsRepositoryPort,
} from '../ports/negotiations-repository.port';
import {
  PROFESSIONALS_REPOSITORY_PORT,
  type ProfessionalsRepositoryPort,
} from '../../../professionals/application/ports/professionals-repository.port';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { NOTIFICATION_TYPES } from '../../../notifications/domain/entities/notification.entity';
import { PrismaService } from '../../../prisma/prisma.service';
import type {
  CancelNegotiationCommand,
  CounterNegotiationCommand,
  CreateNegotiationCommand,
  RejectNegotiationCommand,
} from '../commands/negotiations.commands';
import { NegotiationDomainError, NegotiationEntity } from '../../domain';
import { NegotiationAppService } from './negotiation-app-service.base';

type NegotiationParticipantActor = 'CLIENT' | 'PRESTATAIRE';

type AuthorizedNegotiation = {
  version: Date;
  entity: NegotiationEntity;
  actor: NegotiationParticipantActor;
};

@Injectable()
export class NegotiationCommandService extends NegotiationAppService {
  constructor(
    @Inject(NEGOTIATIONS_REPOSITORY_PORT)
    negotiationsRepository: NegotiationsRepositoryPort,
    @Inject(PROFESSIONALS_REPOSITORY_PORT)
    professionalsRepository: ProfessionalsRepositoryPort,
    @Inject(DOMAINE_EVENT_BUS)
    private readonly eventBus: DomaineEventBusPort,
    private readonly notificationsService: NotificationsService,
    private readonly prisma: PrismaService,
  ) {
    super(negotiationsRepository, professionalsRepository);
  }

  async createNegotiation(
    requestUser: AuthUser,
    command: CreateNegotiationCommand,
  ) {
    this.assertClientRole(requestUser.role);

    if (requestUser.role === 'PRESTATAIRE' || requestUser.role === 'MEDECIN') {
      const ownProfile = await this.getProfessionalProfileOrThrow(
        requestUser.sub,
      );
      const service = await this.getServiceOrThrow(command.serviceId);
      if (service.profilProfessionnelId === ownProfile.id) {
        throw appHttpException('NEGOTIATIONS_SELF_NEGOTIATION_FORBIDDEN');
      }
    }

    const service = await this.getServiceOrThrow(command.serviceId);
    if (!service.estDisponible) {
      throw appHttpException('RESERVATIONS_SERVICE_NOT_AVAILABLE');
    }

    if (service.typePrix !== 'NEGOCIABLE') {
      throw appHttpException('NEGOTIATIONS_SERVICE_NOT_NEGOTIABLE');
    }

    const professional = await this.professionalsRepository.findVerifiedById(
      service.profilProfessionnelId,
    );
    if (!professional) {
      throw appHttpException('RESERVATIONS_PROFESSIONAL_NOT_FOUND');
    }

    this.assertProposedDateNotPast(command.dateHeure);

    const entity = NegotiationEntity.create({
      id: randomUUID(),
      clientId: requestUser.sub,
      professionnelId: professional.id,
      serviceId: command.serviceId,
      montantInitial: command.proposedAmount,
      messageCourant: command.message,
      dateHeureProposee: command.dateHeure,
      adresseClientProposee: command.adresseClient,
      dureeMinutesProposee: command.dureeMinutes,
      offreId: randomUUID(),
    });

    const created = await this.negotiationsRepository.createIfNoActive(
      this.toCreateInput(entity),
    );
    if (!created) {
      throw appHttpException('NEGOTIATIONS_ALREADY_ACTIVE');
    }
    await this.publishEvents(entity);
    await this.notificationsService.createInAppNotification({
      userId: professional.utilisateurId,
      type: NOTIFICATION_TYPES.AJUSTEMENT_PRIX_PROPOSE,
      title: 'Nouvelle offre reçue',
      body: `Un client propose ${command.proposedAmount.toLocaleString('fr-FR')} FCFA pour ${service.nom}.`,
      data: {
        negotiationId: created.id,
        serviceId: command.serviceId,
        serviceName: service.nom,
        previousAmount: Number(service.prix),
        proposedAmount: command.proposedAmount,
        reason: command.message?.trim() || null,
        priceDirection:
          command.proposedAmount < Number(service.prix) ? 'DOWN' : 'UP',
        status: created.statut,
      },
    });
    return created;
  }

  /** An offer for a past slot could be accepted but never booked. */
  private assertProposedDateNotPast(dateHeure?: string | Date | null): void {
    if (dateHeure && new Date(dateHeure).getTime() <= Date.now()) {
      throw appHttpException('NEGOTIATIONS_DATE_IN_PAST');
    }
  }

  async counterNegotiation(
    requestUser: AuthUser,
    negotiationId: string,
    command: CounterNegotiationCommand,
  ) {
    const { entity, actor, version } =
      await this.getAuthorizedNegotiationOrThrow(requestUser, negotiationId);
    const previousAmount = entity.montantCourant;
    this.assertProposedDateNotPast(command.dateHeure);

    try {
      if (actor === 'PRESTATAIRE') {
        entity.counterByProfessional({
          offerId: randomUUID(),
          amount: command.proposedAmount,
          message: command.message,
          dateHeureProposee: command.dateHeure,
          adresseClientProposee: command.adresseClient,
          dureeMinutesProposee: command.dureeMinutes,
        });
      } else {
        entity.counterByClient({
          offerId: randomUUID(),
          amount: command.proposedAmount,
          message: command.message,
          dateHeureProposee: command.dateHeure,
          adresseClientProposee: command.adresseClient,
          dureeMinutesProposee: command.dureeMinutes,
        });
      }
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }

    const updated = await this.negotiationsRepository.update(
      this.toUpdateInput(entity, version),
    );
    entity.clearPendingOffer();
    await this.publishEvents(entity);
    await this.notifyNegotiationOffer(
      updated,
      actor,
      'COUNTER',
      previousAmount,
    );
    return updated;
  }

  async acceptNegotiation(requestUser: AuthUser, negotiationId: string) {
    const { entity, actor, version } =
      await this.getAuthorizedNegotiationOrThrow(requestUser, negotiationId);

    try {
      if (actor === 'PRESTATAIRE') {
        entity.acceptByProfessional();
      } else {
        entity.acceptByClient();
      }
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }

    const updated = await this.negotiationsRepository.update(
      this.toUpdateInput(entity, version),
    );
    // Accepting the price also accepts the material quote, but only once the
    // acceptance is actually recorded.
    if (actor === 'CLIENT') {
      await this.validatePendingMaterialQuotes(negotiationId);
    }
    entity.clearPendingOffer();
    await this.publishEvents(entity);
    await this.notifyNegotiationOffer(updated, actor, 'ACCEPTED');
    return updated;
  }

  private async notifyNegotiationOffer(
    negotiation: Awaited<ReturnType<NegotiationsRepositoryPort['update']>>,
    actor: 'CLIENT' | 'PRESTATAIRE',
    event: 'COUNTER' | 'ACCEPTED',
    previousAmount?: number,
  ): Promise<void> {
    const recipientUserId =
      actor === 'CLIENT'
        ? negotiation.professionnel?.utilisateurId
        : negotiation.clientId;
    if (!recipientUserId) return;

    const actorName =
      actor === 'CLIENT'
        ? negotiation.client?.nom || 'Le client'
        : negotiation.professionnel?.nomEntreprise ||
          negotiation.professionnel?.utilisateur.nom ||
          'Le prestataire';
    const serviceName = negotiation.service?.nom || 'la prestation';
    const formattedAmount = Number(negotiation.montantCourant).toLocaleString(
      'fr-FR',
    );

    await this.notificationsService.createInAppNotification({
      userId: recipientUserId,
      type:
        event === 'ACCEPTED'
          ? NOTIFICATION_TYPES.AJUSTEMENT_PRIX_ACCEPTE
          : NOTIFICATION_TYPES.AJUSTEMENT_PRIX_PROPOSE,
      title: event === 'ACCEPTED' ? 'Offre acceptée' : 'Nouvelle contre-offre',
      body:
        event === 'ACCEPTED'
          ? `${actorName} a accepté l’offre de ${formattedAmount} FCFA pour ${serviceName}.`
          : `${actorName} propose maintenant ${formattedAmount} FCFA pour ${serviceName}.`,
      data: {
        negotiationId: negotiation.id,
        // Public profile id: lets the notification open the offer, then payment.
        professionalId: negotiation.professionnelId,
        serviceId: negotiation.serviceId,
        serviceName,
        ...(event === 'COUNTER' && previousAmount !== undefined
          ? {
              previousAmount,
              priceDirection:
                Number(negotiation.montantCourant) < previousAmount
                  ? 'DOWN'
                  : 'UP',
            }
          : {}),
        proposedAmount: Number(negotiation.montantCourant),
        reason: negotiation.messageCourant?.trim() || null,
        status: negotiation.statut,
      },
    });
  }

  private async validatePendingMaterialQuotes(
    negotiationId: string,
  ): Promise<void> {
    await this.prisma.devisMaterielNegotiation.updateMany({
      where: { negotiationId, statut: StatutDevisMateriel.EN_ATTENTE },
      data: { statut: StatutDevisMateriel.VALIDE },
    });
  }

  private async notifyNegotiationClosed(
    negotiation: Awaited<ReturnType<NegotiationsRepositoryPort['update']>>,
    status: 'REFUSEE' | 'ANNULEE',
  ): Promise<void> {
    const recipientUserId =
      status === 'ANNULEE'
        ? negotiation.professionnel?.utilisateurId
        : negotiation.clientId;

    if (!recipientUserId) {
      return;
    }

    const actorName =
      status === 'ANNULEE'
        ? negotiation.client?.nom || 'Le client'
        : negotiation.professionnel?.nomEntreprise ||
          negotiation.professionnel?.utilisateur.nom ||
          'Le prestataire';
    const serviceName = negotiation.service?.nom || 'la prestation';
    const title =
      status === 'ANNULEE' ? 'Négociation annulée' : 'Négociation refusée';
    const body =
      status === 'ANNULEE'
        ? `${actorName} a annulé la négociation pour ${serviceName}.`
        : `${actorName} a refusé la négociation pour ${serviceName}.`;

    await this.notificationsService.createInAppNotification({
      userId: recipientUserId,
      type: NOTIFICATION_TYPES.AJUSTEMENT_PRIX_REFUSE,
      title,
      body,
      data: {
        negotiationId: negotiation.id,
        serviceId: negotiation.serviceId,
        status,
      },
    });
  }

  async rejectNegotiation(
    requestUser: AuthUser,
    negotiationId: string,
    command: RejectNegotiationCommand,
  ) {
    const { entity, actor, version } =
      await this.getAuthorizedNegotiationOrThrow(requestUser, negotiationId);
    if (actor !== 'PRESTATAIRE') {
      throw appHttpException('NEGOTIATIONS_PROFESSIONAL_ROLE_REQUIRED');
    }

    try {
      entity.rejectByProfessional(command.reason);
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }

    const updated = await this.negotiationsRepository.update(
      this.toUpdateInput(entity, version),
    );
    entity.clearPendingOffer();
    await this.publishEvents(entity);
    await this.notifyNegotiationClosed(updated, 'REFUSEE');
    return updated;
  }

  async cancelNegotiation(
    requestUser: AuthUser,
    negotiationId: string,
    command: CancelNegotiationCommand,
  ) {
    const { entity, actor, version } =
      await this.getAuthorizedNegotiationOrThrow(requestUser, negotiationId);
    if (actor !== 'CLIENT') {
      throw appHttpException('NEGOTIATIONS_CLIENT_ROLE_REQUIRED');
    }

    try {
      entity.cancelByClient(command.reason);
    } catch (error) {
      this.handleDomainError(error);
      throw error;
    }

    const updated = await this.negotiationsRepository.update(
      this.toUpdateInput(entity, version),
    );
    entity.clearPendingOffer();
    await this.publishEvents(entity);
    await this.notifyNegotiationClosed(updated, 'ANNULEE');
    return updated;
  }

  private async getAuthorizedNegotiationOrThrow(
    requestUser: AuthUser,
    negotiationId: string,
  ): Promise<AuthorizedNegotiation> {
    const negotiation = await this.getNegotiationOrThrow(negotiationId);

    if (negotiation.clientId === requestUser.sub) {
      return {
        entity: NegotiationEntity.reconstitute(negotiation),
        version: negotiation.misAJourLe,
        actor: 'CLIENT',
      };
    }

    if (this.isProfessionalRole(requestUser.role)) {
      const profile = await this.getProfessionalProfileOrThrow(requestUser.sub);
      if (profile.id === negotiation.professionnelId) {
        return {
          entity: NegotiationEntity.reconstitute(negotiation),
          version: negotiation.misAJourLe,
          actor: 'PRESTATAIRE',
        };
      }
    }

    throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
  }

  private isProfessionalRole(role: AuthUser['role']): boolean {
    return role === 'PRESTATAIRE' || role === 'MEDECIN';
  }

  private toCreateInput(entity: NegotiationEntity) {
    const view = entity.toView();
    const [initialOffer] = view.propositions;
    return {
      id: view.id,
      clientId: view.clientId,
      professionnelId: view.professionnelId,
      serviceId: view.serviceId,
      statut: view.statut,
      montantInitial: view.montantInitial,
      montantCourant: view.montantCourant,
      montantAccepte: view.montantAccepte,
      dernierProposePar: view.dernierProposePar,
      messageCourant: view.messageCourant,
      dateHeureProposee: view.dateHeureProposee,
      adresseClientProposee: view.adresseClientProposee,
      dureeMinutesProposee: view.dureeMinutesProposee,
      raisonCloture: view.raisonCloture,
      reservationId: view.reservationId,
      creeLe: view.creeLe,
      misAJourLe: view.misAJourLe,
      initialOffer: {
        id: initialOffer.id,
        proposePar: initialOffer.proposePar,
        montant: initialOffer.montant,
        message: initialOffer.message,
        creeLe: initialOffer.creeLe,
      },
    };
  }

  private toUpdateInput(entity: NegotiationEntity, version: Date) {
    const view = entity.toView();
    const pendingOffer = entity.getPendingOffer();

    return {
      id: view.id,
      misAJourLePrecedent: version,
      statut: view.statut,
      montantCourant: view.montantCourant,
      montantAccepte: view.montantAccepte,
      dernierProposePar: view.dernierProposePar,
      messageCourant: view.messageCourant,
      dateHeureProposee: view.dateHeureProposee,
      adresseClientProposee: view.adresseClientProposee,
      dureeMinutesProposee: view.dureeMinutesProposee,
      raisonCloture: view.raisonCloture,
      reservationId: view.reservationId,
      misAJourLe: view.misAJourLe,
      newOffer: pendingOffer
        ? {
            id: pendingOffer.id,
            proposePar: pendingOffer.proposePar,
            montant: pendingOffer.montant,
            message: pendingOffer.message,
            creeLe: pendingOffer.creeLe,
          }
        : undefined,
    };
  }

  private async publishEvents(entity: NegotiationEntity): Promise<void> {
    for (const event of entity.getDomainEvents()) {
      await this.eventBus.publier({
        nom: event.name,
        dateOccurrence: new Date(),
        payload: event,
      });
    }
    entity.clearDomainEvents();
  }

  private handleDomainError(error: unknown): void {
    if (!(error instanceof NegotiationDomainError)) {
      return;
    }

    throw appHttpException(error.code as never);
  }
}
