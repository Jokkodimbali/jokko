import type { ConfigService } from '@nestjs/config';
import { CloudinaryMediaService } from './cloudinary-media.service';

function buildService(env: Record<string, string>): CloudinaryMediaService {
  const config = {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
  return new CloudinaryMediaService(config);
}

describe('CloudinaryMediaService.isManagedAssetUrl', () => {
  const configured = buildService({
    CLOUDINARY_CLOUD_NAME: 'jokko-cloud',
    CLOUDINARY_API_KEY: 'key',
    CLOUDINARY_API_SECRET: 'signing-key-for-tests',
  });
  const folder = 'jokko/professionals';

  it('accepts a delivery URL of our account inside the folder', () => {
    expect(
      configured.isManagedAssetUrl(
        'https://res.cloudinary.com/jokko-cloud/image/upload/v1700000000/jokko/professionals/cni-1-abc.jpg',
        folder,
      ),
    ).toBe(true);
  });

  it('accepts signed delivery URLs without a version segment', () => {
    expect(
      configured.isManagedAssetUrl(
        'https://res.cloudinary.com/jokko-cloud/image/authenticated/s--AbC123--/jokko/professionals/cni.png',
        folder,
      ),
    ).toBe(true);
  });

  it('requires authenticated delivery for a private document', () => {
    expect(
      configured.isManagedAssetUrl(
        'https://res.cloudinary.com/jokko-cloud/image/upload/v1/jokko/professionals/card.jpg',
        folder,
        'authenticated',
      ),
    ).toBe(false);
    expect(
      configured.isManagedAssetUrl(
        'https://res.cloudinary.com/jokko-cloud/image/authenticated/v1/jokko/professionals/card.jpg',
        folder,
        'authenticated',
      ),
    ).toBe(true);
  });

  it('rejects a private document uploaded under another user folder', () => {
    const otherUserUrl =
      'https://res.cloudinary.com/jokko-cloud/image/authenticated/v1/jokko/professionals/user-2/card.jpg';
    expect(
      configured.isManagedAssetUrl(
        otherUserUrl,
        'jokko/professionals/user-1',
        'authenticated',
      ),
    ).toBe(false);
  });

  it('never signs a delivery URL from another host', () => {
    expect(() =>
      configured.createPrivateDownloadUrl(
        'https://evil.example/jokko-cloud/image/authenticated/v1/jokko/conversation-media/file.jpg',
      ),
    ).toThrow('CLOUDINARY_DELIVERY_URL_INVALID');
  });

  it.each([
    [
      'another host',
      'https://evil.example/jokko-cloud/image/upload/jokko/professionals/a.jpg',
    ],
    [
      'plain http',
      'http://res.cloudinary.com/jokko-cloud/image/upload/jokko/professionals/a.jpg',
    ],
    [
      'another Cloudinary account',
      'https://res.cloudinary.com/other-cloud/image/upload/jokko/professionals/a.jpg',
    ],
    [
      'another folder of our account',
      'https://res.cloudinary.com/jokko-cloud/image/upload/v1/jokko/avatars/a.jpg',
    ],
    [
      'a look-alike host with credentials',
      'https://res.cloudinary.com@evil.example/jokko-cloud/image/upload/jokko/professionals/a.jpg',
    ],
    [
      'a folder only mentioned later in the path',
      'https://res.cloudinary.com/jokko-cloud/image/upload/x/jokko/professionals/a.jpg',
    ],
    ['garbage', 'not a url'],
  ])('rejects %s', (_label, url) => {
    expect(configured.isManagedAssetUrl(url, folder)).toBe(false);
  });

  it('skips the check without credentials in development', () => {
    const service = buildService({ NODE_ENV: 'development' });
    expect(service.isManagedAssetUrl('https://example.com/a.jpg', folder)).toBe(
      true,
    );
  });

  it('fails closed without credentials in production', () => {
    const service = buildService({ NODE_ENV: 'production' });
    expect(service.isManagedAssetUrl('https://example.com/a.jpg', folder)).toBe(
      false,
    );
  });
});

describe('CloudinaryMediaService.upload', () => {
  const service = buildService({
    CLOUDINARY_CLOUD_NAME: 'jokko-cloud',
    CLOUDINARY_API_KEY: 'key',
    CLOUDINARY_API_SECRET: 'signing-key-for-tests',
  });
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('sends sensitive uploads as authenticated and leaves public images public', async () => {
    const types: string[] = [];
    globalThis.fetch = jest.fn(async (_url, options) => {
      const body = (options as RequestInit).body as FormData;
      const type = body.get('type');
      if (typeof type !== 'string') throw new Error('Missing delivery type');
      types.push(type);
      return new Response(
        JSON.stringify({
          secure_url: `https://res.cloudinary.com/jokko-cloud/image/${type}/v1/jokko/file.jpg`,
          public_id: 'jokko/file',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const file = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
    await service.upload({
      buffer: file,
      originalName: 'card.jpg',
      mimeType: 'image/jpeg',
      folder: 'jokko/professionals',
      visibility: 'authenticated',
    });
    await service.upload({
      buffer: file,
      originalName: 'portfolio.jpg',
      mimeType: 'image/jpeg',
      folder: 'jokko/professionals',
    });
    expect(types).toEqual(['authenticated', 'upload']);
  });
});
