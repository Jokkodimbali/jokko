export const NOTIFICATION_RECIPIENT_REPOSITORY_PORT = Symbol(
  'NOTIFICATION_RECIPIENT_REPOSITORY_PORT',
);

/** A user keeps at most this many devices; the least recently used go first. */
export const MAX_DEVICE_TOKENS_PER_USER = 10;

export type NotificationRecipient = {
  id: string;
  /** Push tokens of every device the user is signed in on. */
  fcmTokens: string[];
};

export type NotificationBroadcastTarget = 'CLIENT' | 'PRESTATAIRE' | 'ALL';

export interface NotificationRecipientRepositoryPort {
  findById(userId: string): Promise<NotificationRecipient | null>;
  /**
   * Binds a device token to `userId`. A token belongs to one account at a
   * time: registering it again for someone else moves it, so a shared phone
   * never keeps receiving the previous account's notifications.
   */
  registerDeviceToken(
    userId: string,
    token: string,
    platform?: string,
  ): Promise<void>;
  /** Forgets the token, only if it belongs to `userId`. */
  removeDeviceToken(userId: string, token: string): Promise<void>;
  /** Drops tokens the push provider reported as no longer valid. */
  removeInvalidDeviceTokens(tokens: string[]): Promise<void>;
  listRecipientsForBroadcast(
    target: NotificationBroadcastTarget,
  ): Promise<NotificationRecipient[]>;
}
