import { MaterialQuoteService } from './material-quote.service';
import { type PrismaService } from '../../../prisma/prisma.service';
import { type NotificationsService } from '../../../notifications/application/services/notifications.service';
import type { AuthUser } from '../../../auth/security/auth-user.type';

const client = { sub: 'client', role: 'CLIENT' } as AuthUser;
const RESERVATION_ID = '960e8400-e29b-41d4-a716-446655440031';

type Overrides = {
  negotiation?: Record<string, unknown>;
  reservation?: Record<string, unknown> | null;
  quotes?: Array<Record<string, unknown>>;
};

function quote(overrides: Record<string, unknown> = {}) {
  return {
    id: 'quote-1',
    negotiationId: 'negotiation-1',
    reservationId: null,
    creeParId: 'provider',
    creePar: 'PRESTATAIRE',
    designation: 'PVC',
    prixUnitaire: 1500,
    quantite: 2,
    statut: 'VALIDE',
    valideClientLe: null,
    validePrestataireLe: new Date(),
    refusePar: null,
    pdfUrl: null,
    creeLe: new Date(),
    misAJourLe: new Date(),
    ...overrides,
  };
}

function setup(overrides: Overrides = {}) {
  const tx = {
    devisMaterielNegotiation: { updateMany: jest.fn() },
    conversation: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'conversation-1' }),
      update: jest.fn(),
    },
    message: { create: jest.fn() },
  };
  const prisma = {
    negotiation: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'negotiation-1',
        clientId: 'client',
        professionnelId: 'professional-profile',
        reservationId: null,
        statut: 'CONVERTIE_EN_RESERVATION',
        serviceId: 'service-1',
        client: { id: 'client', nom: 'Awa' },
        professionnel: {
          id: 'professional-profile',
          utilisateurId: 'provider',
          nomEntreprise: 'Plomberie Sow',
          utilisateur: { nom: 'Sow' },
        },
        service: { nom: 'Plomberie' },
        ...overrides.negotiation,
      }),
    },
    reservation: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          overrides.reservation === undefined
            ? { clientId: 'client', professionnelId: 'professional-profile' }
            : overrides.reservation,
        ),
    },
    devisMaterielNegotiation: {
      updateMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue(overrides.quotes ?? [quote()]),
    },
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const notifications = {
    createManyInAppNotifications: jest.fn().mockResolvedValue([]),
    createInAppNotification: jest.fn().mockResolvedValue({}),
  };
  return {
    prisma,
    tx,
    notifications,
    service: new MaterialQuoteService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
    ),
  };
}

describe('MaterialQuoteService.finalizeForReservation', () => {
  it('links the quotes and posts one message for a matching reservation', async () => {
    const { service, tx, notifications } = setup();

    const result = await service.finalizeForReservation(
      client,
      'negotiation-1',
      RESERVATION_ID,
    );

    expect(result).toMatchObject({ ready: true, quoteCount: 1 });
    expect(tx.devisMaterielNegotiation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reservationId: RESERVATION_ID }),
      }),
    );
    expect(tx.message.create).toHaveBeenCalledTimes(1);
    expect(notifications.createManyInAppNotifications).toHaveBeenCalledTimes(1);
  });

  it('refuses a reservation that does not exist', async () => {
    const { service, prisma, tx, notifications } = setup({ reservation: null });

    await expect(
      service.finalizeForReservation(client, 'negotiation-1', RESERVATION_ID),
    ).rejects.toThrow();

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.message.create).not.toHaveBeenCalled();
    expect(notifications.createManyInAppNotifications).not.toHaveBeenCalled();
  });

  it("refuses another client's reservation, so nothing is written into a stranger's chat", async () => {
    const { service, prisma, tx } = setup({
      reservation: {
        clientId: 'someone-else',
        professionnelId: 'professional-profile',
      },
    });

    await expect(
      service.finalizeForReservation(client, 'negotiation-1', RESERVATION_ID),
    ).rejects.toThrow();

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.conversation.findUnique).not.toHaveBeenCalled();
    expect(tx.message.create).not.toHaveBeenCalled();
  });

  it("refuses another professional's reservation", async () => {
    const { service, tx } = setup({
      reservation: {
        clientId: 'client',
        professionnelId: 'another-professional',
      },
    });

    await expect(
      service.finalizeForReservation(client, 'negotiation-1', RESERVATION_ID),
    ).rejects.toThrow();

    expect(tx.message.create).not.toHaveBeenCalled();
  });

  it.each([
    'EN_ATTENTE_PRESTATAIRE',
    'EN_ATTENTE_CLIENT',
    'REFUSEE',
    'ANNULEE',
  ])('refuses a negotiation that is %s', async (statut) => {
    const { service, prisma } = setup({ negotiation: { statut } });

    await expect(
      service.finalizeForReservation(client, 'negotiation-1', RESERVATION_ID),
    ).rejects.toThrow();

    expect(prisma.reservation.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses a reservation different from the one already linked to the negotiation', async () => {
    const { service, prisma } = setup({
      negotiation: { reservationId: 'another-reservation' },
    });

    await expect(
      service.finalizeForReservation(client, 'negotiation-1', RESERVATION_ID),
    ).rejects.toThrow();

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not post the message and notifications a second time', async () => {
    const { service, prisma, tx, notifications } = setup({
      quotes: [
        quote({
          reservationId: RESERVATION_ID,
          pdfUrl: '/api/v1/negotiations/negotiation-1/material-quotes.pdf',
        }),
      ],
    });

    const result = await service.finalizeForReservation(
      client,
      'negotiation-1',
      RESERVATION_ID,
    );

    expect(result).toMatchObject({ ready: true, quoteCount: 1 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.message.create).not.toHaveBeenCalled();
    expect(notifications.createManyInAppNotifications).not.toHaveBeenCalled();
  });

  it('finalizes again when a new valid quote was added afterwards', async () => {
    const { service, tx } = setup({
      quotes: [
        quote({
          reservationId: RESERVATION_ID,
          pdfUrl: '/api/v1/negotiations/negotiation-1/material-quotes.pdf',
        }),
        quote({ id: 'quote-2' }),
      ],
    });

    await service.finalizeForReservation(
      client,
      'negotiation-1',
      RESERVATION_ID,
    );

    expect(tx.message.create).toHaveBeenCalledTimes(1);
  });
});
