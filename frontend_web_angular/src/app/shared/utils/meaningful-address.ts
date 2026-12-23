/**
 * Accounts created without an address keep the placeholder "Adresse non
 * renseignée". It is not an address: treat it like an empty one.
 */
export function meaningfulAddress(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  const normalized = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return normalized === 'adresse non renseignee' ? '' : trimmed;
}
