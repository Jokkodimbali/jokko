import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { RoleUtilisateur } from '@prisma/client';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { appHttpException } from '../../../core/http/app-http.exception';
import { MESSAGING_NOTIFICATION_MESSAGES } from '../../../core/messages/messaging-notification.messages';
import { NotificationDeliveryService } from '../../../notifications/application/services/notification-delivery.service';
import {
  NEGOTIATIONS_REPOSITORY_PORT,
  type NegotiationsRepositoryPort,
} from '../../../negotiations/application/ports/negotiations-repository.port';
import { trimString } from '../../../shared/utils/string.utils';
import {
  PROFESSIONALS_REPOSITORY_PORT,
  type ProfessionalsRepositoryPort,
} from '../../../professionals/application/ports/professionals-repository.port';
import {
  RESERVATIONS_REPOSITORY_PORT,
  type ReservationsRepositoryPort,
} from '../../../reservations/application/ports/reservations-repository.port';
import {
  USERS_REPOSITORY_PORT,
  type UsersRepositoryPort,
} from '../../../users/application/ports/users-repository.port';
import type {
  CreateConversationCommand,
  SendConversationMessageCommand,
} from '../commands/messaging.commands';
import { ConversationEntity } from '../../domain/entities/conversation.entity';
import { ConversationMessageEntity } from '../../domain/entities/conversation-message.entity';
import {
  MESSAGING_REPOSITORY_PORT,
  type MessagingRepositoryPort,
} from '../ports/messaging-repository.port';
import { MessagingAppService } from './messaging-app-service.base';
import { PrismaService } from '../../../prisma/prisma.service';
import { CloudinaryMediaService } from '../../../shared/media/cloudinary-media.service';
import { TeleconsultationDocumentService } from '../../../shared/media/teleconsultation-document.service';

export type SentConversationMessage = {
  message: {
    id: string;
    conversationId: string;
    senderId: string;
    content: string | null;
    mediaUrl: string | null;
    isRead: boolean;
    createdAt: Date;
    sender: {
      id: string;
      name: string;
      avatarUrl: string | null;
    };
  };
  recipientUserId: string;
};

@Injectable()
export class MessagingCommandService extends MessagingAppService {
  constructor(
    @Inject(MESSAGING_REPOSITORY_PORT)
    messagingRepository: MessagingRepositoryPort,
    @Inject(USERS_REPOSITORY_PORT)
    usersRepository: UsersRepositoryPort,
    @Inject(PROFESSIONALS_REPOSITORY_PORT)
    professionalsRepository: ProfessionalsRepositoryPort,
    @Inject(RESERVATIONS_REPOSITORY_PORT)
    reservationsRepository: ReservationsRepositoryPort,
    @Inject(NEGOTIATIONS_REPOSITORY_PORT)
    private readonly negotiationsRepository: NegotiationsRepositoryPort,
    private readonly notificationDeliveryService: NotificationDeliveryService,
    private readonly realtimeEvents: EventEmitter2,
    private readonly prisma: PrismaService,
    private readonly teleconsultationDocuments: TeleconsultationDocumentService,
    private readonly cloudinaryMedia: CloudinaryMediaService,
  ) {
    super(
      messagingRepository,
      usersRepository,
      professionalsRepository,
      reservationsRepository,
    );
  }

  async createConversation(
    requestUser: AuthUser,
    command: CreateConversationCommand,
  ) {
    const participantContext = command.support
      ? await this.resolveSupportConversationContext(requestUser)
      : command.reservationId
        ? await this.resolveReservationConversationContext(
            requestUser,
            command.reservationId,
          )
        : command.negotiationId
          ? await this.resolveNegotiationConversationContext(
              requestUser,
              command.negotiationId,
            )
          : await this.resolveDirectConversationContext(
              requestUser,
              command.professionalProfileId,
              command.professionalUserId,
            );

    const existing = participantContext.reservationId
      ? await this.messagingRepository.findConversationByReservationId({
          reservationId: participantContext.reservationId,
          currentUserId: requestUser.sub,
          clientUserId: participantContext.clientUserId,
          professionalUserId: participantContext.professionalUserId,
        })
      : await this.messagingRepository.findDirectConversationByParticipants({
          clientUserId: participantContext.clientUserId,
          professionalUserId: participantContext.professionalUserId,
          currentUserId: requestUser.sub,
        });
    if (existing) {
      return existing;
    }

    const conversation = ConversationEntity.create({
      id: randomUUID(),
      clientUserId: participantContext.clientUserId,
      professionalUserId: participantContext.professionalUserId,
      reservationId: participantContext.reservationId,
    });

    const result = await this.messagingRepository.createConversation(
      {
        id: conversation.id,
        clientUserId: conversation.clientUserId,
        professionalUserId: conversation.professionalUserId,
        reservationId: participantContext.reservationId,
      },
      requestUser.sub,
    );

    return result.conversation;
  }

  private async resolveSupportConversationContext(
    requestUser: AuthUser,
  ): Promise<{
    clientUserId: string;
    professionalUserId: string;
    reservationId: string | null;
  }> {
    if (!['CLIENT', 'PRESTATAIRE', 'MEDECIN'].includes(requestUser.role)) {
      throw appHttpException('MESSAGING_UNAUTHORIZED');
    }

    const supportAgent = await this.prisma.utilisateur.findFirst({
      where: { role: RoleUtilisateur.ADMIN, estActif: true },
      orderBy: { creeLe: 'asc' },
      select: { id: true },
    });
    if (!supportAgent)
      throw appHttpException('MESSAGING_PROFESSIONAL_NOT_FOUND');

    return {
      clientUserId: requestUser.sub,
      professionalUserId: supportAgent.id,
      reservationId: null,
    };
  }

  private async resolveDirectConversationContext(
    requestUser: AuthUser,
    professionalProfileId?: string,
    professionalUserId?: string,
  ): Promise<{
    clientUserId: string;
    professionalUserId: string;
    reservationId: string | null;
  }> {
    if (!professionalProfileId && !professionalUserId) {
      throw appHttpException('MESSAGING_RESERVATION_REQUIRED');
    }

    if (
      requestUser.role !== 'CLIENT' &&
      requestUser.role !== 'PRESTATAIRE' &&
      requestUser.role !== 'MEDECIN'
    ) {
      throw appHttpException('MESSAGING_UNAUTHORIZED');
    }

    const normalizedProfileId = this.normalizeUuid(professionalProfileId);
    const normalizedUserId = this.normalizeUuid(professionalUserId);
    if (!normalizedProfileId && !normalizedUserId) {
      throw appHttpException('MESSAGING_PROFESSIONAL_NOT_FOUND');
    }

    const professional = normalizedProfileId
      ? ((await this.professionalsRepository.findPublicById(
          normalizedProfileId,
        )) ??
        (await this.professionalsRepository.findVerifiedById(
          normalizedProfileId,
        )))
      : null;
    const resolvedProfessional =
      professional ??
      (normalizedUserId
        ? await this.getProfessionalProfileByUserIdOrThrow(normalizedUserId)
        : null);
    if (!resolvedProfessional || !resolvedProfessional.utilisateur.estActif) {
      throw appHttpException('MESSAGING_PROFESSIONAL_NOT_FOUND');
    }
    if (
      normalizedUserId &&
      resolvedProfessional.utilisateur.id !== normalizedUserId
    ) {
      throw appHttpException('MESSAGING_PROFESSIONAL_NOT_FOUND');
    }
    if (resolvedProfessional.utilisateur.id === requestUser.sub) {
      throw appHttpException('MESSAGING_SELF_CONVERSATION_FORBIDDEN');
    }

    return {
      clientUserId: requestUser.sub,
      professionalUserId: resolvedProfessional.utilisateur.id,
      reservationId: null,
    };
  }

  private normalizeUuid(value?: string): string | null {
    const candidate = value?.trim();
    if (!candidate) return null;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      candidate,
    )
      ? candidate
      : null;
  }

  private async resolveNegotiationConversationContext(
    requestUser: AuthUser,
    negotiationId: string,
  ): Promise<{
    clientUserId: string;
    professionalUserId: string;
    reservationId: string | null;
  }> {
    const negotiation =
      await this.negotiationsRepository.findById(negotiationId);
    if (!negotiation) {
      throw appHttpException('NEGOTIATIONS_NOT_FOUND');
    }

    const professional = await this.getProfessionalProfileOrThrow(
      negotiation.professionnelId,
    );

    if (professional.utilisateur.id === negotiation.clientId) {
      throw appHttpException('MESSAGING_SELF_CONVERSATION_FORBIDDEN');
    }

    if (negotiation.clientId === requestUser.sub) {
      // The connected user is acting as the client for this negotiation,
      // even if their account also has a professional role.
    } else if (
      requestUser.role === 'PRESTATAIRE' ||
      requestUser.role === 'MEDECIN'
    ) {
      const connectedProfessional =
        await this.getProfessionalProfileByUserIdOrThrow(requestUser.sub);
      if (connectedProfessional.id !== negotiation.professionnelId) {
        throw appHttpException('NEGOTIATIONS_UNAUTHORIZED');
      }
    } else {
      throw appHttpException('MESSAGING_UNAUTHORIZED');
    }

    return {
      clientUserId: negotiation.clientId,
      professionalUserId: professional.utilisateur.id,
      reservationId: negotiation.reservationId,
    };
  }

  async sendMessage(
    requestUser: AuthUser,
    conversationId: string,
    command: SendConversationMessageCommand,
  ): Promise<SentConversationMessage> {
    const conversation = await this.messagingRepository.findConversationById(
      conversationId,
      requestUser.sub,
    );
    if (!conversation) {
      throw appHttpException('MESSAGING_NOT_FOUND');
    }

    if (
      conversation.clientUserId !== requestUser.sub &&
      conversation.professionalUserId !== requestUser.sub
    ) {
      throw appHttpException('MESSAGING_UNAUTHORIZED');
    }

    // Recipients open attachments inside the app: only files uploaded through
    // the platform are accepted, never an arbitrary web address.
    const mediaUrl = trimString(command.mediaUrl) ?? null;
    if (
      mediaUrl &&
      !this.cloudinaryMedia.isManagedAssetUrl(
        mediaUrl,
        `jokko/conversation-media/${requestUser.sub}`,
        'authenticated',
      )
    ) {
      throw appHttpException('MESSAGING_MEDIA_URL_FORBIDDEN');
    }

    const message = ConversationMessageEntity.create({
      id: randomUUID(),
      conversationId,
      senderId: requestUser.sub,
      content: trimString(command.content) ?? null,
      mediaUrl,
    });

    const recipientUserId =
      conversation.clientUserId === requestUser.sub
        ? conversation.professionalUserId
        : conversation.clientUserId;
    const senderName = await this.resolveSenderName(requestUser.sub);
    const disputeId =
      await this.messagingRepository.findLatestDisputeIdInConversation(
        conversationId,
      );

    const createdMessage = await this.messagingRepository.createMessage({
      conversationId: message.conversationId,
      senderId: message.senderId,
      recipientUserId,
      content: message.content,
      mediaUrl: message.mediaUrl,
      disputeId,
      notification: {
        type: 'NOUVEAU_MESSAGE',
        title: MESSAGING_NOTIFICATION_MESSAGES.newMessageTitle,
        body: MESSAGING_NOTIFICATION_MESSAGES.newMessageBody({
          senderName,
          content: message.content,
          mediaUrl: message.mediaUrl,
        }),
        data: {
          conversationId,
          senderId: message.senderId,
        },
      },
    });

    await this.notificationDeliveryService.sendPushForNotification(
      createdMessage.notification,
    );
    this.realtimeEvents.emit('notification.created', {
      notification: createdMessage.notification,
    });

    return {
      message: createdMessage.message,
      recipientUserId,
    };
  }

  async deleteTeleconsultationDocument(
    requestUser: AuthUser,
    conversationId: string,
    messageId: string,
  ) {
    return this.teleconsultationDocuments.deleteOwnedDocument(
      requestUser.sub,
      conversationId,
      messageId,
    );
  }

  private async resolveReservationConversationContext(
    requestUser: AuthUser,
    reservationId: string,
  ): Promise<{
    clientUserId: string;
    professionalUserId: string;
    reservationId: string;
  }> {
    const reservation = await this.getReservationOrThrow(reservationId);
    const professional = await this.getProfessionalProfileOrThrow(
      reservation.professionnelId,
    );

    if (professional.utilisateur.id === reservation.clientId) {
      throw appHttpException('MESSAGING_SELF_CONVERSATION_FORBIDDEN');
    }

    if (reservation.clientId === requestUser.sub) {
      // The connected user is acting as the client for this reservation,
      // even if their account also has a professional role.
    } else if (
      requestUser.role === 'PRESTATAIRE' ||
      requestUser.role === 'MEDECIN'
    ) {
      const connectedProfessional =
        await this.getProfessionalProfileByUserIdOrThrow(requestUser.sub);
      if (connectedProfessional.id !== reservation.professionnelId) {
        throw appHttpException('MESSAGING_RESERVATION_PARTICIPANTS_MISMATCH');
      }
    } else {
      throw appHttpException('MESSAGING_UNAUTHORIZED');
    }

    return {
      clientUserId: reservation.clientId,
      professionalUserId: professional.utilisateur.id,
      reservationId: reservation.id,
    };
  }

  private async resolveSenderName(userId: string): Promise<string> {
    const user = await this.getClientUserOrThrow(userId);
    return user.nom;
  }
}
