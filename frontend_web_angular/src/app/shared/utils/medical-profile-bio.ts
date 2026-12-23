export interface MedicalProfileBio {
  specialty: string | null;
  expertises: string[];
}

const normalizeKey = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * A doctor's signup answers are stored in the biography as lines such as
 * "Spécialité: Cardiologie" and "Expertises: Échographie, Hypertension".
 * Accents and case are ignored so both spellings are read.
 */
export function parseMedicalProfileBio(bio: string | null | undefined): MedicalProfileBio {
  const result: MedicalProfileBio = { specialty: null, expertises: [] };
  for (const line of (bio ?? '').split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const key = normalizeKey(line.slice(0, separator));
    const value = line.slice(separator + 1).trim();
    if (!value) continue;
    if (key === 'specialite' && !result.specialty) {
      result.specialty = value;
    } else if (key === 'expertises' || key === 'expertise') {
      result.expertises = value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return result;
}
