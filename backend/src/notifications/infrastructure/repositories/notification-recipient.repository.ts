import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  MAX_DEVICE_TOKENS_PER_USER,
  type NotificationRecipient,
  type NotificationBroadcastTarget,
  type NotificationRecipientRepositoryPort,
} from '../../application/ports/notification-recipient-repository.port';

const RECIPIENT_SELECT = {
  id: true,
  jetonsAppareil: {
    select: { jeton: true },
    orderBy: { misAJourLe: 'desc' },
  },
} as const;

type RecipientRecord = {
  id: string;
  jetonsAppareil: Array<{ jeton: string }>;
};

@Injectable()
export class NotificationRecipientRepository implements NotificationRecipientRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findById(userId: string): Promise<NotificationRecipient | null> {
    const user = await this.prisma.utilisateur.findUnique({
      where: { id: userId },
      select: RECIPIENT_SELECT,
    });

    return user ? this.toRecipient(user) : null;
  }

  async registerDeviceToken(
    userId: string,
    token: string,
    platform?: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.jetonAppareil.upsert({
        where: { jeton: token },
        create: {
          utilisateurId: userId,
          jeton: token,
          plateforme: platform ?? null,
        },
        // The token may currently belong to another account (shared phone):
        // it moves to the account that is signed in now.
        update: {
          utilisateurId: userId,
          ...(platform ? { plateforme: platform } : {}),
        },
      });

      const surplus = await tx.jetonAppareil.findMany({
        where: { utilisateurId: userId },
        orderBy: { misAJourLe: 'desc' },
        skip: MAX_DEVICE_TOKENS_PER_USER,
        select: { id: true },
      });
      if (surplus.length > 0) {
        await tx.jetonAppareil.deleteMany({
          where: { id: { in: surplus.map((entry) => entry.id) } },
        });
      }
    });
  }

  async removeDeviceToken(userId: string, token: string): Promise<void> {
    await this.prisma.jetonAppareil.deleteMany({
      where: { utilisateurId: userId, jeton: token },
    });
  }

  async removeInvalidDeviceTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.prisma.jetonAppareil.deleteMany({
      where: { jeton: { in: tokens } },
    });
  }

  async listRecipientsForBroadcast(
    target: NotificationBroadcastTarget,
  ): Promise<NotificationRecipient[]> {
    const users = await this.prisma.utilisateur.findMany({
      where: {
        estActif: true,
        ...(target === 'ALL' ? {} : { role: target }),
      },
      select: RECIPIENT_SELECT,
    });

    return users.map((user) => this.toRecipient(user));
  }

  private toRecipient(user: RecipientRecord): NotificationRecipient {
    return {
      id: user.id,
      fcmTokens: user.jetonsAppareil.map((device) => device.jeton),
    };
  }
}
