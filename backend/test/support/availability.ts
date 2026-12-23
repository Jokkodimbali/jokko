import type { PrismaService } from '../../src/prisma/prisma.service';

/**
 * A direct booking must fit the hours the professional published: give the
 * test professional a full week so suites can book at any hour.
 */
export async function seedFullWeekAvailability(
  prisma: PrismaService,
  profilProfessionnelId: string,
): Promise<void> {
  await prisma.disponibilite.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((jourSemaine) => ({
      profilProfessionnelId,
      jourSemaine,
      heureDebut: new Date('1970-01-01T00:00:00.000Z'),
      heureFin: new Date('1970-01-01T23:59:00.000Z'),
    })),
  });
}

/**
 * A date `hoursAhead` from now that never makes a one-hour booking cross
 * midnight, whatever the time the suite runs at.
 */
export function futureBookingIso(hoursAhead: number): string {
  const date = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  if (date.getUTCHours() >= 22) date.setUTCHours(date.getUTCHours() + 3);
  return date.toISOString();
}
