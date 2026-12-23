import { Injectable, OnDestroy } from '@angular/core';

type WakeLockSentinelLike = { release(): Promise<void> };
type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
};

/**
 * Keeps the screen on while navigating: a browser stops reading the GPS as soon
 * as the phone goes to sleep.
 */
@Injectable({ providedIn: 'root' })
export class ScreenWakeLockService implements OnDestroy {
  private wanted = false;
  private sentinel: WakeLockSentinelLike | null = null;
  private pending = false;
  // The system drops the lock when the page is hidden: take it back on return.
  private readonly onVisibilityChange = (): void => {
    this.sentinel = null;
    if (document.visibilityState === 'visible') void this.request();
  };

  keepAwake(): void {
    if (this.wanted) return;
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    void this.request();
  }

  release(): void {
    if (!this.wanted) return;
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    void this.sentinel?.release().catch(() => undefined);
    this.sentinel = null;
  }

  ngOnDestroy(): void {
    this.release();
  }

  private async request(): Promise<void> {
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock || !this.wanted || this.sentinel || this.pending) return;
    this.pending = true;
    try {
      const sentinel = await wakeLock.request('screen');
      if (this.wanted) this.sentinel = sentinel;
      else await sentinel.release();
    } catch {
      // Refused on low battery: navigation goes on, the screen may sleep.
    } finally {
      this.pending = false;
    }
  }
}
