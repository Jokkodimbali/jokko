import { parseMedicalProfileBio } from './medical-profile-bio';

describe('parseMedicalProfileBio', () => {
  it('reads the accented specialty and the expertises written at signup', () => {
    expect(
      parseMedicalProfileBio(
        'Spécialité: Cardiologie\nExpertises: Échographie, Hypertension\nDocuments: diplome.pdf',
      ),
    ).toEqual({ specialty: 'Cardiologie', expertises: ['Échographie', 'Hypertension'] });
  });

  it('also reads the unaccented spelling, whatever the case', () => {
    expect(parseMedicalProfileBio('specialite : Pédiatrie').specialty).toBe('Pédiatrie');
  });

  it('returns nothing for an empty or free-text biography', () => {
    expect(parseMedicalProfileBio(null)).toEqual({ specialty: null, expertises: [] });
    expect(parseMedicalProfileBio('Profil médecin en attente de vérification.')).toEqual({
      specialty: null,
      expertises: [],
    });
  });
});
