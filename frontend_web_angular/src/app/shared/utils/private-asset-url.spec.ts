import { describe, expect, it } from 'vitest';
import { environment } from '../../../environments/environment';
import { privateAssetUrl } from './private-asset-url';

describe('privateAssetUrl', () => {
  it('routes private Cloudinary files through the authenticated API', () => {
    const url =
      'https://res.cloudinary.com/cloud/image/authenticated/v1/jokko/medical-credentials/card.jpg';
    expect(privateAssetUrl(url)).toBe(
      `${environment.apiUrl}/media/private?url=${encodeURIComponent(url)}`,
    );
  });

  it('keeps public portfolio images on their normal URL', () => {
    const url =
      'https://res.cloudinary.com/cloud/image/upload/v1/jokko/professionals/portfolio.jpg';
    expect(privateAssetUrl(url)).toBe(url);
  });
});
