import { type PrismaService } from '../../../prisma/prisma.service';
import { UsersMedicalProfileService } from './users-medical-profile.service';

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'profile-1',
    groupeSanguin: 'O+',
    rhesus: 'Positif',
    poidsKg: null,
    tailleCm: 170,
    medecinReferent: null,
    profession: null,
    allergies: ['Penicilline'],
    antecedents: ['Asthme'],
    creeLe: new Date('2026-01-01'),
    misAJourLe: new Date('2026-01-02'),
    traitements: [],
    ...overrides,
  };
}

function setup() {
  const prisma = {
    ficheMedicaleClient: {
      upsert: jest.fn().mockResolvedValue(profileRow()),
    },
  };
  return {
    prisma,
    service: new UsersMedicalProfileService(prisma as unknown as PrismaService),
  };
}

describe('UsersMedicalProfileService.updateMyMedicalProfile', () => {
  it('keeps the fields that are absent from the request', async () => {
    const { service, prisma } = setup();

    await service.updateMyMedicalProfile('user-1', { bloodGroup: 'A-' });

    const { update } = prisma.ficheMedicaleClient.upsert.mock.calls[0][0];
    expect(update).toEqual({ groupeSanguin: 'A-' });
    expect(update).not.toHaveProperty('allergies');
    expect(update).not.toHaveProperty('antecedents');
  });

  it('clears a field only when it is sent explicitly', async () => {
    const { service, prisma } = setup();

    await service.updateMyMedicalProfile('user-1', {
      profession: null,
      allergies: [],
    });

    const { update } = prisma.ficheMedicaleClient.upsert.mock.calls[0][0];
    expect(update).toEqual({ profession: null, allergies: [] });
  });

  it('creates an empty record for fields the first request leaves out', async () => {
    const { service, prisma } = setup();

    await service.updateMyMedicalProfile('user-1', { rhesus: 'Positif' });

    const { create } = prisma.ficheMedicaleClient.upsert.mock.calls[0][0];
    expect(create).toMatchObject({
      utilisateurId: 'user-1',
      rhesus: 'Positif',
      allergies: [],
      antecedents: [],
    });
  });
});
