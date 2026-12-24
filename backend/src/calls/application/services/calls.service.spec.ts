import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { CallsService } from './calls.service';

describe('CallsService security and idempotency', () => {
  const user = {
    sub: '11111111-1111-4111-8111-111111111111',
    role: 'CLIENT',
    phoneNumber: '+221770000000',
  } as AuthUser;
  const call = {
    id: '22222222-2222-4222-8222-222222222222',
    conversationId: '33333333-3333-4333-8333-333333333333',
    kind: 'VIDEO' as const,
    status: 'RINGING' as const,
    callerId: user.sub,
    recipientId: '44444444-4444-4444-8444-444444444444',
    callerName: 'Client',
    callerAvatarUrl: null,
    recipientName: 'Prestataire',
    recipientAvatarUrl: null,
    startedAt: new Date(),
  };
  const messaging = { getConversationForUser: jest.fn() };
  const mediaRooms = {
    createJoinCredential: jest.fn(),
    countParticipants: jest.fn(),
  };
  const repository = {
    isUserActive: jest.fn(),
    findUserIdentity: jest.fn(),
    create: jest.fn(),
    transition: jest.fn(),
    listForUser: jest.fn(),
    expireRinging: jest.fn(),
    findForParticipant: jest.fn(),
    findActiveForUser: jest.fn(),
    listUserIdsInActiveCalls: jest.fn(),
  };
  const notifications = { createInAppNotification: jest.fn() };
  // No conversation is linked to a teleconsultation reservation by default.
  const prisma = {
    conversation: { findUnique: jest.fn().mockResolvedValue(null) },
    reservation: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const service = new CallsService(
    messaging as never,
    mediaRooms,
    repository,
    notifications as never,
    prisma as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.isUserActive.mockResolvedValue(true);
    repository.findUserIdentity.mockResolvedValue({
      name: 'Client',
      avatarUrl: null,
    });
    repository.findForParticipant.mockResolvedValue(call);
    mediaRooms.createJoinCredential.mockResolvedValue({
      serverUrl: 'wss://livekit',
      token: 'jwt',
    });
  });

  it('uses the persisted call kind when issuing a room credential', async () => {
    repository.findForParticipant.mockResolvedValue({
      ...call,
      status: 'ACCEPTED',
    });
    await service.createJoinCredential(user, call.conversationId, call.id);

    expect(mediaRooms.createJoinCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        roomName: `jokko-call-${call.id}`,
        kind: 'VIDEO',
        // The other side receives this name: never the phone number.
        displayName: 'Client',
      }),
    );
  });

  it('does not create an in-app notification for an incoming voice call', async () => {
    messaging.getConversationForUser.mockResolvedValue({
      clientUserId: user.sub,
      professionalUserId: call.recipientId,
    });
    repository.create.mockResolvedValue('CREATED');

    await service.initiate(user, call.conversationId, call.id, 'VOICE');

    expect(notifications.createInAppNotification).not.toHaveBeenCalled();
  });

  it('keeps the incoming notification for a video call', async () => {
    messaging.getConversationForUser.mockResolvedValue({
      clientUserId: user.sub,
      professionalUserId: call.recipientId,
    });
    repository.create.mockResolvedValue('CREATED');

    await service.initiate(user, call.conversationId, call.id, 'VIDEO');

    expect(notifications.createInAppNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'APPEL_ENTRANT',
        data: expect.objectContaining({ kind: 'VIDEO' }),
      }),
    );
  });

  describe('when a previous call was never closed', () => {
    const minutesAgo = (value: number) => new Date(Date.now() - value * 60_000);
    const start = (onEnded = jest.fn()) =>
      service.initiate(user, call.conversationId, call.id, 'VOICE', onEnded);

    beforeEach(() => {
      messaging.getConversationForUser.mockResolvedValue({
        clientUserId: user.sub,
        professionalUserId: call.recipientId,
      });
      repository.create.mockReset();
      repository.create
        .mockResolvedValueOnce('BUSY')
        .mockResolvedValue('CREATED');
      repository.transition.mockResolvedValue(true);
      repository.findActiveForUser.mockReset();
    });

    const active = (over: object) =>
      repository.findActiveForUser
        .mockResolvedValueOnce({ ...call, id: 'old', ...over })
        .mockResolvedValue(null);

    it('ends it and lets the new call through when the room is empty', async () => {
      active({ status: 'ACCEPTED', acceptedAt: minutesAgo(5) });
      mediaRooms.countParticipants.mockResolvedValue(1);
      const onEnded = jest.fn();
      await start(onEnded);
      expect(repository.transition).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'old', to: 'ENDED' }),
      );
      expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['both people are talking', minutesAgo(5), 2],
      ['LiveKit does not answer', minutesAgo(5), null],
      ['they are still joining', new Date(), 0],
    ])('stays busy when %s', async (_label, acceptedAt, present) => {
      active({ status: 'ACCEPTED', acceptedAt });
      mediaRooms.countParticipants.mockResolvedValue(present);
      await expect(start()).rejects.toBeInstanceOf(ConflictException);
      expect(repository.transition).not.toHaveBeenCalled();
    });

    it('keeps a call whose other side is only reconnecting', async () => {
      active({
        status: 'ACCEPTED',
        acceptedAt: minutesAgo(5),
        callerId: 'other',
      });
      mediaRooms.countParticipants.mockResolvedValue(1);
      await expect(start()).rejects.toBeInstanceOf(ConflictException);
    });

    it('does not cut a ring started by somebody else', async () => {
      active({ callerId: 'other', startedAt: minutesAgo(3) });
      await expect(start()).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('when the line is taken', () => {
    const start = () =>
      service.initiate(user, call.conversationId, 'new', 'VOICE');
    const busy = (theirs: object | null) => {
      messaging.getConversationForUser.mockResolvedValue({
        clientUserId: user.sub,
        professionalUserId: call.recipientId,
      });
      repository.create.mockReset();
      repository.create.mockResolvedValue('BUSY');
      repository.findActiveForUser.mockReset();
      repository.findActiveForUser.mockImplementation((id: string) =>
        Promise.resolve(
          id === call.recipientId && theirs ? { ...call, ...theirs } : null,
        ),
      );
    };

    it('lets a busy person know who tried to reach them', async () => {
      busy({ callerId: 'someone-else' });
      await expect(start()).rejects.toThrow('correspondant est déjà en appel');
      expect(notifications.createInAppNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: call.recipientId,
          type: 'APPEL_MANQUE',
          data: expect.objectContaining({ callId: 'new' }),
        }),
      );
    });

    it('reports nothing missed when both are calling each other', async () => {
      busy({ callerId: call.recipientId, recipientId: user.sub });
      await expect(start()).rejects.toBeInstanceOf(ConflictException);
      expect(notifications.createInAppNotification).not.toHaveBeenCalled();
    });

    it('tells the caller when the busy phone is their own', async () => {
      busy(null);
      await expect(start()).rejects.toThrow('sur un autre appareil');
      expect(notifications.createInAppNotification).not.toHaveBeenCalled();
    });
  });

  it('rejects a call that belongs to another conversation', async () => {
    repository.findForParticipant.mockResolvedValue({
      ...call,
      status: 'ACCEPTED',
    });
    await expect(
      service.createJoinCredential(
        user,
        '55555555-5555-4555-8555-555555555555',
        call.id,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a non-idempotent concurrent state transition', async () => {
    const recipient = { ...user, sub: call.recipientId };
    repository.transition.mockResolvedValue(false);
    repository.findForParticipant
      .mockResolvedValueOnce(call)
      .mockResolvedValueOnce({ ...call, status: 'REJECTED' });

    await expect(
      service.transition(
        recipient,
        { callId: call.id, conversationId: call.conversationId, kind: 'VIDEO' },
        'ACCEPTED',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses disabled users even with a valid JWT payload', async () => {
    repository.isUserActive.mockResolvedValue(false);

    await expect(
      service.createJoinCredential(user, call.conversationId, call.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('terminates the active call after the disconnected-user grace period', async () => {
    repository.findActiveForUser.mockResolvedValue({
      ...call,
      status: 'ACCEPTED',
    });
    repository.transition.mockResolvedValue(true);

    const signal = await service.endActiveCallForDisconnectedUser(user.sub);

    expect(repository.transition).toHaveBeenCalledWith({
      id: call.id,
      actorId: user.sub,
      from: ['RINGING', 'ACCEPTED'],
      to: 'ENDED',
    });
    expect(signal).toEqual(
      expect.objectContaining({ callId: call.id, kind: 'VIDEO' }),
    );
  });

  it('stops ringing early only when the caller is the one who left', async () => {
    repository.transition.mockResolvedValue(true);
    repository.findActiveForUser.mockResolvedValue({
      ...call,
      status: 'ACCEPTED',
    });
    await expect(
      service.endActiveCallForDisconnectedUser(call.callerId, true),
    ).resolves.toBeNull();

    repository.findActiveForUser.mockResolvedValue({
      ...call,
      status: 'RINGING',
    });
    await expect(
      service.endActiveCallForDisconnectedUser(call.recipientId, true),
    ).resolves.toBeNull();
    expect(repository.transition).not.toHaveBeenCalled();

    await expect(
      service.endActiveCallForDisconnectedUser(call.callerId, true),
    ).resolves.toEqual(expect.objectContaining({ callId: call.id }));
  });

  it('leaves a missed call to someone whose phone went off while ringing', async () => {
    repository.transition.mockResolvedValue(true);
    repository.findActiveForUser.mockResolvedValue({
      ...call,
      status: 'RINGING',
    });
    await service.endActiveCallForDisconnectedUser(call.recipientId);
    expect(notifications.createInAppNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: call.recipientId,
        type: 'APPEL_MANQUE',
      }),
    );
  });

  it('does nothing when a disconnected user has no active call', async () => {
    repository.findActiveForUser.mockResolvedValue(null);

    await expect(
      service.endActiveCallForDisconnectedUser(user.sub),
    ).resolves.toBeNull();
    expect(repository.transition).not.toHaveBeenCalled();
  });
});
