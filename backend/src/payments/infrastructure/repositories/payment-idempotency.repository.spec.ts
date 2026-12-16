import { Prisma, StatutIdempotence } from '@prisma/client';
import { PaymentIdempotencyRepository } from './payment-idempotency.repository';

const uniqueViolation = (): Prisma.PrismaClientKnownRequestError =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

type StoredKey = {
  cle: string;
  hashRequete: string;
  statut: StatutIdempotence;
  reponse: unknown;
  expireLe: Date;
  misAJourLe: Date;
};

const HOUR = 60 * 60 * 1000;

describe('PaymentIdempotencyRepository', () => {
  let prisma: {
    cleIdempotence: {
      create: jest.Mock;
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      update: jest.Mock;
    };
  };
  let repository: PaymentIdempotencyRepository;

  const params = {
    key: 'scoped-key',
    scope: 'client-1',
    requestHash: 'hash-a',
    expiresAt: new Date(Date.now() + 24 * HOUR),
    staleAfterMs: 60_000,
  };

  const stored = (overrides: Partial<StoredKey> = {}): StoredKey => ({
    cle: params.key,
    hashRequete: params.requestHash,
    statut: StatutIdempotence.EN_COURS,
    reponse: null,
    expireLe: new Date(Date.now() + 24 * HOUR),
    misAJourLe: new Date(),
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      cleIdempotence: {
        create: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    repository = new PaymentIdempotencyRepository(prisma as never);
  });

  it('acquires a brand new key', async () => {
    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'acquired',
    });
    expect(prisma.cleIdempotence.findUnique).not.toHaveBeenCalled();
  });

  it('rethrows an unexpected database error instead of masking it', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(new Error('db down'));

    await expect(repository.begin(params)).rejects.toThrow('db down');
  });

  it('reports a conflict when the same key is reused with another request', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({ hashRequete: 'other-hash' }),
    );

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'conflict',
    });
    expect(prisma.cleIdempotence.updateMany).not.toHaveBeenCalled();
  });

  it('replays the stored response of a completed request', async () => {
    const response = {
      paymentId: 'payment-1',
      paymentUrl: 'https://pay.example/1',
      gatewayReference: 'gw-1',
    };
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({ statut: StatutIdempotence.TERMINE, reponse: response }),
    );

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'replay',
      response,
    });
    expect(prisma.cleIdempotence.updateMany).not.toHaveBeenCalled();
  });

  it('keeps a recent in-flight request as in_progress', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(stored());

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'in_progress',
    });
    expect(prisma.cleIdempotence.updateMany).not.toHaveBeenCalled();
  });

  it('takes over an in-flight request that has been idle too long', async () => {
    const existing = stored({
      misAJourLe: new Date(Date.now() - 10 * 60_000),
    });
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(existing);

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'acquired',
    });
    // The takeover is a compare-and-swap on the state that was just read.
    expect(prisma.cleIdempotence.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          cle: params.key,
          statut: StatutIdempotence.EN_COURS,
          misAJourLe: existing.misAJourLe,
        },
      }),
    );
  });

  it('lets the client retry after a failed attempt', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({ statut: StatutIdempotence.ECHEC }),
    );

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'acquired',
    });
  });

  it('takes over an expired key even when it completed', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({
        statut: StatutIdempotence.TERMINE,
        reponse: { paymentId: 'p', paymentUrl: 'u', gatewayReference: 'g' },
        expireLe: new Date(Date.now() - HOUR),
      }),
    );

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'acquired',
    });
  });

  it('takes over a completed key whose cached response is unusable', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({ statut: StatutIdempotence.TERMINE, reponse: { broken: true } }),
    );

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'acquired',
    });
  });

  it('lets only one of two concurrent takeovers win', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(
      stored({ statut: StatutIdempotence.ECHEC }),
    );
    // The other caller changed the row first: the conditional update misses.
    prisma.cleIdempotence.updateMany.mockResolvedValue({ count: 0 });

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'in_progress',
    });
  });

  it('reports in_progress when the row vanished between insert and read', async () => {
    prisma.cleIdempotence.create.mockRejectedValue(uniqueViolation());
    prisma.cleIdempotence.findUnique.mockResolvedValue(null);

    await expect(repository.begin(params)).resolves.toEqual({
      outcome: 'in_progress',
    });
  });

  it('stores the response when completing', async () => {
    const response = {
      paymentId: 'payment-1',
      paymentUrl: 'https://pay.example/1',
      gatewayReference: 'gw-1',
    };

    await repository.complete(params.key, response);

    expect(prisma.cleIdempotence.update).toHaveBeenCalledWith({
      where: { cle: params.key },
      data: { statut: StatutIdempotence.TERMINE, reponse: response },
    });
  });

  it('marks the key as failed so the client can retry', async () => {
    await repository.fail(params.key);

    expect(prisma.cleIdempotence.update).toHaveBeenCalledWith({
      where: { cle: params.key },
      data: { statut: StatutIdempotence.ECHEC },
    });
  });
});
