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
