import { isAllowedCookieMutation } from './cookie-csrf';
import type { Request } from 'express';

function request(
  method: string,
  headers: Record<string, string>,
): Pick<Request, 'method' | 'headers' | 'protocol'> {
  return { method, headers, protocol: 'https' } as Pick<
    Request,
    'method' | 'headers' | 'protocol'
  >;
}

describe('cookie CSRF boundary', () => {
  const trusted = 'https://jokko.example';
  const cookie = 'jokko_refresh_token=secret';

  it('blocks cross-site form posts and missing origins with an auth cookie', () => {
    expect(
      isAllowedCookieMutation(
        request('POST', {
          host: 'api.example',
          cookie,
          origin: 'https://evil.example',
        }),
        trusted,
      ),
    ).toBe(false);
    expect(
      isAllowedCookieMutation(
        request('POST', { host: 'api.example', cookie }),
        trusted,
      ),
    ).toBe(false);
    expect(
      isAllowedCookieMutation(
        request('POST', { host: 'api.example', cookie, origin: 'null' }),
        trusted,
      ),
    ).toBe(false);
  });

  it('accepts trusted browser origins and bearer-only native requests', () => {
    expect(
      isAllowedCookieMutation(
        request('POST', { host: 'api.example', cookie, origin: trusted }),
        trusted,
      ),
    ).toBe(true);
    expect(
      isAllowedCookieMutation(
        request('POST', {
          host: 'api.example',
          cookie,
          origin: 'https://api.example',
        }),
        trusted,
      ),
    ).toBe(true);
    expect(
      isAllowedCookieMutation(
        request('POST', { host: 'api.example', authorization: 'Bearer token' }),
        trusted,
      ),
    ).toBe(true);
  });

  it('checks the complete origin and keeps safe methods available', () => {
    expect(
      isAllowedCookieMutation(
        request('PATCH', {
          host: 'api.example',
          cookie,
          referer: 'https://jokko.example.evil.test/a',
        }),
        trusted,
      ),
    ).toBe(false);
    expect(
      isAllowedCookieMutation(
        request('PATCH', {
          host: 'api.example',
          cookie,
          referer: `${trusted}/a`,
        }),
        trusted,
      ),
    ).toBe(true);
    expect(
      isAllowedCookieMutation(
        request('GET', {
          host: 'api.example',
          cookie,
          origin: 'https://evil.example',
        }),
        trusted,
      ),
    ).toBe(true);
  });
});

describe('isAllowedCookieMutation with every origin trusted', () => {
  it('accepts a cookie write from any origin when the list is *', () => {
    expect(
      isAllowedCookieMutation(
        {
          method: 'POST',
          protocol: 'http',
          headers: {
            host: 'localhost:3000',
            origin: 'http://localhost:4200',
            cookie: 'jokko_access_token=abc',
          },
        },
        '*',
      ),
    ).toBe(true);
  });
});
