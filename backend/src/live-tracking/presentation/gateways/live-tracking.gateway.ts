import { Logger } from '@nestjs/common';
import {
  Ack,
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Server, Socket } from 'socket.io';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { LiveTrackingFacade } from '../../application/services/live-tracking-facade.service';
import type {
  ReservationTrackingView,
  TrackingRouteSelection,
} from '../../application/ports/live-tracking-repository.port';
import type { TrackingLocationDto } from '../dto/tracking-location.dto';
import { buildSocketCorsOptionsFromProcessEnv } from '../../../core/config/cors.config';
import { AccountStatusService } from '../../../auth/security/account-status.service';

type AuthenticatedSocket = Socket & {
  data: {
    user?: AuthUser;
  };
};

type TrackingLocationAcknowledgement = {
  accepted: boolean;
  tracking?: Awaited<ReturnType<LiveTrackingFacade['updateLocation']>>;
};

@WebSocketGateway({
  namespace: '/socket',
  cors: buildSocketCorsOptionsFromProcessEnv(),
})
export class LiveTrackingGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(LiveTrackingGateway.name);

  @WebSocketServer()
  server!: Server;

  private readonly socketUsers = new Map<string, AuthUser>();
  private readonly authentications = new WeakMap<
    AuthenticatedSocket,
    Promise<void>
  >();
  private readonly userSockets = new Map<string, Set<string>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly liveTrackingFacade: LiveTrackingFacade,
    private readonly realtimeEvents: EventEmitter2,
    private readonly accountStatus: AccountStatusService,
  ) {}

  handleConnection(client: AuthenticatedSocket): Promise<void> {
    const ready = this.authenticate(client);
    this.authentications.set(client, ready);
    return ready;
  }

  /**
   * A client subscribes as soon as it is connected, possibly before its token
   * is verified: handlers wait instead of disconnecting it for good.
   */
  private async authenticatedUser(
    client: AuthenticatedSocket,
  ): Promise<AuthUser | null> {
    await this.authentications.get(client);
    return this.getSocketUser(client);
  }

  private async authenticate(client: AuthenticatedSocket): Promise<void> {
    const token = this.extractToken(client);
    if (!token) {
      client.disconnect();
      return;
    }

    try {
      const user = await this.jwtService.verifyAsync<AuthUser>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
      // A valid token is not enough: the account may have been blocked since.
      if (!(await this.accountStatus.isActive(user.sub))) {
        client.disconnect();
        return;
      }
      this.setSocketUser(client, user);
      await client.join(this.buildUserRoom(user.sub));
      const sockets = this.userSockets.get(user.sub) ?? new Set<string>();
      const isFirstConnection = sockets.size === 0;
      sockets.add(client.id);
      this.userSockets.set(user.sub, sockets);
      if (isFirstConnection) {
        await this.liveTrackingFacade.syncProfessionalConnection(user, true);
        this.realtimeEvents.emit('user.presence.updated', {
          userId: user.sub,
          isOnline: true,
          changedAt: new Date().toISOString(),
        });
      }
    } catch {
      client.disconnect();
    }
  }

  async handleDisconnect(client: AuthenticatedSocket): Promise<void> {
    const user = this.getSocketUser(client);
    this.socketUsers.delete(client.id);
    if (!user) {
      return;
    }

    const sockets = this.userSockets.get(user.sub);
    sockets?.delete(client.id);
    if (sockets?.size) {
      return;
    }
    this.userSockets.delete(user.sub);
    await this.liveTrackingFacade.syncProfessionalConnection(user, false);
    this.realtimeEvents.emit('user.presence.updated', {
      userId: user.sub,
      isOnline: false,
      changedAt: new Date().toISOString(),
    });
  }

  @SubscribeMessage('session.logout')
  handleSessionLogout(
    @ConnectedSocket() client: AuthenticatedSocket,
    @Ack() acknowledge?: () => void,
  ): void {
    const user = this.getSocketUser(client);
    if (!user) return;

    this.realtimeEvents.emit('user.presence.updated', {
      userId: user.sub,
      isOnline: false,
      changedAt: new Date().toISOString(),
    });
    acknowledge?.();
    queueMicrotask(() => {
      this.server.in(this.buildUserRoom(user.sub)).disconnectSockets(true);
    });
  }

  @SubscribeMessage('tracking.subscribe')
  async handleSubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { reservationId: string },
  ) {
    const user = await this.authenticatedUser(client);
    if (!user || !this.isValidIdentifier(payload?.reservationId)) {
      client.disconnect();
      return;
    }

    const tracking = await this.liveTrackingFacade.getReservationTracking(
      user,
      payload.reservationId,
    );
    await client.join(this.buildReservationRoom(payload.reservationId));
    client.emit('tracking.snapshot', tracking);
    if (tracking.selectedRoute) {
      client.emit('tracking.route.selected', tracking.selectedRoute);
    }
  }

  @SubscribeMessage('tracking.unsubscribe')
  async handleUnsubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { reservationId: string },
  ) {
    if (!this.isValidIdentifier(payload?.reservationId)) {
      return {
        event: 'tracking.error',
        data: { code: 'TRACKING_RESERVATION_ID_INVALID' },
      };
    }
    await client.leave(this.buildReservationRoom(payload.reservationId));
    return {
      event: 'tracking.unsubscribed',
      data: { reservationId: payload.reservationId },
    };
  }

  @SubscribeMessage('professional.presence.subscribe')
  async handlePresenceSubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { professionalId: string },
  ) {
    const user = await this.authenticatedUser(client);
    if (!user || !this.isValidIdentifier(payload?.professionalId)) {
      client.disconnect();
      return;
    }

    const presence = await this.liveTrackingFacade.getProfessionalPresence(
      payload.professionalId,
    );
    await client.join(this.buildProfessionalRoom(payload.professionalId));

    return {
      event: 'professional.presence.snapshot',
      data: this.withoutCoordinates(presence),
    };
  }

  @SubscribeMessage('professional.availability.subscribe')
  async handleAvailabilitySubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { professionalId: string },
  ) {
    const user = await this.authenticatedUser(client);
    if (!user || !this.isValidIdentifier(payload?.professionalId)) {
      client.disconnect();
      return;
    }

    await client.join(this.buildProfessionalRoom(payload.professionalId));

    return {
      event: 'professional.availability.subscribed',
      data: { professionalId: payload.professionalId },
    };
  }

  @SubscribeMessage('professional.availability.unsubscribe')
  async handleAvailabilityUnsubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { professionalId: string },
  ) {
    if (!this.isValidIdentifier(payload?.professionalId)) {
      return {
        event: 'professional.availability.error',
        data: { code: 'PROFESSIONAL_ID_INVALID' },
      };
    }

    await client.leave(this.buildProfessionalRoom(payload.professionalId));
    return {
      event: 'professional.availability.unsubscribed',
      data: { professionalId: payload.professionalId },
    };
  }

  @SubscribeMessage('tracking.location.update')
  async handleLocationUpdate(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody()
    payload: TrackingLocationDto & {
      reservationId: string;
    },
    @Ack() acknowledge?: (response: TrackingLocationAcknowledgement) => void,
  ): Promise<void> {
    const user = await this.authenticatedUser(client);
    if (!user || !this.isValidIdentifier(payload?.reservationId)) {
      acknowledge?.({ accepted: false });
      client.disconnect();
      return;
    }

    try {
      const result = await this.liveTrackingFacade.updateLocationWithAcceptance(
        user,
        payload.reservationId,
        payload,
      );
      acknowledge?.({ accepted: result.accepted, tracking: result.tracking });
    } catch (error) {
      // A silent refusal freezes the map on the other side: keep a trace.
      this.logger.warn(
        `Position refused for reservation ${payload.reservationId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      acknowledge?.({ accepted: false });
    }
  }

  @SubscribeMessage('tracking.route.select')
  async handleRouteSelection(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: TrackingRouteSelection,
    @Ack() acknowledge?: (response: { accepted: boolean }) => void,
  ): Promise<void> {
    const user = this.getSocketUser(client);
    if (!user || !this.isValidRouteSelection(payload)) {
      acknowledge?.({ accepted: false });
      return;
    }

    try {
      const accepted = await this.liveTrackingFacade.selectRoute(user, payload);
      if (!accepted) {
        acknowledge?.({ accepted: false });
        return;
      }
      this.server
        .to(this.buildReservationRoom(payload.reservationId))
        .emit('tracking.route.selected', payload);
      acknowledge?.({ accepted: true });
    } catch {
      acknowledge?.({ accepted: false });
    }
  }

  @OnEvent('live-tracking.session.resumed')
  handleTrackingSessionResumed(tracking: ReservationTrackingView): void {
    this.server
      .to(this.buildReservationRoom(tracking.reservationId))
      .to(this.buildUserRoom(tracking.clientUserId))
      .to(this.buildUserRoom(tracking.professionalUserId))
      .emit('tracking.snapshot', tracking);
  }

  @OnEvent('live-tracking.location.updated')
  handleTrackingRealtimeUpdate(payload: {
    reservationId: string;
    clientUserId: string;
    professionalId: string;
  }): void {
    // Only the reservation room is checked for access, and only the tracking
    // socket joins it: each participant receives one copy.
    this.server
      .to(this.buildReservationRoom(payload.reservationId))
      .emit('tracking.location.updated', payload);
  }

  @OnEvent('live-tracking.route-metadata.updated')
  handleTrackingRouteMetadataUpdate(payload: {
    reservationId: string;
    clientUserId: string;
    professionalId: string;
  }): void {
    // The route ends at the client's address: participants only.
    this.server
      .to(this.buildReservationRoom(payload.reservationId))
      .emit('tracking.route-metadata.updated', payload);
  }

  @OnEvent('live-tracking.presence.updated')
  handlePresenceRealtimeUpdate(payload: { professionalId: string }): void {
    this.server
      .to(this.buildProfessionalRoom(payload.professionalId))
      .emit('professional.presence.updated', this.withoutCoordinates(payload));
  }

  @OnEvent('professional.availability.changed')
  handleProfessionalAvailabilityChanged(payload: {
    professionalId: string;
    changedAt: string;
    reason: 'availability' | 'service';
  }): void {
    this.server
      .to(this.buildProfessionalRoom(payload.professionalId))
      .emit('professional.availability.changed', payload);
  }

  @OnEvent('tracking.provider.assigned')
  @OnEvent('tracking.provider.started-trip')
  @OnEvent('tracking.provider.arrived')
  @OnEvent('tracking.service.started')
  @OnEvent('tracking.service.completed')
  async handleMissionStatusUpdated(event: {
    nom: string;
    payload: {
      reservationId: string;
      clientUserId: string;
      professionalId: string;
    };
    dateOccurrence: Date;
  }): Promise<void> {
    const tracking = await this.safeGetReservationTrackingSnapshot(event);
    const payload = {
      type: event.nom,
      occurredAt: event.dateOccurrence,
      ...(tracking ? { tracking } : {}),
      ...event.payload,
    };
    const rooms = this.server
      .to(this.buildReservationRoom(event.payload.reservationId))
      .to(this.buildUserRoom(event.payload.clientUserId));
    (tracking
      ? rooms.to(this.buildUserRoom(tracking.professionalUserId))
      : rooms
    ).emit('tracking.mission.updated', payload);
  }

  private async safeGetReservationTrackingSnapshot(event: {
    payload: {
      reservationId: string;
      clientUserId: string;
    };
  }) {
    try {
      return await this.liveTrackingFacade.getReservationTracking(
        {
          sub: event.payload.clientUserId,
          role: 'CLIENT',
          phoneNumber: '',
        },
        event.payload.reservationId,
      );
    } catch {
      return null;
    }
  }

  /** Anyone may follow a professional's availability, never their position. */
  private withoutCoordinates<T extends object>(presence: T): T {
    return {
      ...presence,
      lastLatitude: null,
      lastLongitude: null,
      lastAccuracyMeters: null,
      lastHeadingDegrees: null,
      lastSpeedKmh: null,
      lastLocationLabel: null,
      lastPositionAt: null,
    };
  }

  private extractToken(client: Socket): string | null {
    const authToken =
      typeof client.handshake.auth?.token === 'string'
        ? client.handshake.auth.token
        : null;
    if (authToken) {
      return authToken;
    }

    const authorizationHeader = client.handshake.headers.authorization;
    if (
      typeof authorizationHeader === 'string' &&
      authorizationHeader.startsWith('Bearer ')
    ) {
      return authorizationHeader.slice(7);
    }

    return null;
  }

  private buildReservationRoom(reservationId: string): string {
    return `tracking:reservation:${reservationId}`;
  }

  private buildProfessionalRoom(professionalId: string): string {
    return `tracking:professional:${professionalId}`;
  }

  @OnEvent('catalog.account-status.changed')
  handleAccountStatusChanged(payload: {
    userId: string;
    active: boolean;
  }): void {
    if (payload.active) return;
    // A blocked or anonymized account loses its live connections right away.
    this.server.in(this.buildUserRoom(payload.userId)).disconnectSockets(true);
  }

  private buildUserRoom(userId: string): string {
    return `user:${userId}`;
  }

  private getSocketUser(client: AuthenticatedSocket): AuthUser | null {
    return this.socketUsers.get(client.id) ?? null;
  }

  private setSocketUser(client: AuthenticatedSocket, user: AuthUser): void {
    this.socketUsers.set(client.id, user);
  }

  private isValidIdentifier(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
  }

  private isValidRouteSelection(
    payload: TrackingRouteSelection | null | undefined,
  ): boolean {
    if (
      !payload ||
      !this.isValidIdentifier(payload.reservationId) ||
      !this.isValidIdentifier(payload.routeId) ||
      !this.isValidIdentifier(payload.sessionStartedAt) ||
      !Number.isFinite(Date.parse(payload.sessionStartedAt)) ||
      !Number.isFinite(Date.parse(payload.selectedAt)) ||
      !Array.isArray(payload.navigationSteps) ||
      !Array.isArray(payload.coordinates) ||
      payload.coordinates.length < 2 ||
      payload.coordinates.length > 10_000
    ) {
      return false;
    }
    return payload.coordinates.every(
      (point) =>
        Number.isFinite(point?.lat) &&
        Number.isFinite(point?.lng) &&
        point.lat >= -90 &&
        point.lat <= 90 &&
        point.lng >= -180 &&
        point.lng <= 180,
    );
  }
}
