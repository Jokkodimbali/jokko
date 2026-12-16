import { MAX_DEVICE_TOKENS_PER_USER } from '../../application/ports/notification-recipient-repository.port';
import { NotificationRecipientRepository } from './notification-recipient.repository';

describe('NotificationRecipientRepository device tokens', () => {
  const tx = {
    jetonAppareil: {
      upsert: jest.fn(),
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
    jetonAppareil: { deleteMany: jest.fn() },
    utilisateur: { findUnique: jest.fn() },
  };

  let repository: NotificationRecipientRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    tx.jetonAppareil.upsert.mockResolvedValue(undefined);
    tx.jetonAppareil.findMany.mockResolvedValue([]);
    tx.jetonAppareil.deleteMany.mockResolvedValue({ count: 0 });
    prisma.jetonAppareil.deleteMany.mockResolvedValue({ count: 0 });
    repository = new NotificationRecipientRepository(prisma as never);
  });

  it('attaches the token to the signed-in account, taking it over from a previous owner', async () => {
    await repository.registerDeviceToken('user-2', 'shared-phone', 'ANDROID');

    expect(tx.jetonAppareil.upsert).toHaveBeenCalledWith({
      where: { jeton: 'shared-phone' },
      create: {
        utilisateurId: 'user-2',
        jeton: 'shared-phone',
        plateforme: 'ANDROID',
      },
      update: { utilisateurId: 'user-2', plateforme: 'ANDROID' },
    });
  });

  it('keeps the stored platform when none is sent', async () => {
    await repository.registerDeviceToken('user-2', 'shared-phone');

    const call = tx.jetonAppareil.upsert.mock.calls[0][0] as {
      update: Record<string, unknown>;
    };
    expect(call.update).toEqual({ utilisateurId: 'user-2' });
  });

  it('drops the oldest tokens beyond the per-user cap', async () => {
    tx.jetonAppareil.findMany.mockResolvedValue([
      { id: 'old-1' },
      { id: 'old-2' },
    ]);

    await repository.registerDeviceToken('user-2', 'new-phone');

    expect(tx.jetonAppareil.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { utilisateurId: 'user-2' },
        orderBy: { misAJourLe: 'desc' },
        skip: MAX_DEVICE_TOKENS_PER_USER,
      }),
    );
    expect(tx.jetonAppareil.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['old-1', 'old-2'] } },
    });
  });

  it('does not delete anything when the user is under the cap', async () => {
    await repository.registerDeviceToken('user-2', 'new-phone');

    expect(tx.jetonAppareil.deleteMany).not.toHaveBeenCalled();
  });

  it('only removes a token that belongs to the caller', async () => {
    await repository.removeDeviceToken('user-1', 'phone');

    expect(prisma.jetonAppareil.deleteMany).toHaveBeenCalledWith({
      where: { utilisateurId: 'user-1', jeton: 'phone' },
    });
  });

  it('exposes every token of a user, newest first, to the push sender', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      id: 'user-1',
      jetonsAppareil: [{ jeton: 'newest' }, { jeton: 'older' }],
    });

    await expect(repository.findById('user-1')).resolves.toEqual({
      id: 'user-1',
      fcmTokens: ['newest', 'older'],
    });
  });
});
