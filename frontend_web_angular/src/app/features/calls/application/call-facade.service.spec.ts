import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject, of } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { CallFacade } from './call-facade.service';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../core/feedback/app-feedback.service';
import { TabSessionStorageService } from '../../../core/storage/tab-session-storage.service';
import { CallsApiService } from '../data-access/calls-api.service';
import { CallRefusedError, CallsRealtimeService } from '../data-access/calls-realtime.service';
import { CallAudioService } from '../infrastructure/call-audio.service';
import { ConnectionState } from 'livekit-client';

function setup() {
  const ending = new Subject<void>();
  const events = new Subject<any>();
  const currentUser = signal<any>({ id: 'user' });
  const realtime = {
    events$: events,
    connectionVersion: signal(0),
    connect: vi.fn(),
    disconnect: vi.fn(),
    emit: vi.fn().mockResolvedValue({}),
  };
  const audio = { stop: vi.fn(), playIncoming: vi.fn(), playOutgoing: vi.fn() };
  const api = { getActiveCall: vi.fn().mockReturnValue(of(null)), createJoinCredential: vi.fn() };
  const feedback = { error: vi.fn(), info: vi.fn() };
  const tab = new Map<string, string>();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AuthSessionService,
        useValue: { sessionEnding$: ending, currentUser, authVersion: signal(0) },
      },
      { provide: CallsRealtimeService, useValue: realtime },
      { provide: CallsApiService, useValue: api },
      { provide: CallAudioService, useValue: audio },
      { provide: AppFeedbackService, useValue: feedback },
      {
        provide: TabSessionStorageService,
        useValue: {
          remove: (key: string) => tab.delete(key),
          get: (key: string) => tab.get(key) ?? null,
          set: (key: string, value: string) => tab.set(key, value),
        },
      },
    ],
  });
  const facade = TestBed.inject(CallFacade);
  TestBed.tick();
  return { facade, ending, events, currentUser, realtime, audio, api, feedback, tab };
}
const call = { callId: 'call', conversationId: 'conversation', kind: 'AUDIO', phase: 'ACTIVE' };
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

it('stops media immediately on logout even when room disconnection is pending', async () => {
  const { facade, ending, realtime, audio } = setup();
  const track = { stop: vi.fn() };
  const element = { remove: vi.fn() };
  let finish!: () => void;
  const room = {
    removeAllListeners: vi.fn(),
    localParticipant: { trackPublications: new Map([['audio', { track }]]) },
    remoteParticipants: new Map([
      ['peer', { trackPublications: new Map([['audio', { track: { detach: () => [element] } }]]) }],
    ]),
    disconnect: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  };
  (facade as any).callState.set(call);
  (facade as any).room = room;
  ending.next();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(element.remove).toHaveBeenCalledOnce();
  expect(audio.stop).toHaveBeenCalled();
  expect(room.disconnect).toHaveBeenCalledWith(true);
  expect(facade.call()).toBeNull();
  expect(realtime.emit).toHaveBeenCalledWith('call.end', call);
  finish();
  await Promise.resolve();
});

it('clears a ringing call when the authenticated session disappears', () => {
  const { facade, events, currentUser, audio } = setup();
  events.next({ type: 'call.incoming', signal: call });
  expect(facade.call()).not.toBeNull();
  currentUser.set(null);
  TestBed.tick();
  expect(facade.call()).toBeNull();
  expect(audio.stop).toHaveBeenCalled();
  events.next({ type: 'call.incoming', signal: call });
  expect(facade.call()).toBeNull();
});

it('ignores join credentials arriving after logout', async () => {
  const { facade, api, ending } = setup();
  const credential = new Subject<any>();
  api.createJoinCredential.mockReturnValue(credential);
  (facade as any).callState.set(call);
  const pending = (facade as any).connectToRoom(call);
  ending.next();
  credential.next({ serverUrl: 'wss://unused.invalid', token: 'unused' });
  await pending;
  expect((facade as any).room).toBeNull();
  expect(facade.call()).toBeNull();
});

it('hangs up at once without network and tells the server once it is back', async () => {
  const { facade, realtime } = setup();
  (facade as any).callState.set(call);
  realtime.emit.mockRejectedValueOnce(new Error('offline'));
  await facade.end();
  expect(facade.call()).toBeNull();
  realtime.emit.mockClear();
  await (facade as any).sendEnd((facade as any).unsentEnd);
  expect(realtime.emit).toHaveBeenCalledWith('call.end', call);
  expect((facade as any).unsentEnd).toBeNull();
});

it('joins the same call again after a long network loss', async () => {
  const { facade, api } = setup();
  (facade as any).callState.set(call);
  api.getActiveCall.mockReturnValue(of(call));
  const join = vi.spyOn(facade as any, 'connectToRoom').mockResolvedValue(undefined);
  await (facade as any).recoverCall();
  expect(join).toHaveBeenCalledOnce();
  expect(facade.call()).not.toBeNull();
});

it('closes the window when the other side ended the call during the loss', async () => {
  const { facade, api } = setup();
  (facade as any).callState.set(call);
  api.getActiveCall.mockReturnValue(of(null));
  await (facade as any).recoverCall();
  expect(facade.call()).toBeNull();
});

it('tries again instead of hanging up on both when the first connection fails', async () => {
  const { facade, api, realtime } = setup();
  (facade as any).callState.set({ ...call, phase: 'OUTGOING' });
  api.getActiveCall.mockReturnValue(of(call));
  const join = vi
    .spyOn(facade as any, 'connectToRoom')
    .mockRejectedValueOnce(new Error('weak network'))
    .mockResolvedValue(undefined);
  await (facade as any).joinRoom();
  expect(join).toHaveBeenCalledTimes(2);
  expect(realtime.emit).not.toHaveBeenCalled();
  expect(facade.call()).not.toBeNull();
});

const ringing = { ...call, phase: 'INCOMING', status: 'RINGING', direction: 'INCOMING' };
const join = (facade: CallFacade) =>
  vi.spyOn(facade as any, 'connectToRoom').mockResolvedValue(undefined);

it('keeps the call just picked up when an older answer from the server comes late', async () => {
  const { facade, events, api, realtime } = setup();
  const late = new Subject<any>();
  api.getActiveCall.mockReturnValue(late);
  events.next({ type: 'call.incoming', signal: ringing });
  const connect = join(facade);
  const resync = (facade as any).resynchronizeCall();
  await facade.accept();
  late.next(null);
  await resync;
  expect(realtime.emit).toHaveBeenCalledWith('call.accept', expect.anything());
  expect(connect).toHaveBeenCalledOnce();
  expect(facade.call()?.phase).toBe('CONNECTING');
});

it('joins when the server heard the answer but its reply got lost', async () => {
  const { facade, events, api, realtime, feedback } = setup();
  events.next({ type: 'call.incoming', signal: ringing });
  realtime.emit.mockRejectedValueOnce(new Error('timeout'));
  api.getActiveCall.mockReturnValue(of({ ...ringing, status: 'ACCEPTED' }));
  const connect = join(facade);
  await facade.accept();
  expect(connect).toHaveBeenCalledOnce();
  expect(feedback.error).not.toHaveBeenCalled();
});

it('rings again and says so when picking up never reached the server', async () => {
  const { facade, events, api, realtime, audio, feedback } = setup();
  events.next({ type: 'call.incoming', signal: ringing });
  realtime.emit.mockRejectedValueOnce(new Error('timeout'));
  api.getActiveCall.mockReturnValue(of(ringing));
  audio.playIncoming.mockClear();
  await facade.accept();
  expect(facade.call()?.phase).toBe('INCOMING');
  expect(audio.playIncoming).toHaveBeenCalledOnce();
  expect(feedback.error).toHaveBeenCalledOnce();
});

it('closes the window of a call picked up on another device', async () => {
  const { facade, events, api, feedback } = setup();
  events.next({ type: 'call.incoming', signal: ringing });
  api.getActiveCall.mockReturnValue(of({ ...ringing, status: 'ACCEPTED' }));
  await (facade as any).resynchronizeCall();
  expect(facade.call()).toBeNull();
  expect(feedback.info).toHaveBeenCalledWith('Appel pris sur un autre appareil.');
});

it('shows the call at once and hangs up a ring started after the caller gave up', async () => {
  const { facade, realtime, audio } = setup();
  let confirm!: (value: unknown) => void;
  realtime.emit.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  const starting = facade.start('conversation', 'VOICE', 'Awa', null);
  expect(facade.call()?.phase).toBe('DIALING');
  const { callId } = facade.call()!;
  await facade.end();
  realtime.emit.mockClear();
  confirm({ callId });
  await starting;
  expect(facade.call()).toBeNull();
  expect(audio.playOutgoing).not.toHaveBeenCalled();
  expect(realtime.emit).toHaveBeenCalledWith('call.end', expect.objectContaining({ callId }));
});

it('says when nobody can hear the ring, then rings once they are back', async () => {
  const { facade, events, realtime, audio } = setup();
  realtime.emit.mockImplementation((_: string, value: object) =>
    Promise.resolve({ ...value, recipientOnline: false }),
  );
  await facade.start('conversation', 'VOICE', 'Awa', null);
  expect(facade.lineStatus()?.text).toContain("Awa n'est pas en ligne");
  expect(audio.playOutgoing).not.toHaveBeenCalled();
  events.next({ type: 'call.ringing', signal: facade.call()! });
  expect(facade.lineStatus()).toBeNull();
  expect(audio.playOutgoing).toHaveBeenCalledOnce();
});

it('answers the other person when both called each other at the same moment', async () => {
  const { facade, realtime, api, feedback } = setup();
  realtime.emit.mockRejectedValueOnce(
    new CallRefusedError('Un des participants est déjà en appel.'),
  );
  api.getActiveCall.mockReturnValue(of({ ...ringing, callId: 'theirs' }));
  await facade.start('conversation', 'VOICE', 'Awa', null);
  expect(facade.call()).toMatchObject({ callId: 'theirs', phase: 'INCOMING' });
  expect(feedback.error).not.toHaveBeenCalled();
});

it('leaves a call placed from another tab where it is', async () => {
  const { facade, api } = setup();
  api.getActiveCall.mockReturnValue(of({ ...ringing, direction: 'OUTGOING' }));
  await (facade as any).resynchronizeCall();
  expect(facade.call()).toBeNull();
});

it('refuses the call when the person signs out while it rings', () => {
  const { events, ending, realtime } = setup();
  events.next({ type: 'call.incoming', signal: ringing });
  ending.next();
  expect(realtime.emit).toHaveBeenCalledWith('call.reject', expect.anything());
});

it('rings outside the consultation page and stays silent inside it', () => {
  const { facade, events, audio } = setup();
  const signal = { ...ringing, embeddedTeleconsultation: true };
  events.next({ type: 'call.incoming', signal });
  expect(facade.isEmbeddedVideoSession()).toBe(false);
  expect(audio.playIncoming).toHaveBeenCalledOnce();
  facade.teleconsultationOpen.set(true);
  expect(facade.isEmbeddedVideoSession()).toBe(true);
});

it('keeps the microphone muted through a reload', async () => {
  const { facade, api, tab } = setup();
  tab.set('jokko.activeCallOwner', call.callId);
  tab.set('jokko.activeCallMedia', JSON.stringify({ muted: true, camera: false }));
  api.getActiveCall.mockReturnValue(of({ ...ringing, status: 'ACCEPTED' }));
  const connect = join(facade);
  await (facade as any).resynchronizeCall();
  expect(connect).toHaveBeenCalledOnce();
  expect(facade.isMuted()).toBe(true);
  expect(facade.isCameraEnabled()).toBe(false);
});

it('hangs up when the other person never comes back', async () => {
  vi.useFakeTimers();
  const { facade, realtime, feedback } = setup();
  const room = {
    remoteParticipants: new Map(),
    localParticipant: { trackPublications: new Map() },
    removeAllListeners: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
  (facade as any).callState.set({ ...call, counterpartName: 'Awa' });
  (facade as any).room = room;
  (facade as any).awaitCounterpart(room, 'COUNTERPART_DISCONNECTED');
  expect(facade.lineStatus()?.text).toBe('Awa a perdu la connexion, on patiente…');
  await vi.advanceTimersByTimeAsync(45_000);
  expect(facade.call()).toBeNull();
  expect(realtime.emit).toHaveBeenCalledWith('call.end', expect.anything());
  expect(feedback.info).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

const talking = (facade: CallFacade, counterpart: object, microphone = vi.fn()) => {
  const room = {
    remoteParticipants: new Map([['them', counterpart]]),
    localParticipant: { trackPublications: new Map(), setMicrophoneEnabled: microphone },
    removeAllListeners: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
  (facade as any).callState.set({ ...call, kind: 'VOICE', counterpartName: 'Awa' });
  (facade as any).room = room;
  return room;
};

it('keeps saying that nobody hears a blocked microphone until it works', async () => {
  const { facade, feedback } = setup();
  const microphone = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
    .mockResolvedValue(undefined);
  const room = talking(facade, { isMicrophoneEnabled: true }, microphone);
  await (facade as any).enableInitialMedia(room, 'VOICE');
  expect(facade.isMuted()).toBe(true);
  expect(facade.lineStatus()).toMatchObject({ icon: 'mic-off' });
  expect(facade.lineStatus()?.text).toContain('on ne vous entend pas');
  expect(feedback.error).toHaveBeenCalledWith(expect.stringContaining('sans micro'));
  await facade.toggleMute();
  expect(facade.isMuted()).toBe(false);
  expect(facade.lineStatus()).toBeNull();
});

it('tells when the other microphone is off, but not while it is opening', () => {
  vi.useFakeTimers();
  const { facade } = setup();
  const counterpart = { isMicrophoneEnabled: false };
  const room = talking(facade, counterpart);
  const follow = () => (facade as any).followCounterpartMicrophone(room);
  follow();
  expect(facade.lineStatus()).toBeNull();
  vi.advanceTimersByTime(3_000);
  expect(facade.lineStatus()?.text).toBe('Awa a coupé son micro');
  counterpart.isMicrophoneEnabled = true;
  follow();
  expect(facade.lineStatus()).toBeNull();
  vi.useRealTimers();
});

const NETWORK_REFUSAL = new Error('publication of local track timed out, no response from server');

it('opens the microphone again by itself when the network refused it', async () => {
  vi.useFakeTimers();
  const { facade, feedback } = setup();
  const microphone = vi.fn().mockRejectedValueOnce(NETWORK_REFUSAL).mockResolvedValue(undefined);
  const room = talking(facade, { isMicrophoneEnabled: true }, microphone);
  await (facade as any).enableInitialMedia(room, 'VOICE');
  // Never shown as a choice of the person: it would stay off after the next reconnection.
  expect(facade.isMuted()).toBe(false);
  expect(facade.lineStatus()).toMatchObject({ icon: 'mic-off' });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(microphone).toHaveBeenCalledTimes(2);
  expect(facade.lineStatus()).toBeNull();
  expect(feedback.error).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it('leaves the microphone off when the person turned it off between two tries', async () => {
  vi.useFakeTimers();
  const { facade } = setup();
  const microphone = vi.fn().mockRejectedValueOnce(NETWORK_REFUSAL).mockResolvedValue(undefined);
  const room = talking(facade, { isMicrophoneEnabled: true }, microphone);
  await (facade as any).enableInitialMedia(room, 'VOICE');
  await facade.toggleMute();
  microphone.mockClear();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(microphone).not.toHaveBeenCalled();
  expect(facade.isMuted()).toBe(true);
  expect(facade.lineStatus()).toBeNull();
  vi.useRealTimers();
});

it('hands the microphone back to the person when the network keeps refusing it', async () => {
  vi.useFakeTimers();
  const { facade, feedback } = setup();
  const microphone = vi.fn().mockRejectedValue(NETWORK_REFUSAL);
  const room = talking(facade, { isMicrophoneEnabled: true }, microphone);
  await (facade as any).enableInitialMedia(room, 'VOICE');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(microphone).toHaveBeenCalledTimes(5);
  expect(facade.isMuted()).toBe(true);
  expect(feedback.error).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

it('joins again when the line drops while it is opening', async () => {
  vi.useFakeTimers();
  const { facade, api } = setup();
  (facade as any).callState.set({ ...call, kind: 'VOICE', phase: 'CONNECTING' });
  api.getActiveCall.mockReturnValue(of(call));
  api.createJoinCredential.mockReturnValue(of({ serverUrl: 'wss://unused.invalid', token: 'x' }));
  vi.spyOn(facade as any, 'refreshMediaDevices').mockResolvedValue(undefined);
  const line = (state: ConnectionState) => ({
    state,
    on: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    removeAllListeners: vi.fn(),
    remoteParticipants: new Map(),
    localParticipant: {
      trackPublications: new Map(),
      setMicrophoneEnabled: vi.fn().mockResolvedValue(undefined),
    },
  });
  const dropped = line(ConnectionState.Disconnected);
  const good = line(ConnectionState.Connected);
  vi.spyOn(facade as any, 'createRoom')
    .mockReturnValueOnce(dropped)
    .mockReturnValue(good);
  const joining = (facade as any).joinRoom();
  await vi.advanceTimersByTimeAsync(5_000);
  await joining;
  expect(dropped.disconnect).toHaveBeenCalled();
  expect(good.connect).toHaveBeenCalledOnce();
  expect(facade.call()?.phase).toBe('ACTIVE');
  vi.useRealTimers();
});

it('lets LiveKit repair the line often, then gives up so that the call joins afresh', () => {
  const { facade } = setup();
  const policy = (facade as any).createRoom().options.reconnectPolicy;
  const delay = (retryCount: number, elapsedMs: number) =>
    policy.nextRetryDelayInMs({ retryCount, elapsedMs });
  expect(delay(0, 0)).toBe(0);
  expect(delay(9, 15_000)).toBeLessThanOrEqual(2_000);
  expect(delay(12, 21_000)).toBeNull();
});

it('takes the microphone back when the person returns to the page', async () => {
  vi.useFakeTimers();
  const { facade, feedback } = setup();
  const microphone = vi.fn().mockResolvedValue(undefined);
  const room = talking(facade, { isMicrophoneEnabled: true }, microphone);
  Object.assign(room.localParticipant, { unpublishTrack: vi.fn().mockResolvedValue(undefined) });
  let ended!: () => void;
  const track = {
    on: (_: string, listener: () => void) => (ended = listener),
    mediaStreamTrack: { readyState: 'ended' },
  };
  (facade as any).observeLocalTrackEnd(room, track, 'audio');
  ended();
  // LiveKit is given the time to open it again before anything is said.
  expect(feedback.error).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(facade.lineStatus()?.text).toContain('micro est bloqué');
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(microphone).toHaveBeenCalledWith(true, expect.anything());
  expect(facade.isMuted()).toBe(false);
  expect(facade.lineStatus()).toBeNull();
  vi.useRealTimers();
});

it('says nothing when LiveKit opened another microphone by itself', async () => {
  vi.useFakeTimers();
  const { facade, feedback } = setup();
  const room = talking(facade, { isMicrophoneEnabled: true });
  let ended!: () => void;
  const track = {
    on: (_: string, listener: () => void) => (ended = listener),
    mediaStreamTrack: { readyState: 'ended' },
  };
  (facade as any).observeLocalTrackEnd(room, track, 'audio');
  ended();
  track.mediaStreamTrack.readyState = 'live';
  await vi.advanceTimersByTimeAsync(5_000);
  expect(feedback.error).not.toHaveBeenCalled();
  expect(facade.isMuted()).toBe(false);
  vi.useRealTimers();
});
