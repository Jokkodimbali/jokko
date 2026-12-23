import { describe, expect, it } from 'vitest';
import { buildParcelQrUrl, readParcelCode } from './parcel-qr-token.util';

describe('parcel QR', () => {
  const url = buildParcelQrUrl({
    reservationId: 'r1',
    checkpoint: 'RETRAIT',
    code: '004213',
    origin: 'https://jokko.test',
  });

  it('reads a scanned QR or a typed code', () => {
    expect(readParcelCode(url, 'r1', 'RETRAIT')).toEqual({ code: '004213' });
    expect(readParcelCode(' 004 213 ', 'r1', 'DEPOT')).toEqual({ code: '004213' });
  });

  it('says why a QR cannot be used here', () => {
    expect(readParcelCode(url, 'r2', 'RETRAIT')).toEqual({ error: 'other-reservation' });
    expect(readParcelCode(url, 'r1', 'DEPOT')).toEqual({ error: 'other-checkpoint' });
    expect(readParcelCode('1234', 'r1', 'DEPOT')).toEqual({ error: 'unreadable' });
  });
});
