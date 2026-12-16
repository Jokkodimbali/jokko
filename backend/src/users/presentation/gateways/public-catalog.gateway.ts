import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { buildSocketCorsOptionsFromProcessEnv } from '../../../core/config/cors.config';
import {
  USERS_REPOSITORY_PORT,
  type UsersRepositoryPort,
} from '../../application/ports/users-repository.port';

export interface CatalogAccountStatusChangedEvent {
  userId: string;
  professionalId: string | null;
  active: boolean;
  changedAt: string;
}

export interface CatalogCategoryRulesChangedEvent {
  categoryId: string;
  priceType: 'FIXE' | 'NEGOCIABLE';
  professionalSpaceType:
    | 'PRESTATAIRE'
    | 'MEDECIN'
    | 'QUINCAILLERIE'
    | 'PHARMACIE';
  changedAt: string;
}

export interface CatalogPresenceChangedEvent {
  userId?: string;
  professionalId: string;
  isOnline: boolean;
  status: string;
  lastSeenAt: Date | string | null;
}

type PresenceEntry = {
  userId?: string;
  professionalId?: string;
  isOnline: boolean;
};

/** Room joined by sockets that presented a valid access token. */
export const CATALOG_MEMBERS_ROOM = 'catalog:members';

/** Upper bound of remembered presences, so the map cannot grow forever. */
export const MAX_PRESENCE_ENTRIES = 5000;

/**
 * Realtime feed of the public catalog.
 *
 * Anonymous visitors only receive what the public catalog already shows:
 * professionals who are verified and active. Anything about other accounts
 * (clients' presence, blocked clients) is delivered to authenticated members
 * only.
 */
@WebSocketGateway({
  namespace: '/public-catalog',
  cors: buildSocketCorsOptionsFromProcessEnv(),
})
export class PublicCatalogGateway implements OnGatewayConnection {
  private readonly logger = new Logger(PublicCatalogGateway.name);

  @WebSocketServer()
  server!: Server;
  private readonly presences = new Map<string, PresenceEntry>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(USERS_REPOSITORY_PORT)
    private readonly usersRepository: UsersRepositoryPort,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const isMember = await this.authenticate(client);
    if (isMember) {
      await client.join(CATALOG_MEMBERS_ROOM);
    }

    const snapshot = [...this.presences.values()].filter(
      (entry) => isMember || Boolean(entry.professionalId),
    );
    client.emit('catalog.presence.snapshot', snapshot);
  }

  @OnEvent('catalog.account-status.changed')
  handleAccountStatusChanged(payload: CatalogAccountStatusChangedEvent): void {
    this.emitFor(
      payload.professionalId,
      'catalog.account-status.changed',
      payload,
    );
  }

  @OnEvent('catalog.category-rules.changed')
  handleCategoryRulesChanged(payload: CatalogCategoryRulesChangedEvent): void {
    this.server.emit('catalog.category-rules.changed', payload);
  }

  @OnEvent('catalog.profile.changed')
  async handleProfileChanged(payload: {
    userId: string;
    professionalId: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    changedAt: string;
  }): Promise<void> {
    // The payload carries an address and coordinates. It may only leave the
    // server for a professional the public catalog already shows.
    if (!(await this.isPubliclyVisible(payload.professionalId))) return;
    this.server.emit('catalog.profile.changed', payload);
  }

  @OnEvent('live-tracking.presence.updated')
  handlePresenceChanged(payload: CatalogPresenceChangedEvent): void {
    this.remember(`professional:${payload.professionalId}`, payload);
    this.server.emit('catalog.presence.changed', payload);
  }

  @OnEvent('user.presence.updated')
  handleUserPresenceChanged(payload: {
    userId: string;
    professionalId?: string;
    isOnline: boolean;
    changedAt: string;
  }): void {
    this.remember(`user:${payload.userId}`, payload);
    if (payload.professionalId) {
      this.remember(`professional:${payload.professionalId}`, payload);
    }
    this.emitFor(
      payload.professionalId ?? null,
      'catalog.presence.changed',
      payload,
    );
  }

  /** Professionals are public; every other account is members-only. */
  private emitFor(
    professionalId: string | null | undefined,
    event: string,
    payload: unknown,
  ): void {
    if (professionalId) {
      this.server.emit(event, payload);
      return;
    }
    this.server.to(CATALOG_MEMBERS_ROOM).emit(event, payload);
  }

  private remember(
    key: string,
    entry: { userId?: string; professionalId?: string; isOnline: boolean },
  ): void {
    this.presences.delete(key);
    this.presences.set(key, {
      userId: entry.userId,
      professionalId: entry.professionalId,
      isOnline: entry.isOnline,
    });
    while (this.presences.size > MAX_PRESENCE_ENTRIES) {
      const oldest = this.presences.keys().next();
      if (oldest.done) break;
      this.presences.delete(oldest.value);
    }
  }

  private async isPubliclyVisible(professionalId: string): Promise<boolean> {
    try {
      return await this.usersRepository.isProfessionalPubliclyVisible(
        professionalId,
      );
    } catch (error) {
      this.logger.error(
        `Could not check catalog visibility of ${professionalId}`,
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    }
  }

  private async authenticate(client: Socket): Promise<boolean> {
    const token: unknown = client.handshake.auth?.token;
    if (typeof token !== 'string' || token.length === 0) return false;
    try {
      await this.jwtService.verifyAsync(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
      return true;
    } catch {
      return false;
    }
  }
}
