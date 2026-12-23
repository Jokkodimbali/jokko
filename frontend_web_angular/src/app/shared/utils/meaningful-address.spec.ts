import { meaningfulAddress } from './meaningful-address';

describe('meaningfulAddress', () => {
  it('keeps a real address', () => {
    expect(meaningfulAddress('  Avenue Pompidou, Dakar ')).toBe('Avenue Pompidou, Dakar');
  });

  it.each(['Adresse non renseignée', 'adresse non renseignee', null, undefined, '   '])(
    'treats %p as no address',
    (value) => {
      expect(meaningfulAddress(value)).toBe('');
    },
  );
});
