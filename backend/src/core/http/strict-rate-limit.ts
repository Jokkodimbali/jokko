import { Throttle } from '@nestjs/throttler';

/**
 * Per-route rate limit stricter than the global defaults.
 *
 * The global throttlers are registered under the names `short`, `medium` and
 * `long` (see CoreModule). `@Throttle({ default: ... })` targets a throttler
 * named `default`, which does not exist, so it is silently ignored. A route
 * limit therefore has to override one of the registered names; `medium` is the
 * per-minute window.
 */
export const STRICT_RATE_LIMIT_THROTTLER = 'medium';

export function StrictRateLimit(limit: number, ttlMs = 60_000) {
  return Throttle({
    [STRICT_RATE_LIMIT_THROTTLER]: { limit, ttl: ttlMs },
  });
}
