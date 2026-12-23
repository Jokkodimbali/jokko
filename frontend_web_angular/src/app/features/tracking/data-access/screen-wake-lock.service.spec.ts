import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenWakeLockService } from './screen-wake-lock.service';

describe('ScreenWakeLockService', () => {
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ release });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    vi.clearAllMocks();
  });

  it('holds one lock while navigating and frees it afterwards', async () => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    const service = new ScreenWakeLockService();

    service.keepAwake();
    service.keepAwake();
    await Promise.resolve();
    await Promise.resolve();
    service.release();

    expect(request).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a browser without it', () => {
    const service = new ScreenWakeLockService();

    expect(() => {
      service.keepAwake();
      service.release();
    }).not.toThrow();
  });
});
