import { Prisma, StatutWebhookPaiement } from '@prisma/client';
import { PaymentWebhookEventRepository } from './payment-webhook-event.repository';

const uniqueViolation = (): Prisma.PrismaClientKnownRequestError =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

describe('PaymentWebhookEventRepository', () => {
  let prisma: {
    evenementWebhookPaiement: {
      findUnique: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
      update: jest.Mock;
    };
  };
  let repository: PaymentWebhookEventRepository;

  const params = {
    eventKey: 'wave_ref_1:completed',
    provider: 'WAVE',
    providerReference: 'wave_ref_1',
    providerStatus: 'completed',
    signatureValid: true,
    payload: { amount: 10_000 },
  };

  const row = (
    statut: StatutWebhookPaiement,
    receivedAgoMs = 0,
  ): Record<string, unknown> => ({
    id: 'event-1',
    cleEvenement: params.eventKey,
    referenceFournisseur: params.providerReference,
    statutProvider: params.providerStatus,
    statut,
    recuLe: new Date(Date.now() - receivedAgoMs),
  });

  beforeEach(() => {
    prisma = {
      evenementWebhookPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'event-1',
          cleEvenement: params.eventKey,
          referenceFournisseur: params.providerReference,
          statutProvider: params.providerStatus,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    repository = new PaymentWebhookEventRepository(prisma as never);
  });

  it('records a first delivery as a new event', async () => {
    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      id: 'event-1',
      isReplay: false,
    });
  });

  it('stores a copy of the payload, not the caller object', async () => {
    await repository.recordReceived(params);

    const { data } = prisma.evenementWebhookPaiement.create.mock.calls[0][0];
    expect(data.payload).toEqual(params.payload);
    expect(data.payload).not.toBe(params.payload);
  });

  it('treats an already handled event as a replay', async () => {
    prisma.evenementWebhookPaiement.findUnique.mockResolvedValue(
      row(StatutWebhookPaiement.TRAITE, 60 * 60_000),
    );

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      isReplay: true,
    });
    expect(prisma.evenementWebhookPaiement.updateMany).not.toHaveBeenCalled();
  });

  it('treats an event that is still being processed as a replay', async () => {
    prisma.evenementWebhookPaiement.findUnique.mockResolvedValue(
      row(StatutWebhookPaiement.RECU, 10_000),
    );

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      isReplay: true,
    });
  });

  it('lets the provider retry an event whose processing failed', async () => {
    prisma.evenementWebhookPaiement.findUnique.mockResolvedValue(
      row(StatutWebhookPaiement.ECHEC),
    );

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      id: 'event-1',
      isReplay: false,
    });
    // The takeover is conditional on the state that was read.
    expect(prisma.evenementWebhookPaiement.updateMany).toHaveBeenCalledWith({
      where: { id: 'event-1', statut: StatutWebhookPaiement.ECHEC },
      data: expect.objectContaining({
        statut: StatutWebhookPaiement.RECU,
        erreur: null,
      }),
    });
  });

  it('takes over an event whose worker died before finishing', async () => {
    prisma.evenementWebhookPaiement.findUnique.mockResolvedValue(
      row(StatutWebhookPaiement.RECU, 10 * 60_000),
    );

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      isReplay: false,
    });
  });

  it('lets only one of two concurrent retries process the event', async () => {
    prisma.evenementWebhookPaiement.findUnique.mockResolvedValue(
      row(StatutWebhookPaiement.ECHEC),
    );
    prisma.evenementWebhookPaiement.updateMany.mockResolvedValue({ count: 0 });

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      isReplay: true,
    });
  });

  it('reports a replay when two identical deliveries race on insert', async () => {
    prisma.evenementWebhookPaiement.create.mockRejectedValue(uniqueViolation());

    await expect(repository.recordReceived(params)).resolves.toMatchObject({
      eventKey: params.eventKey,
      isReplay: true,
    });
  });

  it('does not hide an unexpected database error', async () => {
    prisma.evenementWebhookPaiement.create.mockRejectedValue(
      new Error('db down'),
    );

    await expect(repository.recordReceived(params)).rejects.toThrow('db down');
  });

  it('marks an event as handled', async () => {
    await repository.markProcessed(params.eventKey);

    expect(prisma.evenementWebhookPaiement.update).toHaveBeenCalledWith({
      where: { cleEvenement: params.eventKey },
      data: expect.objectContaining({ statut: StatutWebhookPaiement.TRAITE }),
    });
  });

  it('keeps the error of a failed event so it can be diagnosed', async () => {
    await repository.markFailed(params.eventKey, 'gateway timeout');

    expect(prisma.evenementWebhookPaiement.update).toHaveBeenCalledWith({
      where: { cleEvenement: params.eventKey },
      data: expect.objectContaining({
        statut: StatutWebhookPaiement.ECHEC,
        erreur: 'gateway timeout',
      }),
    });
  });
});
