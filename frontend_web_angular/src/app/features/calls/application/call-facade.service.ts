import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, fromEvent } from 'rxjs';
import {
  ConnectionQuality,
  ConnectionState,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  LogLevel,
  VideoPresets,
  setLogLevel,
  type LocalTrack,
  type LocalVideoTrack,
  type RemoteTrack,
} from 'livekit-client';
import { CallsApiService } from '../data-access/calls-api.service';
import { CallRefusedError, CallsRealtimeService } from '../data-access/calls-realtime.service';
import type { ActiveCall, CallKind, CallNetworkState, CallSignal } from '../domain/call.models';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../core/feedback/app-feedback.service';
import { getHttpErrorMessage } from '../../../core/http/api-response.utils';
import { CallAudioService } from '../infrastructure/call-audio.service';
import { TabSessionStorageService } from '../../../core/storage/tab-session-storage.service';

@Injectable({ providedIn: 'root' })
export class CallFacade {
  private static readonly OWNER_CALL_KEY = 'jokko.activeCallOwner';
  private static readonly STARTED_AT_KEY = 'jokko.activeCallStartedAt';
  private static readonly MEDIA_KEY = 'jokko.activeCallMedia';
  /** How long a lost connection is retried before the call is given up. */
  private static readonly RECOVERY_MS = 45_000;
  /** The first part of it: LiveKit repairs its own line, without cutting anything. */
  private static readonly RESUME_MS = 20_000;
  private static readonly RETRY_MS = 2_000;
  private static readonly MEDIA_TRIES = 5;
  /** What the browser answers when the device is the problem, not the network. */
  private static readonly DEVICE_ERRORS = [
    'NotAllowedError',
    'PermissionDeniedError',
    'SecurityError',
    'NotFoundError',
    'NotReadableError',
    'OverconstrainedError',
    'AbortError',
    'TypeError',
  ];
  /** Hanging up looks like a lost connection until the server says otherwise. */
  private static readonly LEFT_MS = 1_500;
  /** A microphone takes a moment to open at the start of a call. */
  private static readonly MICROPHONE_OPENING_MS = 3_000;
  private static readonly VOICE_CAPTURE = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
  };
  private readonly api = inject(CallsApiService);
  private readonly realtime = inject(CallsRealtimeService);
  private readonly auth = inject(AuthSessionService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly callAudio = inject(CallAudioService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tabStorage = inject(TabSessionStorageService);
  private readonly callState = signal<ActiveCall | null>(null);
  private readonly remoteTrackState = signal<RemoteTrack[]>([]);
  private readonly localVideoTrackState = signal<LocalVideoTrack | null>(null);
  private readonly durationSecondsState = signal(0);
  private room: Room | null = null;
  private joinPromise: Promise<void> | null = null;
  private durationTimer: ReturnType<typeof setInterval> | null = null;
  private absenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly observedLocalTracks = new WeakSet<LocalTrack>();
  private clearing = false;
  private rejoining = false;
  private sessionEnded = false;
  private sessionGeneration = 0;
  /** Hung up without network: the server is told as soon as it is back. */
  private unsentEnd: ActiveCall | null = null;
  readonly call = this.callState.asReadonly();
  readonly remoteTrack = this.remoteTrackState.asReadonly();
  readonly localVideoTrack = this.localVideoTrackState.asReadonly();
  readonly durationSeconds = this.durationSecondsState.asReadonly();
  readonly isMuted = signal(false);
  readonly isCameraEnabled = signal(true);
  readonly isSpeakerEnabled = signal(true);
  readonly isOverlayVisible = signal(true);
  /** The teleconsultation page shows the video itself while it is open. */
  readonly teleconsultationOpen = signal(false);
  readonly isEmbeddedVideoSession = computed(
    () => this.teleconsultationOpen() && !!this.callState()?.embeddedTeleconsultation,
  );
  /** Chosen in the waiting room, before the doctor calls. */
  readonly waitingRoomMedia = signal({ microphone: true, camera: true });
  readonly audioInputDevices = signal<MediaDeviceInfo[]>([]);
  readonly videoInputDevices = signal<MediaDeviceInfo[]>([]);
  readonly selectedAudioInputId = signal<string | null>(null);
  readonly selectedVideoInputId = signal<string | null>(null);
  readonly historyVersion = signal(0);
  readonly lastEndedVideoCall = signal<{
    callId: string;
    conversationId: string;
    endedAt: string;
  } | null>(null);
  readonly networkState = signal<CallNetworkState>('CONNECTED');
  /** Whose connection is too weak for a good call. */
  readonly weakConnection = signal<'SELF' | 'COUNTERPART' | null>(null);
  readonly audioPlaybackBlocked = signal(false);
  /** Refused, missing or taken by another application. */
  private readonly microphoneBlocked = signal(false);
  /** Wanted, but the network has not let it through yet. */
  private readonly microphoneWaiting = signal(false);
  private readonly counterpartMuted = signal(false);
  readonly mutedRemoteTrackIds = signal<ReadonlySet<string>>(new Set());
  readonly isBusy = computed(() => this.callState() !== null);
  /** What is wrong with the line, in words for the person on the call. */
  readonly lineStatus = computed<{ text: string; lost: boolean; icon?: string } | null>(() => {
    const call = this.callState();
    if (!call || call.phase === 'INCOMING' || call.phase === 'DIALING') return null;
    const name = call.counterpartName;
    if (call.phase === 'OUTGOING')
      return call.recipientOnline === false
        ? { lost: false, text: `${name} n'est pas en ligne. L'appel sonnera à son retour.` }
        : null;
    const network = this.networkState();
    if (network === 'COUNTERPART_DISCONNECTED')
      return { lost: true, text: `${name} a perdu la connexion, on patiente…` };
    if (network === 'COUNTERPART_JOINING') return { lost: true, text: `Connexion de ${name}…` };
    if (network !== 'CONNECTED')
      return {
        lost: true,
        text:
          call.phase === 'ACTIVE' ? 'Reconnexion en cours…' : 'Connexion difficile, on réessaie…',
      };
    if (call.phase !== 'ACTIVE') return null;
    if (this.microphoneBlocked())
      return {
        lost: false,
        icon: 'mic-off',
        text: 'Votre micro est bloqué : on ne vous entend pas',
      };
    if (this.microphoneWaiting())
      return {
        lost: false,
        icon: 'mic-off',
        text: "Connexion faible : on ne vous entend pas encore, votre micro s'ouvre…",
      };
    if (this.weakConnection() === 'COUNTERPART')
      return { lost: false, text: `Connexion faible chez ${name}` };
    if (this.weakConnection() === 'SELF')
      return {
        lost: false,
        text:
          call.kind === 'VIDEO' && this.isCameraEnabled()
            ? 'Connexion faible : coupez la caméra pour garder le son'
            : 'Votre connexion est faible',
      };
    return this.counterpartMuted()
      ? { lost: false, icon: 'mic-off', text: `${name} a coupé son micro` }
      : null;
  });

  constructor() {
    setLogLevel(LogLevel.error);
    this.auth.sessionEnding$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.terminateSessionCall();
    });
    fromEvent(document, 'visibilitychange')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.takeMicrophoneBack());
    effect(() => {
      this.auth.authVersion();
      const user = this.auth.currentUser();
      untracked(() => {
        if (user) {
          this.sessionEnded = false;
          this.realtime.connect();
        } else {
          this.terminateSessionCall();
        }
      });
    });
    effect(() => {
      if (this.realtime.connectionVersion() > 0) untracked(() => void this.resynchronizeCall());
    });
    effect(() => {
      const media = { muted: this.isMuted(), camera: this.isCameraEnabled() };
      if (this.callState()) this.tabStorage.set(CallFacade.MEDIA_KEY, JSON.stringify(media));
    });
    this.realtime.events$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ type, signal }) => {
        if (this.sessionEnded || !this.auth.currentUser()) return;
        if (type === 'call.incoming' && !this.callState()) {
          this.open({
            ...signal,
            phase: 'INCOMING',
            counterpartName: signal.callerName,
            counterpartAvatarUrl: signal.callerAvatarUrl,
          });
        } else if (type === 'call.ringing' && this.matches(signal)) {
          if (this.callState()?.recipientOnline !== false) return;
          this.callState.update((call) => (call ? { ...call, recipientOnline: true } : null));
          this.ring();
        } else if (type === 'call.accepted' && this.matches(signal)) {
          this.callAudio.stop();
          void this.joinRoom();
        } else if (
          (type === 'call.rejected' ||
            type === 'call.ended' ||
            type === 'call.missed' ||
            type === 'call.answered-elsewhere') &&
          this.matches(signal)
        ) {
          if (
            type === 'call.ended' &&
            signal.kind === 'VIDEO' &&
            this.callState()?.phase === 'ACTIVE'
          ) {
            this.lastEndedVideoCall.set({
              callId: signal.callId,
              conversationId: signal.conversationId,
              endedAt: signal.occurredAt,
            });
          }
          this.explainEnd(type);
          void this.clear();
        }
      });
  }

  /** Shows a call, with the sound and the devices that go with it. */
  private open(call: ActiveCall): void {
    this.callState.set(call);
    this.isOverlayVisible.set(true);
    if (call.embeddedTeleconsultation) {
      this.isMuted.set(!this.waitingRoomMedia().microphone);
      this.isCameraEnabled.set(this.waitingRoomMedia().camera);
    }
    this.ring();
  }

  private ring(): void {
    const call = this.callState();
    // The teleconsultation page answers by itself: nothing to ring for.
    if (!call || this.isEmbeddedVideoSession()) return;
    if (call.phase === 'INCOMING') this.callAudio.playIncoming();
    else if (call.phase === 'OUTGOING' && call.recipientOnline !== false)
      this.callAudio.playOutgoing();
  }

  /** The window closes by itself: say why. */
  private explainEnd(type: string): void {
    const call = this.callState();
    if (type === 'call.answered-elsewhere') this.feedback.info('Appel pris sur un autre appareil.');
    else if (!call || call.phase === 'INCOMING') return;
    else if (type === 'call.rejected') this.feedback.info('Appel refusé.');
    else if (type === 'call.ended')
      this.feedback.info(
        call.phase === 'OUTGOING'
          ? `${call.counterpartName} n'a pas répondu.`
          : "L'appel est terminé.",
      );
  }

  private terminateSessionCall(): void {
    this.sessionEnded = true;
    this.sessionGeneration += 1;
    const call = this.callState();
    // The counterpart must hear about it before the socket closes.
    const ending = call
      ? this.realtime.emit(call.phase === 'INCOMING' ? 'call.reject' : 'call.end', call)
      : undefined;
    void this.clear();
    this.realtime.disconnect(ending);
  }

  async start(
    conversationId: string,
    kind: CallKind,
    counterpartName: string,
    counterpartAvatarUrl: string | null,
  ): Promise<void> {
    if (this.isBusy() || this.sessionEnded || !this.auth.currentUser()) return;
    const generation = this.sessionGeneration;
    const call: ActiveCall = {
      callId: crypto.randomUUID(),
      conversationId,
      kind,
      callerId: '',
      recipientId: '',
      callerName: '',
      callerAvatarUrl: null,
      occurredAt: new Date().toISOString(),
      embeddedTeleconsultation: kind === 'VIDEO' && this.teleconsultationOpen(),
      phase: 'DIALING',
      counterpartName,
      counterpartAvatarUrl,
    };
    // Shown at once: on a slow network, a button that does nothing is pressed twice.
    this.rememberOwnedCall(call.callId);
    this.open(call);
    try {
      const confirmed = await this.realtime.emit('call.initiate', call);
      if (generation !== this.sessionGeneration) return;
      if (!this.matches(call)) {
        // Hung up before the server answered: the other phone may be ringing.
        await this.sendEnd(call);
        return;
      }
      if (this.callState()?.phase !== 'DIALING') return;
      this.callState.set({ ...call, ...confirmed, phase: 'OUTGOING' });
      this.ring();
    } catch (error) {
      if (generation !== this.sessionGeneration) return;
      const refused = error instanceof CallRefusedError;
      // Without an answer, the other phone may be ringing all the same.
      if (!refused) await this.sendEnd(call);
      if (!this.matches(call)) return;
      await this.clear();
      // Both called each other at the same moment: theirs came first, answer it.
      if (refused) await this.resynchronizeCall();
      if (this.callState()) return;
      this.feedback.error(
        refused ? error.message : 'Connexion trop faible pour appeler. Réessayez dans un instant.',
      );
    }
  }

  async accept(): Promise<void> {
    const call = this.callState();
    if (call?.phase !== 'INCOMING') return;
    const generation = this.sessionGeneration;
    const isCurrent = () => generation === this.sessionGeneration && this.matches(call);
    // Shown and owned before the server answers: a slow network must neither look
    // like a dead button nor pass for an answer given on another device.
    this.callAudio.stop();
    this.rememberOwnedCall(call.callId);
    this.callState.set({ ...call, phase: 'CONNECTING' });
    try {
      await this.realtime.emit('call.accept', call);
      if (isCurrent()) await this.joinRoom();
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof CallRefusedError) {
        this.explainEnd('call.ended');
        await this.clear();
        return;
      }
      // No answer: the server knows whether it heard this one.
      this.callState.set(call);
      await this.resynchronizeCall();
      if (!isCurrent() || this.callState()?.phase !== 'INCOMING') return;
      this.ring();
      this.feedback.error('Connexion trop faible pour décrocher. Réessayez dans un instant.');
    }
  }

  minimizeOverlay(): void {
    this.isOverlayVisible.set(false);
  }
  showOverlay(): void {
    if (this.callState()) this.isOverlayVisible.set(true);
  }

  async reject(): Promise<void> {
    const call = this.callState();
    if (!call) return;
    const cleared = this.clear();
    try {
      await this.realtime.emit('call.reject', call);
    } catch (error) {
      this.unsentEnd = error instanceof CallRefusedError ? null : call;
    }
    await cleared;
  }

  async end(): Promise<void> {
    const call = this.callState();
    if (!call) return;
    // Hanging up always works at once, even without network.
    const cleared = this.clear();
    await this.sendEnd(call);
    await cleared;
  }

  private async sendEnd(call: ActiveCall): Promise<void> {
    try {
      const ended = await this.realtime.emit('call.end', call);
      if (this.unsentEnd?.callId === call.callId) this.unsentEnd = null;
      if (call.kind === 'VIDEO' && call.phase === 'ACTIVE') {
        this.lastEndedVideoCall.set({
          callId: call.callId,
          conversationId: call.conversationId,
          endedAt: ended.occurredAt,
        });
      }
    } catch (error) {
      // A refusal means the call is already over.
      this.unsentEnd = error instanceof CallRefusedError ? null : call;
    }
  }

  async toggleMute(): Promise<void> {
    const room = this.room;
    const enable = this.isMuted();
    if (!room) {
      // Chosen before the line opens: applied as soon as it does.
      if (this.callState()) this.isMuted.set(!enable);
      return;
    }
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(
        enable,
        CallFacade.VOICE_CAPTURE,
      );
      if (enable && publication?.audioTrack) {
        this.observeLocalTrackEnd(room, publication.audioTrack, 'audio');
      }
      this.isMuted.set(!enable);
      this.microphoneWaiting.set(false);
      if (enable) this.microphoneBlocked.set(false);
    } catch (error) {
      this.microphoneBlocked.set(true);
      this.feedback.error(this.mediaDeviceErrorMessage(error, 'micro'));
    }
  }

  async toggleCamera(): Promise<void> {
    if (this.callState()?.kind !== 'VIDEO') return;
    const room = this.room;
    const enable = !this.isCameraEnabled();
    if (!room) {
      this.isCameraEnabled.set(enable);
      return;
    }
    try {
      const publication = await room.localParticipant.setCameraEnabled(enable);
      if (enable && publication?.videoTrack) {
        this.observeLocalTrackEnd(room, publication.videoTrack, 'video');
        this.localVideoTrackState.set(publication.videoTrack);
      }
      this.isCameraEnabled.set(enable);
    } catch (error) {
      this.feedback.error(this.mediaDeviceErrorMessage(error, 'caméra'));
    }
  }

  toggleSpeaker(): void {
    this.isSpeakerEnabled.update((enabled) => !enabled);
  }

  async selectAudioInput(deviceId: string): Promise<void> {
    if (!this.room) return;
    try {
      const switched = await this.room.switchActiveDevice('audioinput', deviceId, true);
      if (!switched) throw new Error('Microphone indisponible.');
      this.selectedAudioInputId.set(deviceId);
    } catch {
      this.feedback.error("Impossible d'utiliser ce microphone.");
    }
  }

  async selectVideoInput(deviceId: string): Promise<void> {
    if (!this.room || this.callState()?.kind !== 'VIDEO') return;
    try {
      const switched = await this.room.switchActiveDevice('videoinput', deviceId, true);
      if (!switched) throw new Error('Camera indisponible.');
      this.selectedVideoInputId.set(deviceId);
    } catch {
      this.feedback.error("Impossible d'utiliser cette caméra.");
    }
  }

  async enableRemoteAudio(): Promise<void> {
    await this.room?.startAudio();
    this.audioPlaybackBlocked.set(false);
  }

  private async joinRoom(): Promise<void> {
    const call = this.callState();
    if (!call || call.phase === 'ACTIVE') return;
    if (this.joinPromise) return this.joinPromise;
    this.callState.update((value) => (value ? { ...value, phase: 'CONNECTING' } : null));
    this.joinPromise = this.connectToRoom(call);
    let failed = false;
    try {
      await this.joinPromise;
    } catch {
      // A weak network often misses the first try: that must not hang up on both.
      failed = true;
    } finally {
      this.joinPromise = null;
    }
    if (failed) await this.recoverCall();
  }

  /**
   * The media connection is gone for good (long network loss): join the same
   * call again while the server still holds it, then give up and say so.
   */
  private async recoverCall(): Promise<void> {
    const call = this.callState();
    const lost = this.room;
    if (!call || this.rejoining || this.joinPromise) return;
    this.rejoining = true;
    this.room = null;
    this.remoteTrackState.set([]);
    this.localVideoTrackState.set(null);
    this.weakConnection.set(null);
    this.microphoneWaiting.set(false);
    this.networkState.set('RECONNECTING');
    if (lost) void this.destroyRoom(lost);
    const isSameCall = () => !this.sessionEnded && this.callState()?.callId === call.callId;
    // Through a lost room, LiveKit has already been trying for a while.
    const deadline = Date.now() + CallFacade.RECOVERY_MS - (lost ? CallFacade.RESUME_MS : 0);
    let reason = "Connexion perdue : l'appel est terminé.";
    try {
      while (isSameCall() && Date.now() < deadline) {
        try {
          const active = await firstValueFrom(this.api.getActiveCall());
          if (!isSameCall()) return;
          if (active?.callId !== call.callId) {
            this.feedback.info("L'appel est terminé.");
            await this.clear();
            return;
          }
          await this.connectToRoom(call);
          return;
        } catch (error) {
          // The server said no: trying again would not change the answer.
          if (error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500) {
            reason = getHttpErrorMessage(error, reason);
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, CallFacade.RETRY_MS));
        }
      }
      if (!isSameCall()) return;
      this.feedback.error(reason);
      await this.clear();
      await this.sendEnd(call);
    } finally {
      this.rejoining = false;
    }
  }

  private async connectToRoom(call: ActiveCall): Promise<void> {
    const generation = this.sessionGeneration;
    const isCurrent = () =>
      !this.sessionEnded &&
      generation === this.sessionGeneration &&
      this.callState()?.callId === call.callId;
    const credential = await firstValueFrom(
      this.api.createJoinCredential(call.conversationId, call.callId),
    );
    if (!isCurrent()) return;
    const room = this.createRoom();
    this.room = room;
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Audio || track.kind === Track.Kind.Video) {
        this.remoteTrackState.update((tracks) => [
          ...tracks.filter((item) => item.sid !== track.sid),
          track,
        ]);
      }
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach().forEach((element) => element.remove());
      this.remoteTrackState.update((tracks) => tracks.filter((item) => item.sid !== track.sid));
    });
    room.on(RoomEvent.TrackMuted, (publication) => {
      if (publication.trackSid) {
        this.mutedRemoteTrackIds.update((ids) => new Set(ids).add(publication.trackSid));
      }
    });
    room.on(RoomEvent.TrackUnmuted, (publication) => {
      if (publication.trackSid) {
        this.mutedRemoteTrackIds.update((ids) => {
          const next = new Set(ids);
          next.delete(publication.trackSid);
          return next;
        });
      }
    });
    for (const event of [
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.ParticipantConnected,
    ] as const)
      room.on(event, () => this.followCounterpartMicrophone(room));
    room.on(RoomEvent.SignalReconnecting, () => this.networkState.set('SIGNAL_RECONNECTING'));
    room.on(RoomEvent.Reconnecting, () => this.networkState.set('RECONNECTING'));
    room.on(RoomEvent.Reconnected, () => {
      this.networkState.set('CONNECTED');
      if (!room.remoteParticipants.size) this.awaitCounterpart(room, 'COUNTERPART_DISCONNECTED');
      void this.resynchronizeCall();
    });
    room.on(RoomEvent.ParticipantDisconnected, () => {
      setTimeout(() => {
        if (this.room !== room || room.remoteParticipants.size) return;
        if (this.networkState() === 'CONNECTED')
          this.awaitCounterpart(room, 'COUNTERPART_DISCONNECTED');
      }, CallFacade.LEFT_MS);
    });
    room.on(RoomEvent.ParticipantConnected, () => this.networkState.set('CONNECTED'));
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      this.audioPlaybackBlocked.set(!room.canPlaybackAudio);
    });
    room.on(RoomEvent.MediaDevicesChanged, () => void this.refreshMediaDevices());
    room.on(RoomEvent.ActiveDeviceChanged, (kind, deviceId) => {
      if (kind === 'audioinput') this.selectedAudioInputId.set(deviceId);
      if (kind === 'videoinput') this.selectedVideoInputId.set(deviceId);
    });
    room.on(RoomEvent.MediaDevicesError, () => {
      this.feedback.error("Un périphérique audio ou vidéo n'est plus disponible.");
      void this.refreshMediaDevices();
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      const who = participant.isLocal ? 'SELF' : 'COUNTERPART';
      if (quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) {
        if (this.weakConnection() !== 'SELF') this.weakConnection.set(who);
      } else if (this.weakConnection() === who) this.weakConnection.set(null);
    });
    room.on(RoomEvent.Disconnected, (reason) => {
      if (this.clearing || this.room !== room) return;
      if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
        this.feedback.info('Appel pris sur un autre appareil.');
        void this.clear();
      } else void this.recoverCall();
    });
    try {
      await room.connect(credential.serverUrl, credential.token);
    } catch (error) {
      await this.destroyRoom(room);
      if (this.room === room) this.room = null;
      throw error;
    }
    if (!isCurrent()) {
      await this.destroyRoom(room);
      return;
    }
    if (room.remoteParticipants.size) this.networkState.set('CONNECTED');
    else this.awaitCounterpart(room, 'COUNTERPART_JOINING');
    this.followCounterpartMicrophone(room);
    await this.enableInitialMedia(room, call.kind);
    if (!isCurrent()) {
      await this.destroyRoom(room);
      return;
    }
    await this.refreshMediaDevices();
    if (!isCurrent()) return;
    if (room.state === ConnectionState.Disconnected) {
      // Lost while it was opening: the caller of this method tries again.
      await this.destroyRoom(room);
      if (this.room === room) this.room = null;
      throw new Error('The line dropped while it was opening.');
    }
    this.callState.update((value) => (value ? { ...value, phase: 'ACTIVE' } : null));
    this.startDurationTimer();
  }

  private createRoom(): Room {
    return new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        facingMode: 'user',
        resolution: VideoPresets.h720.resolution,
      },
      publishDefaults: {
        videoEncoding: VideoPresets.h720.encoding,
      },
      // By default LiveKit waits up to 8 s between two tries: too long for a call. The
      // call joins afresh only once this gives up, since two connections of the same
      // person evict each other.
      reconnectPolicy: {
        nextRetryDelayInMs: ({ retryCount, elapsedMs }) =>
          elapsedMs > CallFacade.RESUME_MS ? null : Math.min(retryCount * 300, CallFacade.RETRY_MS),
      },
    });
  }

  private matches(signal: Pick<CallSignal, 'callId'>): boolean {
    return this.callState()?.callId === signal.callId;
  }

  /**
   * The server ends the call of someone who left, except when they still have the
   * site open elsewhere: nobody should be left waiting in front of the screen.
   */
  private awaitCounterpart(
    room: Room,
    state: 'COUNTERPART_JOINING' | 'COUNTERPART_DISCONNECTED',
  ): void {
    this.networkState.set(state);
    if (this.absenceTimer) clearTimeout(this.absenceTimer);
    this.absenceTimer = setTimeout(() => {
      const call = this.callState();
      if (!call || this.room !== room || room.remoteParticipants.size) return;
      this.feedback.info(`${call.counterpartName} n'est plus en ligne : l'appel est terminé.`);
      void this.end();
    }, CallFacade.RECOVERY_MS);
  }

  /** Saves both people from saying "allô ?" to a microphone that is off. */
  private followCounterpartMicrophone(room: Room): void {
    const isMuted = () => {
      const [counterpart] = room.remoteParticipants.values();
      return !!counterpart && !counterpart.isMicrophoneEnabled;
    };
    if (!isMuted()) {
      this.counterpartMuted.set(false);
      return;
    }
    setTimeout(() => {
      if (this.room === room) this.counterpartMuted.set(isMuted());
    }, CallFacade.MICROPHONE_OPENING_MS);
  }

  private async enableInitialMedia(room: Room, kind: CallKind): Promise<void> {
    await this.publishMicrophone(room);
    if (kind === 'VIDEO') await this.publishCamera(room);
  }

  private async publishMicrophone(room: Room, tries = 1): Promise<void> {
    if (this.room !== room || this.sessionEnded || this.isMuted()) return;
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(
        true,
        CallFacade.VOICE_CAPTURE,
      );
      if (publication?.audioTrack) {
        this.observeLocalTrackEnd(room, publication.audioTrack, 'audio');
      }
      if (this.room !== room) return;
      this.microphoneWaiting.set(false);
      this.microphoneBlocked.set(false);
    } catch (error) {
      if (this.room !== room || this.sessionEnded) return;
      if (this.refusedByNetwork(error, tries)) {
        this.microphoneWaiting.set(!this.isMuted());
        setTimeout(() => void this.publishMicrophone(room, tries + 1), CallFacade.RETRY_MS);
        return;
      }
      this.isMuted.set(true);
      this.microphoneWaiting.set(false);
      this.microphoneBlocked.set(true);
      this.feedback.error(this.mediaDeviceErrorMessage(error, 'micro'));
    }
  }

  /** A phone call or another application may have taken it, or the person has just allowed it. */
  private takeMicrophoneBack(): void {
    if (document.hidden || !this.room || !this.microphoneBlocked()) return;
    this.isMuted.set(false);
    void this.publishMicrophone(this.room);
  }

  private async publishCamera(room: Room, tries = 1): Promise<void> {
    if (this.room !== room || this.sessionEnded || !this.isCameraEnabled()) return;
    try {
      const publication = await room.localParticipant.setCameraEnabled(true);
      if (this.room !== room) return;
      if (publication?.videoTrack) {
        this.observeLocalTrackEnd(room, publication.videoTrack, 'video');
        this.localVideoTrackState.set(publication.videoTrack);
      }
    } catch (error) {
      if (this.room !== room || this.sessionEnded) return;
      if (this.refusedByNetwork(error, tries)) {
        setTimeout(() => void this.publishCamera(room, tries + 1), CallFacade.RETRY_MS);
        return;
      }
      this.localVideoTrackState.set(null);
      this.isCameraEnabled.set(false);
      this.feedback.error(
        this.mediaDeviceErrorMessage(
          error,
          this.microphoneBlocked() ? 'micro ni caméra' : 'caméra',
        ),
      );
    }
  }

  /** The person can solve a device problem; a network problem is tried again behind the call. */
  private refusedByNetwork(error: unknown, tries: number): boolean {
    const name = error instanceof Error || error instanceof DOMException ? error.name : '';
    return tries < CallFacade.MEDIA_TRIES && !CallFacade.DEVICE_ERRORS.includes(name);
  }

  private mediaDeviceErrorMessage(
    error: unknown,
    device: 'micro' | 'caméra' | 'micro ni caméra',
  ): string {
    const button = {
      micro: '« Micro »',
      caméra: '« Caméra »',
      'micro ni caméra': '« Micro » et « Caméra »',
    }[device];
    const name =
      typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    const isAny = (names: string[], words: string[]) =>
      names.includes(name) || words.some((word) => message.includes(word));
    const start = `L'appel continue sans ${device}`;
    if (
      isAny(['NotAllowedError', 'PermissionDeniedError', 'SecurityError'], ['permission', 'denied'])
    )
      return `${start}. Donnez l'autorisation dans le navigateur, puis touchez ${button}.`;
    if (isAny(['NotFoundError'], ['device not found']))
      return `${start} : aucun appareil n'a été trouvé.`;
    if (isAny(['NotReadableError'], ['could not start']))
      return `${start} : une autre application l'utilise peut-être.`;
    return `${start}. Touchez ${button} pour réessayer.`;
  }

  private async clear(): Promise<void> {
    if (this.clearing) return;
    this.clearing = true;
    try {
      const hadCall = this.callState() !== null;
      this.callAudio.stop();
      if (this.durationTimer) clearInterval(this.durationTimer);
      this.durationTimer = null;
      if (this.absenceTimer) clearTimeout(this.absenceTimer);
      this.absenceTimer = null;
      const room = this.room;
      this.room = null;
      const roomCleanup = room ? this.destroyRoom(room) : Promise.resolve();
      this.remoteTrackState.set([]);
      this.localVideoTrackState.set(null);
      this.durationSecondsState.set(0);
      this.callState.set(null);
      this.isOverlayVisible.set(true);
      this.isMuted.set(false);
      this.isCameraEnabled.set(true);
      this.isSpeakerEnabled.set(true);
      this.audioInputDevices.set([]);
      this.videoInputDevices.set([]);
      this.selectedAudioInputId.set(null);
      this.selectedVideoInputId.set(null);
      this.networkState.set('CONNECTED');
      this.weakConnection.set(null);
      this.audioPlaybackBlocked.set(false);
      this.microphoneBlocked.set(false);
      this.microphoneWaiting.set(false);
      this.counterpartMuted.set(false);
      this.mutedRemoteTrackIds.set(new Set());
      this.forgetOwnedCall();
      if (hadCall) this.historyVersion.update((version) => version + 1);
      await roomCleanup;
    } finally {
      this.clearing = false;
    }
  }

  private async destroyRoom(room: Room): Promise<void> {
    room.removeAllListeners();
    const localTracks = [...room.localParticipant.trackPublications.values()]
      .map((publication) => publication.track)
      .filter((track) => track !== undefined);
    for (const track of localTracks) track.stop();

    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        publication.track?.detach().forEach((element) => element.remove());
      }
    }
    await room.disconnect(true).catch(() => undefined);
  }

  private observeLocalTrackEnd(room: Room, track: LocalTrack, kind: 'audio' | 'video'): void {
    if (this.observedLocalTracks.has(track)) return;
    this.observedLocalTracks.add(track);
    const tellIfLost = () => {
      if (this.room !== room || this.clearing || track.mediaStreamTrack.readyState === 'live')
        return;
      void room.localParticipant.unpublishTrack(track).catch(() => undefined);
      if (kind === 'video') {
        this.localVideoTrackState.set(null);
        this.isCameraEnabled.set(false);
        this.feedback.error("L'accès à la caméra a été interrompu.");
      } else {
        this.isMuted.set(true);
        this.microphoneBlocked.set(true);
        this.feedback.error("L'accès au micro a été interrompu.");
      }
    };
    // LiveKit first opens it again, or another one: wait for the outcome.
    track.on(TrackEvent.Ended, () => setTimeout(tellIfLost, CallFacade.RETRY_MS));
  }

  private async resynchronizeCall(): Promise<void> {
    if (!this.auth.currentUser() || this.sessionEnded) return;
    if (this.unsentEnd) await this.sendEnd(this.unsentEnd);
    const generation = this.sessionGeneration;
    const before = this.callState();
    try {
      const active = await firstValueFrom(this.api.getActiveCall());
      const current = this.callState();
      // The call moved on while the server was answering: this answer is out of date.
      if (
        generation !== this.sessionGeneration ||
        current?.callId !== before?.callId ||
        current?.phase !== before?.phase ||
        current?.phase === 'DIALING'
      )
        return;
      if (!active) {
        if (!current) return;
        if (current.phase !== 'INCOMING') this.feedback.info("L'appel est terminé.");
        await this.clear();
        return;
      }
      const isOwn = this.ownsCall(active.callId);
      if (current?.callId === active.callId) {
        // Answered while this phone was offline: catch up.
        if (
          active.status !== 'ACCEPTED' ||
          (current.phase !== 'OUTGOING' && current.phase !== 'INCOMING')
        )
          return;
        this.callAudio.stop();
        if (isOwn) await this.joinRoom();
        else {
          this.explainEnd('call.answered-elsewhere');
          await this.clear();
        }
        return;
      }
      const media = this.savedMedia();
      if (current) await this.clear();
      // Placed or picked up on another device or tab: it lives there.
      if (!isOwn && (active.status === 'ACCEPTED' || active.direction === 'OUTGOING')) return;
      if (isOwn) this.rememberOwnedCall(active.callId);
      this.open({
        ...active,
        phase:
          active.status === 'ACCEPTED'
            ? 'CONNECTING'
            : active.direction === 'INCOMING'
              ? 'INCOMING'
              : 'OUTGOING',
      });
      if (active.status === 'ACCEPTED') {
        // A reload must not switch a muted microphone back on.
        if (media) {
          this.isMuted.set(media.muted);
          this.isCameraEnabled.set(media.camera);
        }
        await this.joinRoom();
      }
    } catch {
      // Une indisponibilite temporaire ne doit pas detruire un appel local valide.
    }
  }

  private rememberOwnedCall(callId: string): void {
    this.tabStorage.set(CallFacade.OWNER_CALL_KEY, callId);
  }

  /** True when this tab started or accepted the call, even after a reload. */
  ownsCall(callId: string): boolean {
    return this.tabStorage.get(CallFacade.OWNER_CALL_KEY) === callId;
  }

  private savedMedia(): { muted: boolean; camera: boolean } | null {
    const saved = this.tabStorage.get(CallFacade.MEDIA_KEY);
    return saved ? (JSON.parse(saved) as { muted: boolean; camera: boolean }) : null;
  }

  private forgetOwnedCall(): void {
    this.tabStorage.remove(CallFacade.OWNER_CALL_KEY);
    this.tabStorage.remove(CallFacade.MEDIA_KEY);
    this.tabStorage.remove(CallFacade.STARTED_AT_KEY);
  }

  private startDurationTimer(): void {
    if (this.durationTimer) clearInterval(this.durationTimer);
    // Kept through a page reload or a reconnection: it is the same call.
    const saved = Number(this.tabStorage.get(CallFacade.STARTED_AT_KEY));
    const startedAt = saved > 0 ? saved : Date.now();
    this.tabStorage.set(CallFacade.STARTED_AT_KEY, `${startedAt}`);
    const update = (): void =>
      this.durationSecondsState.set(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    this.durationTimer = setInterval(update, 1000);
  }

  private async refreshMediaDevices(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.audioInputDevices.set(devices.filter((device) => device.kind === 'audioinput'));
      this.videoInputDevices.set(devices.filter((device) => device.kind === 'videoinput'));
      this.selectedAudioInputId.set(
        this.room?.getActiveDevice('audioinput') ??
          this.audioInputDevices().find((device) => device.deviceId === 'default')?.deviceId ??
          this.audioInputDevices()[0]?.deviceId ??
          null,
      );
      this.selectedVideoInputId.set(
        this.room?.getActiveDevice('videoinput') ?? this.videoInputDevices()[0]?.deviceId ?? null,
      );
    } catch {
      // L'impossibilité de lister les périphériques ne doit jamais terminer la room active.
      this.audioInputDevices.set([]);
      this.videoInputDevices.set([]);
      this.selectedAudioInputId.set(null);
      this.selectedVideoInputId.set(null);
    }
  }
}
