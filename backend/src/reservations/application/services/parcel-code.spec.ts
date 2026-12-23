import { isParcelCodeValid, parcelCode } from './parcel-code';

describe('parcel codes', () => {
  it('differs between pickup, drop-off, reservations and secrets', () => {
    const pickup = parcelCode('secret', 'r1', 'RETRAIT');

    expect(pickup).toMatch(/^\d{6}$/);
    expect(parcelCode('secret', 'r1', 'RETRAIT')).toBe(pickup);
    expect(
      new Set([
        pickup,
        parcelCode('secret', 'r1', 'DEPOT'),
        parcelCode('secret', 'r2', 'RETRAIT'),
        parcelCode('other', 'r1', 'RETRAIT'),
      ]).size,
    ).toBe(4);
  });

  it('accepts the code typed with spaces and nothing else', () => {
    const code = parcelCode('secret', 'r1', 'DEPOT');

    expect(
      isParcelCodeValid(code, ` ${code.slice(0, 3)} ${code.slice(3)} `),
    ).toBe(true);
    expect(isParcelCodeValid(code, code.slice(0, 5))).toBe(false);
    expect(isParcelCodeValid(code, '')).toBe(false);
  });
});
