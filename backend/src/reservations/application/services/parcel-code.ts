import { createHmac, timingSafeEqual } from 'node:crypto';

/** RETOUR: the recipient was away and the sender takes the parcel back. */
export type ParcelCheckpoint = 'RETRAIT' | 'DEPOT' | 'RETOUR';

/**
 * The 6-digit proof a courier collects at each hand-over. It is derived
 * from a server secret, so the courier cannot compute it and nothing is stored.
 */
export function parcelCode(
  secret: string,
  reservationId: string,
  checkpoint: ParcelCheckpoint,
): string {
  const digest = createHmac('sha256', secret)
    .update(`jokko-parcel|${reservationId}|${checkpoint}`)
    .digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function isParcelCodeValid(expected: string, received: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(received.replace(/\s/g, ''));
  return left.length === right.length && timingSafeEqual(left, right);
}
