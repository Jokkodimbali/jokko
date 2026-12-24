export type ParcelQrCheckpoint = 'RETRAIT' | 'DEPOT' | 'RETOUR';

export function parcelCheckpointPath(checkpoint: ParcelQrCheckpoint): string {
  return { RETRAIT: 'expediteur', DEPOT: 'destinataire', RETOUR: 'retour' }[checkpoint];
}

/** The QR opens the courier's validation screen, with the server code in it. */
export function buildParcelQrUrl(input: {
  reservationId: string;
  checkpoint: ParcelQrCheckpoint;
  code: string;
  origin: string;
}): string {
  const url = new URL(
    `/appointments/${input.reservationId}/qr/${parcelCheckpointPath(input.checkpoint)}`,
    input.origin,
  );
  url.searchParams.set('c', input.checkpoint);
  url.searchParams.set('code', input.code);
  return url.toString();
}

export type ParcelCodeInput =
  | { code: string }
  | { error: 'unreadable' | 'other-reservation' | 'other-checkpoint' };

/** Reads what the courier scanned or typed. Only the server says if it is right. */
export function readParcelCode(
  value: string,
  reservationId: string,
  checkpoint: ParcelQrCheckpoint,
): ParcelCodeInput {
  const trimmed = value.trim();
  const typed = trimmed.replace(/\s/g, '');
  if (/^\d{6}$/.test(typed)) return { code: typed };
  try {
    const url = new URL(trimmed);
    const code = url.searchParams.get('code') ?? '';
    if (!/^\d{6}$/.test(code)) return { error: 'unreadable' };
    if (!url.pathname.includes(`/appointments/${reservationId}/`)) {
      return { error: 'other-reservation' };
    }
    if (url.searchParams.get('c') !== checkpoint) return { error: 'other-checkpoint' };
    return { code };
  } catch {
    return { error: 'unreadable' };
  }
}
