import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthSessionService } from '../auth/auth-session.service';
import { SenegalGeolocationResult, SenegalGeolocationService } from './senegal-geolocation.service';

const REFRESH_INTERVAL_MS = 5 * 60_000;
type LocationStatus = 'requesting' | 'available' | 'denied' | 'unavailable';

@Injectable({ providedIn: 'root' })
export class AppActiveLocationService {
  private readonly auth = inject(AuthSessionService);
  private readonly geolocation = inject(SenegalGeolocationService);
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly identity = computed(() => {
    const user = this.auth.currentUser();
    return user ? `${user.id}:${user.role}` : 'visitor';
  });
  private readonly positionSignal = signal<SenegalGeolocationResult | null>(null);
  private readonly statusSignal = signal<LocationStatus>('requesting');
  readonly position = this.positionSignal.asReadonly();
  readonly status = this.statusSignal.asReadonly();
  private started = false;
  private retryAction: (() => void) | null = null;

  retry(): void {
    this.retryAction?.();
  }

  start(): void {
    if (this.started || !isPlatformBrowser(this.platformId)) return;
    this.started = true;

    effect((onCleanup) => {
      this.identity();
      const user = untracked(this.auth.currentUser);
      const isProfessional =
        !!user && (user.role === 'PRESTATAIRE' || user.role === 'MEDECIN');
      let stopped = false;
      let locating = false;
      let denied = false;
      let request: Subscription | null = null;
      this.positionSignal.set(null);
      this.statusSignal.set('requesting');

      const clearSharedPosition = (): void => {
        if (!isProfessional || !this.auth.getAccessToken()) return;
        request?.unsubscribe();
        request = this.http.delete(
          `${environment.apiUrl}/professionals/me/active-location`,
        ).subscribe({ error: () => undefined });
      };

      const locate = async (manual = false): Promise<void> => {
        if (stopped || locating || (denied && !manual)) return;
        if (manual) denied = false;
        locating = true;
        this.statusSignal.set('requesting');
        try {
          const position = await this.geolocation.getCurrentPosition(15_000, {
            enableHighAccuracy: true,
            maximumAgeMs: 0,
            desiredAccuracyMeters: 150,
            accuracyWaitMs: 3_000,
          });
          if (stopped) return;
          if (isProfessional) {
            if (
              this.auth.currentUser()?.id !== user?.id ||
              !this.auth.getAccessToken() ||
              position.accuracyMeters === null ||
              position.accuracyMeters > 500
            ) {
              this.positionSignal.set(null);
              this.statusSignal.set('unavailable');
              clearSharedPosition();
              return;
            }
            request?.unsubscribe();
            request = this.http.patch(
              `${environment.apiUrl}/professionals/me/active-location`,
              {
                latitude: position.latitude,
                longitude: position.longitude,
                accuracyMeters: position.accuracyMeters,
              },
            ).subscribe({
              next: () => {
                if (stopped) return;
                this.positionSignal.set(position);
                this.statusSignal.set('available');
              },
              error: () => {
                if (stopped) return;
                this.positionSignal.set(null);
                this.statusSignal.set('unavailable');
                clearSharedPosition();
              },
            });
          } else {
            this.positionSignal.set(position);
            this.statusSignal.set('available');
          }
        } catch (error) {
          if (stopped) return;
          const message = error instanceof Error ? error.message : '';
          denied = /refus|permission denied/i.test(message);
          this.positionSignal.set(null);
          this.statusSignal.set(denied ? 'denied' : 'unavailable');
          clearSharedPosition();
        } finally {
          locating = false;
        }
      };

      this.retryAction = () => void locate(true);
      void locate();
      const interval = isProfessional ? window.setInterval(() => void locate(), REFRESH_INTERVAL_MS) : null;
      // Recover the position on its own: as soon as the user allows it in the browser,
      // and when they come back to the tab after a temporary failure.
      let permission: PermissionStatus | null = null;
      const onPermissionChange = (): void => {
        if (permission?.state === 'granted') void locate(true);
      };
      navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((status) => {
          if (stopped) return;
          permission = status;
          status.addEventListener('change', onPermissionChange);
        })
        .catch(() => undefined);
      const onVisible = (): void => {
        if (document.visibilityState === 'visible' && this.statusSignal() === 'unavailable') {
          void locate();
        }
      };
      document.addEventListener('visibilitychange', onVisible);
      onCleanup(() => {
        stopped = true;
        permission?.removeEventListener('change', onPermissionChange);
        document.removeEventListener('visibilitychange', onVisible);
        if (interval !== null) window.clearInterval(interval);
        request?.unsubscribe();
        this.retryAction = null;
      });
    }, { injector: this.injector });
  }
}
