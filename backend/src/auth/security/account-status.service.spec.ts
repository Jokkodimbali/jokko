import {
  ACCOUNT_STATUS_TTL_MS,
  AccountStatusService,
} from './account-status.service';

describe('AccountStatusService', () => {
  const findUnique = jest.fn();
  const prisma = { utilisateur: { findUnique } };
  let service: AccountStatusService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new AccountStatusService(prisma as never);
  });

  it('reports an active account', async () => {
    findUnique.mockResolvedValue({ estActif: true });

    await expect(service.isActive('u1')).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: { estActif: true },
    });
  });

  it('reports a blocked account as inactive', async () => {
    findUnique.mockResolvedValue({ estActif: false });

    await expect(service.isActive('u1')).resolves.toBe(false);
  });

  it('treats a deleted account as inactive', async () => {
    findUnique.mockResolvedValue(null);

    await expect(service.isActive('ghost')).resolves.toBe(false);
  });

  it('serves repeated checks from the cache until the TTL passes', async () => {
    findUnique.mockResolvedValue({ estActif: true });

    await service.isActive('u1', 1_000);
    await service.isActive('u1', 1_000 + ACCOUNT_STATUS_TTL_MS - 1);
    expect(findUnique).toHaveBeenCalledTimes(1);

    await service.isActive('u1', 1_000 + ACCOUNT_STATUS_TTL_MS + 1);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('picks up a block immediately once the status-change event is received', async () => {
    findUnique.mockResolvedValueOnce({ estActif: true });
    await expect(service.isActive('u1', 1_000)).resolves.toBe(true);

    findUnique.mockResolvedValueOnce({ estActif: false });
    service.handleAccountStatusChanged({ userId: 'u1' });

    await expect(service.isActive('u1', 1_001)).resolves.toBe(false);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('keeps other accounts cached when one is invalidated', async () => {
    findUnique.mockResolvedValue({ estActif: true });
    await service.isActive('u1', 1_000);
    await service.isActive('u2', 1_000);

    service.invalidate('u1');
    await service.isActive('u2', 1_001);

    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed lookup', async () => {
    findUnique.mockRejectedValueOnce(new Error('db down'));
    await expect(service.isActive('u1')).rejects.toThrow('db down');

    findUnique.mockResolvedValueOnce({ estActif: true });
    await expect(service.isActive('u1')).resolves.toBe(true);
  });
});
