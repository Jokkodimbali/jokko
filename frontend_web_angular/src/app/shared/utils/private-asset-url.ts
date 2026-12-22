import { environment } from '../../../environments/environment';
import { publicAssetUrl } from './public-asset-url';

const PRIVATE_FOLDERS = [
  '/jokko/conversation-media/',
  '/jokko/dispute-evidence/',
  '/jokko/medical-credentials/',
];

export function privateAssetUrl(url: string | null | undefined): string | null {
  const resolved = publicAssetUrl(url);
  if (!resolved) return null;
  try {
    const parsed = new URL(resolved);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'res.cloudinary.com' &&
      (PRIVATE_FOLDERS.some((folder) => parsed.pathname.includes(folder)) ||
        (parsed.pathname.includes('/authenticated/') &&
          parsed.pathname.includes('/jokko/professionals/')))
    ) {
      return `${environment.apiUrl}/media/private?url=${encodeURIComponent(resolved)}`;
    }
  } catch {
    // Local assets retain their ordinary public URL.
  }
  return resolved;
}
