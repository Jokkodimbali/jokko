import type { Request } from 'express';
import { parseCorsOrigins } from '../config/cors.config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const AUTH_COOKIES = /(?:^|;\s*)jokko_(?:access|refresh)_token=/;

/** Browser cookies are ambient credentials; require a trusted source for writes. */
export function isAllowedCookieMutation(
  request: Pick<Request, 'method' | 'headers' | 'protocol'>,
  configuredOrigins: string,
): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;
  if (!AUTH_COOKIES.test(request.headers.cookie ?? '')) return true;

  // A cross-site page cannot set Authorization without a successful CORS
  // preflight. Native clients using bearer tokens do not depend on cookies.
  if (/^Bearer\s+\S+$/i.test(request.headers.authorization ?? '')) return true;

  const host = request.headers.host;
  const allowedOrigins = new Set(parseCorsOrigins(configuredOrigins));
  if (allowedOrigins.has('*')) return true;
  if (host) allowedOrigins.add(`${request.protocol}://${host}`);

  const origin = request.headers.origin;
  if (origin) return allowedOrigins.has(origin);

  const referer = request.headers.referer;
  if (!referer) return false;
  try {
    return allowedOrigins.has(new URL(referer).origin);
  } catch {
    return false;
  }
}
