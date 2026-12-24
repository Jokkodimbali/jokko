import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { Router } from '@angular/router';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { CallFacade } from '../application/call-facade.service';
import type { ActiveCall } from '../domain/call.models';
import type { RemoteTrack } from 'livekit-client';
import { ScreenWakeLockService } from '../../tracking/data-access/screen-wake-lock.service';
import { CallLineStatusComponent } from './call-line-status.component';
import { CallMediaTrackDirective } from './call-media-track.directive';

@Component({
  selector: 'app-call-overlay',
  imports: [CommonModule, LucideAngularModule, CallMediaTrackDirective, CallLineStatusComponent],
  // Its own lock: the one of a trip in progress must outlive the call.
  providers: [ScreenWakeLockService],
  templateUrl: './call-overlay.component.html',
  styleUrl: './call-overlay.component.scss',
})
export class CallOverlayComponent {
  protected readonly calls = inject(CallFacade);
  private readonly authSession = inject(AuthSessionService);
  private readonly router = inject(Router);
  private readonly screenWakeLock = inject(ScreenWakeLockService);
  @ViewChild('callSurface') private callSurface?: ElementRef<HTMLElement>;
  protected readonly openDeviceMenu = signal<'audioinput' | 'videoinput' | null>(null);
  protected readonly isLocalVideoMain = signal(false);
  protected readonly floatingPosition = signal<{ x: number; y: number } | null>(null);
  /** iPhones only offer it for a bare video. */
  protected readonly canFullscreen = document.fullscreenEnabled;
  private readonly callId = computed(() => this.calls.call()?.callId);
  private floatingDrag: {
    pointerId: number;
    offsetX: number;
    offsetY: number;
    element: HTMLElement;
  } | null = null;
  /** Where the call stands, in the same words for voice and video. */
  protected readonly phaseLabel = computed(() => {
    const call = this.calls.call();
    if (!call) return '';
    if (call.phase === 'INCOMING')
      return call.kind === 'VIDEO' ? 'Appel vidéo entrant' : 'Appel vocal entrant';
    if (call.phase === 'DIALING' || (call.phase === 'OUTGOING' && call.recipientOnline === false))
      return 'Appel en cours…';
    if (call.phase === 'OUTGOING') return 'Ça sonne…';
    if (call.phase === 'CONNECTING' || this.calls.networkState() === 'COUNTERPART_JOINING')
      return 'Connexion en cours…';
    if (call.kind === 'VOICE') return this.formatDuration(this.calls.durationSeconds());
    return this.calls.lineStatus()?.lost ? 'Image interrompue' : 'Caméra désactivée';
  });

  constructor() {
    // A phone that goes to sleep cuts the camera, then the call.
    effect(() => {
      if (this.calls.isBusy()) this.screenWakeLock.keepAwake();
      else this.screenWakeLock.release();
    });
    // Each call opens a fresh window: the place or the view chosen during the
    // last one could leave the buttons of this one off the screen.
    effect(() => {
      const callId = this.callId();
      untracked(() => {
        this.floatingPosition.set(null);
        this.isLocalVideoMain.set(false);
        this.openDeviceMenu.set(null);
        if (!callId && document.fullscreenElement) void document.exitFullscreen();
      });
    });
  }

  /** Until there is a picture to show: who it is, and where the call stands. */
  protected showsIdentity(call: ActiveCall): boolean {
    return call.kind === 'VOICE' || call.phase === 'INCOMING' || !this.hasRemoteVideo();
  }

  protected formatDuration(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  }

  protected openConversation(conversationId: string): void {
    this.calls.minimizeOverlay();
    void this.router.navigate(['/messages'], { queryParams: { conversationId } });
  }

  protected hasRemoteVideo(): boolean {
    const muted = this.calls.mutedRemoteTrackIds();
    return this.calls
      .remoteTrack()
      .some(
        (track) =>
          track.kind === 'video' && !track.isMuted && (!track.sid || !muted.has(track.sid)),
      );
  }

  protected ownDisplayName(): string {
    return this.authSession.currentUser()?.name || 'Vous';
  }

  protected ownAvatarUrl(): string | null {
    return this.authSession.currentUser()?.avatarUrl || null;
  }

  protected toggleDeviceMenu(kind: 'audioinput' | 'videoinput'): void {
    this.openDeviceMenu.update((current) => (current === kind ? null : kind));
  }

  protected deviceLabel(
    device: MediaDeviceInfo,
    index: number,
    kind: 'audioinput' | 'videoinput',
  ): string {
    return device.label || `${kind === 'audioinput' ? 'Microphone' : 'Caméra'} ${index + 1}`;
  }

  protected selectAudioInput(deviceId: string): void {
    void this.calls.selectAudioInput(deviceId);
    this.openDeviceMenu.set(null);
  }

  protected selectVideoInput(deviceId: string): void {
    void this.calls.selectVideoInput(deviceId);
    this.openDeviceMenu.set(null);
  }

  protected cameraChoices(): Array<{ device: MediaDeviceInfo; label: string }> {
    const devices = this.calls.videoInputDevices();
    if (devices.length === 0) return [];

    const matches = (device: MediaDeviceInfo, pattern: RegExp): boolean =>
      pattern.test(
        device.label
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase(),
      );
    const frontPattern = /front|face|user|avant/;
    const rearPattern = /back|rear|environment|world|arriere|dos/;
    const front = devices.find((device) => matches(device, frontPattern)) ?? devices[0];
    const rear =
      devices.find(
        (device) => device.deviceId !== front.deviceId && matches(device, rearPattern),
      ) ?? devices.find((device) => device.deviceId !== front.deviceId);

    const choices = [{ device: front, label: devices.length === 1 ? 'Caméra' : 'Caméra avant' }];
    if (rear) choices.push({ device: rear, label: 'Caméra arrière' });
    return choices;
  }

  protected isRearCameraSelected(): boolean {
    const rearCamera = this.cameraChoices().find((choice) => choice.label === 'Caméra arrière');
    return rearCamera?.device.deviceId === this.calls.selectedVideoInputId();
  }

  protected showLocalVideoAsMain(): void {
    if (this.calls.call()?.kind === 'VIDEO') this.isLocalVideoMain.set(true);
  }

  protected showRemoteVideoAsMain(): void {
    this.isLocalVideoMain.set(false);
  }

  protected toggleFullscreen(): void {
    if (!this.calls.isOverlayVisible()) {
      this.calls.showOverlay();
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    // The whole page: messages stay visible above the call.
    void document.documentElement.requestFullscreen().catch(() => undefined);
  }

  protected startFloatingDrag(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    const element = event.currentTarget as HTMLElement;
    const rect = element.getBoundingClientRect();
    this.floatingDrag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      element,
    };
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  protected moveFloatingWindow(event: PointerEvent): void {
    const drag = this.floatingDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.placeFloatingWindow(
      drag.element,
      event.clientX - drag.offsetX,
      event.clientY - drag.offsetY,
    );
  }

  /** Turning the phone must not leave the window outside the screen. */
  @HostListener('window:resize')
  protected keepFloatingWindowInside(): void {
    const position = this.floatingPosition();
    const element = this.callSurface?.nativeElement;
    if (position && element) this.placeFloatingWindow(element, position.x, position.y);
  }

  private placeFloatingWindow(element: HTMLElement, left: number, top: number): void {
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const margin = 8;
    const clamp = (value: number, max: number) => Math.min(Math.max(margin, value), max);
    this.floatingPosition.set({
      x: clamp(left, Math.max(margin, viewportWidth - element.offsetWidth - margin)),
      y: clamp(top, Math.max(margin, viewportHeight - element.offsetHeight - margin)),
    });
  }

  protected stopFloatingDrag(event: PointerEvent): void {
    const drag = this.floatingDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.element.hasPointerCapture(event.pointerId)) {
      drag.element.releasePointerCapture(event.pointerId);
    }
    this.floatingDrag = null;
  }

  protected visibleRemoteTracks(): RemoteTrack[] {
    const muted = this.calls.mutedRemoteTrackIds();
    return this.calls
      .remoteTrack()
      .filter(
        (track) =>
          track.kind !== 'video' || (!track.isMuted && (!track.sid || !muted.has(track.sid))),
      );
  }
}
