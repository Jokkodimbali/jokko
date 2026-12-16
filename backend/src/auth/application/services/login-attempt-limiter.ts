import { appHttpException } from '../../../core/http/app-http.exception';

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 10_000;

/**
 * Failed sign-ins per account. The HTTP rate limit counts per IP address, which
 * an attacker can change; this one cannot be dodged that way.
 * Held in memory: enough for a single instance.
 */
export class LoginAttemptLimiter {
  private readonly failures = new Map<
    string,
    { count: number; since: number }
  >();

  assertAllowed(identifier: string): void {
    const entry = this.failures.get(identifier);
    if (!entry) return;
    if (Date.now() - entry.since >= WINDOW_MS) {
      this.failures.delete(identifier);
    } else if (entry.count >= MAX_FAILURES) {
      throw appHttpException('AUTH_LOGIN_TOO_MANY_ATTEMPTS');
    }
  }

  recordFailure(identifier: string): void {
    const entry = this.failures.get(identifier);
    if (entry) {
      entry.count += 1;
      return;
    }
    if (this.failures.size >= MAX_TRACKED) {
      // Oldest first: a Map keeps insertion order.
      this.failures.delete(this.failures.keys().next().value as string);
    }
    this.failures.set(identifier, { count: 1, since: Date.now() });
  }

  reset(identifier: string): void {
    this.failures.delete(identifier);
  }
}
