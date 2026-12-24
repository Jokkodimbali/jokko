import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { MessagingFacade } from '../../../messaging/application/services/messaging-facade.service';
import type { CallKind, CallSignal } from '../../domain/call.types';
import {
  MEDIA_ROOM_PROVIDER_PORT,
  type MediaRoomProviderPort,
} from '../ports/media-room-provider.port';
import {
  CALLS_REPOSITORY_PORT,
  type CallsRepositoryPort,
  type CallView,
  type CallStatus,
} from '../ports/calls-repository.port';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class CallsService {
  private static readonly RING_RETRY_MS = 15_000;
  private static readonly JOINING_MS = 30_000;

  constructor(
    private readonly messaging: MessagingFacade,
    @Inject(MEDIA_ROOM_PROVIDER_PORT)
    private readonly mediaRooms: MediaRoomProviderPort,
    @Inject(CALLS_REPOSITORY_PORT)
    private readonly callsRepository: CallsRepositoryPort,
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  async initiate(
    user: AuthUser,
    conversationId: string,
    callId: string,
    kind: CallKind,
    onAbandonedCallEnded?: (signal: CallSignal) => void,
  ): Promise<CallSignal> {
    await this.assertUserCanCall(user);
    const signal = await this.prepareSignal(user, conversationId, callId, kind);
    if (!(await this.callsRepository.isUserActive(signal.recipientId))) {
      throw new ConflictException("Le destinataire n'est pas disponible.");
    }
    const newCall = {
      id: callId,
      conversationId,
      callerId: signal.callerId,
      recipientId: signal.recipientId,
      kind,
      // Aucun delai fonctionnel : l'appel reste en sonnerie jusqu'a une action
      // explicite de l'un des participants.
      expiresAt: new Date('9999-12-31T23:59:59.999Z'),
    };
    let creation = await this.callsRepository.create(newCall);
    if (creation === 'BUSY') {
      const ended = await this.endAbandonedCalls(user.sub, signal.recipientId);
      ended.forEach((item) => onAbandonedCallEnded?.(item));
      if (ended.length > 0)
        creation = await this.callsRepository.create(newCall);
    }
    if (creation === 'BUSY') {
      const theirs = await this.callsRepository.findActiveForUser(
        signal.recipientId,
      );
      if (!theirs) {
        throw new ConflictException(
          'Vous êtes déjà en appel sur un autre appareil.',
        );
      }
      // Busy with someone else: they learn afterwards who tried to reach them.
      if (![theirs.callerId, theirs.recipientId].includes(user.sub))
        await this.notifyMissedCall({ ...signal, id: callId });
      throw new ConflictException(
        'Votre correspondant est déjà en appel. Réessayez plus tard.',
      );
    }
    if (creation === 'IDEMPOTENT') return signal;
    // L'appel vocal est déjà signalé en temps réel par l'overlay d'appel.
    // Il ne doit pas créer une notification qui reste dans le widget.
    if (kind === 'VIDEO' && !signal.embeddedTeleconsultation)
      await this.notifications.createInAppNotification({
        userId: signal.recipientId,
        type: 'APPEL_ENTRANT',
        title: kind === 'VIDEO' ? 'Appel vidéo entrant' : 'Appel vocal entrant',
        body: `${signal.callerName} vous appelle.`,
        data: {
          callId,
          conversationId,
          kind,
          senderId: signal.callerId,
          actorName: signal.callerName,
          callerAvatarUrl: signal.callerAvatarUrl,
          route: '/messages',
        },
      });
    return signal;
  }

  async transition(
    user: AuthUser,
    input: { callId: string; conversationId: string; kind: CallKind },
    status: CallStatus,
  ): Promise<CallSignal> {
    const call = await this.requireCall(
      user,
      input.callId,
      input.conversationId,
    );
    if (call.kind !== input.kind) {
      throw new ForbiddenException("Le type de l'appel ne correspond pas.");
    }
    if (
      (status === 'ACCEPTED' || status === 'REJECTED') &&
      user.sub !== call.recipientId
    ) {
      throw new ForbiddenException(
        'Seul le destinataire peut répondre a cet appel.',
      );
    }
    const signal = this.toSignal(call);
    const from: CallStatus[] =
      status === 'ACCEPTED' || status === 'REJECTED'
        ? ['RINGING']
        : ['RINGING', 'ACCEPTED'];
    const changed = await this.callsRepository.transition({
      id: input.callId,
      actorId: user.sub,
      from,
      to: status,
    });
    if (!changed) {
      const current = await this.callsRepository.findForParticipant(
        input.callId,
        user.sub,
      );
      const idempotent =
        current?.status === status ||
        (status === 'ENDED' && current?.status === 'MISSED');
      if (!idempotent) {
        throw new ConflictException("L'état de l'appel a déjà changé.");
      }
    }
    if (
      changed &&
      status === 'ENDED' &&
      call.status === 'RINGING' &&
      user.sub === call.callerId
    ) {
      await this.notifyMissedCall(call);
    }
    return signal;
  }

  private async notifyMissedCall(
    call: Pick<
      CallView,
      | 'id'
      | 'conversationId'
      | 'kind'
      | 'callerId'
      | 'recipientId'
      | 'callerName'
    >,
  ): Promise<void> {
    if (await this.isTeleconsultationConversation(call.conversationId)) return;
    await this.notifications.createInAppNotification({
      userId: call.recipientId,
      type: 'APPEL_MANQUE',
      title: 'Appel manqué',
      body: `${call.callerName} a tenté de vous joindre.`,
      data: {
        callId: call.id,
        conversationId: call.conversationId,
        kind: call.kind,
        senderId: call.callerId,
        route: '/messages',
      },
    });
  }

  listHistory(user: AuthUser, limit = 50, offset = 0) {
    return this.callsRepository.listForUser(
      user.sub,
      Math.min(Math.max(limit, 1), 100),
      Math.max(offset, 0),
    );
  }

  async prepareSignal(
    user: AuthUser,
    conversationId: string,
    callId: string,
    kind: CallKind,
  ): Promise<CallSignal> {
    const conversation = await this.messaging.getConversationForUser(
      user,
      conversationId,
    );
    const recipientId =
      conversation.clientUserId === user.sub
        ? conversation.professionalUserId
        : conversation.clientUserId;
    const callerIdentity = await this.callsRepository.findUserIdentity(
      user.sub,
    );
    const embeddedTeleconsultation =
      kind === 'VIDEO' &&
      (await this.isTeleconsultationConversation(conversationId));
    return {
      callId,
      conversationId,
      kind,
      callerId: user.sub,
      recipientId,
      callerName: callerIdentity?.name || user.phoneNumber,
      callerAvatarUrl: callerIdentity?.avatarUrl ?? null,
      occurredAt: new Date().toISOString(),
      embeddedTeleconsultation,
    };
  }

  async createJoinCredential(
    user: AuthUser,
    conversationId: string,
    callId: string,
  ) {
    const call = await this.requireCall(user, callId, conversationId);
    if (call.status !== 'ACCEPTED') {
      throw new ForbiddenException("Cet appel n'est plus actif.");
    }
    return this.mediaRooms.createJoinCredential({
      roomName: `jokko-call-${callId}`,
      userId: user.sub,
      // Never the phone number: the other side receives this name.
      displayName:
        call.callerId === user.sub ? call.callerName : call.recipientName,
      kind: call.kind,
    });
  }

  async getActiveCall(user: AuthUser) {
    await this.assertUserCanCall(user);
    const call = await this.callsRepository.findActiveForUser(user.sub);
    if (!call) return null;
    const signal = this.toSignal(call);
    const embeddedTeleconsultation =
      call.kind === 'VIDEO' &&
      (await this.isTeleconsultationConversation(call.conversationId));
    return {
      ...signal,
      embeddedTeleconsultation,
      status: call.status,
      counterpartName:
        call.callerId === user.sub ? call.recipientName : call.callerName,
      counterpartAvatarUrl:
        call.callerId === user.sub
          ? call.recipientAvatarUrl
          : call.callerAvatarUrl,
      direction:
        call.callerId === user.sub
          ? ('OUTGOING' as const)
          : ('INCOMING' as const),
    };
  }

  async endActiveCallForDisconnectedUser(
    userId: string,
    onlyOwnRinging = false,
  ): Promise<CallSignal | null> {
    const call = await this.callsRepository.findActiveForUser(userId);
    if (!call) return null;
    const ownRinging = call.status === 'RINGING' && call.callerId === userId;
    if (onlyOwnRinging && !ownRinging) return null;
    const changed = await this.callsRepository.transition({
      id: call.id,
      actorId: userId,
      from: ['RINGING', 'ACCEPTED'],
      to: 'ENDED',
    });
    if (!changed) return null;
    if (call.status === 'RINGING') await this.notifyMissedCall(call);
    return this.toSignal(call);
  }

  listUserIdsInActiveCalls(): Promise<string[]> {
    return this.callsRepository.listUserIdsInActiveCalls();
  }

  /**
   * A phone that dies or a server restart can leave a call open for ever, and
   * nobody could then reach these two people. LiveKit knows who is really there.
   */
  private async endAbandonedCalls(
    callerId: string,
    recipientId: string,
  ): Promise<CallSignal[]> {
    const ended: CallSignal[] = [];
    for (const userId of [callerId, recipientId]) {
      const call = await this.callsRepository.findActiveForUser(userId);
      if (!call || !(await this.isAbandoned(call, callerId))) continue;
      const changed = await this.callsRepository.transition({
        id: call.id,
        actorId: userId,
        from: ['RINGING', 'ACCEPTED'],
        to: 'ENDED',
      });
      if (changed) ended.push(this.toSignal(call));
    }
    return ended;
  }

  private async isAbandoned(
    call: CallView,
    callerId: string,
  ): Promise<boolean> {
    if (call.status === 'RINGING') {
      // The same person is calling again: their previous ring is lost.
      return (
        call.callerId === callerId &&
        Date.now() - call.startedAt.getTime() > CallsService.RING_RETRY_MS
      );
    }
    const since = (call.acceptedAt ?? call.startedAt).getTime();
    if (Date.now() - since < CallsService.JOINING_MS) return false;
    const present = await this.mediaRooms.countParticipants(
      `jokko-call-${call.id}`,
    );
    if (present === null) return false;
    // Someone calling again has left the old call. A stranger calling must not
    // cut a conversation where one side is only reconnecting.
    const callerWasInIt =
      call.callerId === callerId || call.recipientId === callerId;
    return callerWasInIt ? present < 2 : present === 0;
  }

  private async isTeleconsultationConversation(
    conversationId: string,
  ): Promise<boolean> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { clientId: true, prestataireId: true },
    });
    if (!conversation) return false;
    // The conversation outlives bookings: look for the consultation under way.
    return Boolean(
      await this.prisma.reservation.findFirst({
        where: {
          clientId: conversation.clientId,
          professionnel: { utilisateurId: conversation.prestataireId },
          typeConsultation: 'TELECONSULTATION',
          statut: 'EN_COURS',
        },
        select: { id: true },
      }),
    );
  }

  private async requireCall(
    user: AuthUser,
    callId: string,
    conversationId: string,
  ) {
    await this.assertUserCanCall(user);
    const call = await this.callsRepository.findForParticipant(
      callId,
      user.sub,
    );
    if (!call) throw new NotFoundException('Appel introuvable.');
    if (call.conversationId !== conversationId) {
      throw new ForbiddenException(
        "Cet appel n'appartient pas à cette conversation.",
      );
    }
    return call;
  }

  async assertUserCanCall(user: AuthUser): Promise<void> {
    if (!(await this.callsRepository.isUserActive(user.sub))) {
      throw new ForbiddenException(
        'Ce compte ne peut pas utiliser les appels.',
      );
    }
  }

  private toSignal(call: CallView): CallSignal {
    return {
      callId: call.id,
      conversationId: call.conversationId,
      kind: call.kind,
      callerId: call.callerId,
      recipientId: call.recipientId,
      callerName: call.callerName,
      callerAvatarUrl: call.callerAvatarUrl,
      occurredAt: call.startedAt.toISOString(),
    } satisfies CallSignal;
  }
}
