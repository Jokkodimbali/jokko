import { isUnregisteredToken } from './fcm-push-notification.adapter';

describe('isUnregisteredToken', () => {
  it('treats 404 as an uninstalled app', () => {
    expect(isUnregisteredToken(404, '')).toBe(true);
  });

  it('recognises the UNREGISTERED error code whatever the status', () => {
    expect(
      isUnregisteredToken(
        400,
        '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}',
      ),
    ).toBe(true);
  });

  it('treats a malformed registration token as permanently invalid', () => {
    expect(
      isUnregisteredToken(
        400,
        'The registration token is not a valid FCM registration token',
      ),
    ).toBe(true);
  });

  it('keeps the token on server errors and quota errors', () => {
    expect(isUnregisteredToken(500, 'internal')).toBe(false);
    expect(isUnregisteredToken(429, 'quota exceeded')).toBe(false);
    expect(isUnregisteredToken(503, '')).toBe(false);
  });

  it('keeps the token on unrelated 400 errors', () => {
    expect(isUnregisteredToken(400, 'Invalid JSON payload')).toBe(false);
  });
});
