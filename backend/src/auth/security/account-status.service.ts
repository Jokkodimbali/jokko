import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';

/** How long an "is this account still active" answer is trusted. */
export const ACCOUNT_STATUS_TTL_MS = 10_000;
const MAX_CACHED_ACCOUNTS = 10_000;

type CachedStatus = { active: boolean; expiresAt: number };

/**
 * Tells whether an account may still use its access token.
 *
 * Access tokens are stateless, so a blocked or anonymized account would keep
 * working until its token expires. The guards ask this service instead of
 * trusting the token alone. Answers are cached for a few seconds to keep the
 * extra read off the hot path, and dropped as soon as the account status
 * changes on this instance; other instances catch up within the TTL.
 */
@Injectable()
export class AccountStatusService {
  private readonly cache = new Map<string, CachedStatus>();

  constructor(private readonly prisma: PrismaService) {}

  async isActive(userId: string, now: number = Date.now()): Promise<boolean> {
    const cached = this.cache.get(userId);
    if (cached && cached.expiresAt > now) {
      return cached.active;
    }

    const user = await this.prisma.utilisateur.findUnique({
      where: { id: userId },
      select: { estActif: true },
    });
    const active = user?.estActif === true;
    this.remember(userId, active, now);
    return active;
  }

  invalidate(userId: string): void {
    this.cache.delete(userId);
  }

  @OnEvent('catalog.account-status.changed')
  handleAccountStatusChanged(payload: { userId: string }): void {
    this.invalidate(payload.userId);
  }

  private remember(userId: string, active: boolean, now: number): void {
    if (this.cache.size >= MAX_CACHED_ACCOUNTS) {
      this.cache.clear();
    }
    this.cache.set(userId, { active, expiresAt: now + ACCOUNT_STATUS_TTL_MS });
  }
}
