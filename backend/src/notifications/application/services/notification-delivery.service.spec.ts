import { NotificationDeliveryService } from './notification-delivery.service';

describe('NotificationDeliveryService.sendPushForNotification', () => {
  const pushSender = { sendPush: jest.fn() };
  const recipientRepository = {
    findById: jest.fn(),
    removeInvalidDeviceTokens: jest.fn(),
  };
  const notification = {
    userId: 'user-1',
    title: 'Titre',
    body: 'Corps',
    data: { reservationId: 'r-1' },
  } as never;

  let service: NotificationDeliveryService;

  beforeEach(() => {
    jest.resetAllMocks();
    recipientRepository.removeInvalidDeviceTokens.mockResolvedValue(undefined);
    service = new NotificationDeliveryService(
      { sendEmail: jest.fn() } as never,
      { sendSms: jest.fn() } as never,
      pushSender as never,
      recipientRepository as never,
    );
  });

  it('does nothing when the user has no registered device', async () => {
    recipientRepository.findById.mockResolvedValue({
      id: 'user-1',
      fcmTokens: [],
    });

    await service.sendPushForNotification(notification);

    expect(pushSender.sendPush).not.toHaveBeenCalled();
  });

  it('does nothing when the user does not exist', async () => {
    recipientRepository.findById.mockResolvedValue(null);

    await service.sendPushForNotification(notification);

    expect(pushSender.sendPush).not.toHaveBeenCalled();
  });

  it('pushes to every device of the user', async () => {
    recipientRepository.findById.mockResolvedValue({
      id: 'user-1',
      fcmTokens: ['phone', 'tablet', 'browser'],
    });
    pushSender.sendPush.mockResolvedValue({
      status: 'ENVOYE',
      provider: 'fcm',
    });

    await service.sendPushForNotification(notification);

    expect(pushSender.sendPush).toHaveBeenCalledTimes(3);
    expect(
      pushSender.sendPush.mock.calls.map(
        (call: Array<{ token: string }>) => call[0].token,
      ),
    ).toEqual(['phone', 'tablet', 'browser']);
    expect(
      recipientRepository.removeInvalidDeviceTokens,
    ).not.toHaveBeenCalled();
  });

  it('forgets only the tokens the provider reports as unregistered', async () => {
    recipientRepository.findById.mockResolvedValue({
      id: 'user-1',
      fcmTokens: ['good', 'uninstalled'],
    });
    pushSender.sendPush.mockImplementation(({ token }: { token: string }) =>
      token === 'uninstalled'
        ? { status: 'ECHEC', provider: 'fcm', invalidToken: true }
        : { status: 'ENVOYE', provider: 'fcm' },
    );

    await service.sendPushForNotification(notification);

    expect(recipientRepository.removeInvalidDeviceTokens).toHaveBeenCalledWith([
      'uninstalled',
    ]);
  });

  it('keeps a token after a transient failure and still reaches the other devices', async () => {
    recipientRepository.findById.mockResolvedValue({
      id: 'user-1',
      fcmTokens: ['flaky', 'good'],
    });
    pushSender.sendPush.mockImplementation(({ token }: { token: string }) =>
      token === 'flaky'
        ? { status: 'ECHEC', provider: 'fcm', error: 'timeout' }
        : { status: 'ENVOYE', provider: 'fcm' },
    );

    await service.sendPushForNotification(notification);

    expect(pushSender.sendPush).toHaveBeenCalledTimes(2);
    expect(
      recipientRepository.removeInvalidDeviceTokens,
    ).not.toHaveBeenCalled();
  });
});
