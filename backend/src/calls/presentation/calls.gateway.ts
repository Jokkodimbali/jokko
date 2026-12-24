import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import {
  HttpException,
  Logger,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import type { AuthUser } from '../../auth/security/auth-user.type';
import { buildSocketCorsOptionsFromProcessEnv } from '../../core/config/cors.config';
import { CallsService } from '../application/services/calls.service';
import type { CallSignal } from '../domain/call.types';
import { OnEvent } from '@nestjs/event-emitter';
import { CallSignalDto } from './call-signal.dto';

type CallSocket = Socket;
type CallSocketData = { user?: AuthUser };
@WebSocketGateway({
  namespace: '/calls',
  cors: buildSocketCorsOptionsFromProcessEnv(),
})
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class CallsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private static readonly DISCONNECT_GRACE_MS = 30_000;
  /** Someone calling who closes the app must not leave the other phone ringing. */
  private static readonly CALLER_GONE_MS = 10_000;
  private readonly logger = new Logger(CallsGateway.name);
  private readonly disconnectTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  @WebSocketServer() server!: Server;
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly calls: CallsService,
  ) {}

  /** Disconnect timers are lost on restart: give everyone the same grace again. */
  afterInit(): void {
    const timer = setTimeout(() => {
      void this.calls
        .listUserIdsInActiveCalls()
        .then(async (userIds) => {
          for (const userId of userIds)
            await this.finishCallIfUserStayedDisconnected(userId);
        })
        .catch((error: unknown) =>
          this.logger.error('Failed to clean up calls after restart', error),
        );
    }, CallsGateway.DISCONNECT_GRACE_MS);
    timer.unref?.();
  }

  private emitEnded(signal: CallSignal): void {
    this.server
      .to([`user:${signal.callerId}`, `user:${signal.recipientId}`])
      .emit('call.ended', signal);
  }

  async handleConnection(client: CallSocket): Promise<void> {
    const token =
      typeof client.handshake.auth?.token === 'string'
        ? client.handshake.auth.token
        : null;
    if (!token) {
      client.disconnect();
      return;
    }
    try {
      const user = await this.jwt.verifyAsync<AuthUser>(token, {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      });
      (client.data as CallSocketData).user = user;
      await this.calls.assertUserCanCall(user);
      this.cancelDisconnectCleanup(user.sub);
      await client.join(`user:${user.sub}`);
      void this.tellCallerItRings(user).catch(() => undefined);
    } catch {
      client.disconnect();
    }
  }

  /** The person called was away: their phone only rings from now on. */
  private async tellCallerItRings(user: AuthUser): Promise<void> {
    const call = await this.calls.getActiveCall(user);
    if (call?.status !== 'RINGING' || call.direction !== 'INCOMING') return;
    this.server.to(`user:${call.callerId}`).emit('call.ringing', call);
  }

  handleDisconnect(client: CallSocket): void {
    const user = (client.data as CallSocketData).user;
    if (!user) return;
    this.scheduleDisconnectCleanup(user.sub);
  }

  @OnEvent('catalog.account-status.changed')
  handleAccountStatusChanged(payload: {
    userId: string;
    active: boolean;
  }): void {
    if (payload.active) return;
    // A blocked or anonymized account loses its live connections right away.
    this.server.in(`user:${payload.userId}`).disconnectSockets(true);
  }

  @SubscribeMessage('call.initiate')
  async initiate(
    @ConnectedSocket() client: CallSocket,
    @MessageBody() input: CallSignalDto,
  ) {
    const user = this.requireUser(client);
    let signal: CallSignal;
    try {
      signal = await this.calls.initiate(
        user,
        input.conversationId,
        input.callId,
        input.kind,
        (abandoned) => this.emitEnded(abandoned),
      );
    } catch (error) {
      // An expected refusal (busy, unavailable) is an answer, not a silence.
      if (error instanceof HttpException)
        return { ok: false, message: error.message };
      this.logger.error(
        `call.initiate failed for user ${user.sub}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
    const recipient = `user:${signal.recipientId}`;
    this.server.to(recipient).emit('call.incoming', signal);
    // Nobody hears a phone that is not connected: the caller is told so.
    const recipientOnline =
      (await this.server.in(recipient).fetchSockets()).length > 0;
    return { ok: true, data: { ...signal, recipientOnline } };
  }

  @SubscribeMessage('call.accept') accept(
    @ConnectedSocket() client: CallSocket,
    @MessageBody() input: CallSignalDto,
  ) {
    return this.forward(client, input, 'call.accepted', 'ACCEPTED');
  }
  @SubscribeMessage('call.reject') reject(
    @ConnectedSocket() client: CallSocket,
    @MessageBody() input: CallSignalDto,
  ) {
    return this.forward(client, input, 'call.rejected', 'REJECTED');
  }
  @SubscribeMessage('call.end') end(
    @ConnectedSocket() client: CallSocket,
    @MessageBody() input: CallSignalDto,
  ) {
    return this.forward(client, input, 'call.ended', 'ENDED');
  }

  @OnEvent('calls.missed')
  missed(signal: CallSignal): void {
    this.server
      .to([`user:${signal.callerId}`, `user:${signal.recipientId}`])
      .emit('call.missed', signal);
  }

  private async forward(
    client: CallSocket,
    input: CallSignalDto,
    event: string,
    status: 'ACCEPTED' | 'REJECTED' | 'ENDED',
  ) {
    const user = this.requireUser(client);
    let signal: CallSignal;
    try {
      signal = await this.calls.transition(user, input, status);
    } catch (error) {
      // "Already over" is an answer too: no need to wait for a timeout.
      if (error instanceof HttpException)
        return { ok: false, message: error.message };
      throw error;
    }
    if (status === 'ACCEPTED') {
      this.server.to(`user:${signal.callerId}`).emit(event, signal);
      client.to(`user:${user.sub}`).emit('call.answered-elsewhere', signal);
      return { ok: true, data: signal };
    }
    this.server
      .to([`user:${signal.callerId}`, `user:${signal.recipientId}`])
      .emit(event, signal);
    return { ok: true, data: signal };
  }

  private requireUser(client: CallSocket): AuthUser {
    const user = (client.data as CallSocketData).user;
    if (!user) {
      client.disconnect();
      throw new Error('Unauthenticated socket');
    }
    return user;
  }

  private scheduleDisconnectCleanup(userId: string): void {
    this.cancelDisconnectCleanup(userId);
    const arm = (delay: number, run: () => void): void => {
      const timer = setTimeout(run, delay);
      timer.unref?.();
      this.disconnectTimers.set(userId, timer);
    };
    arm(CallsGateway.CALLER_GONE_MS, () => {
      arm(
        CallsGateway.DISCONNECT_GRACE_MS - CallsGateway.CALLER_GONE_MS,
        () => {
          this.disconnectTimers.delete(userId);
          void this.finishCallIfUserStayedDisconnected(userId);
        },
      );
      void this.finishCallIfUserStayedDisconnected(userId, true);
    });
  }

  private cancelDisconnectCleanup(userId: string): void {
    const timer = this.disconnectTimers.get(userId);
    if (timer) clearTimeout(timer);
    this.disconnectTimers.delete(userId);
  }

  private async finishCallIfUserStayedDisconnected(
    userId: string,
    onlyOwnRinging = false,
  ): Promise<void> {
    try {
      const sockets = await this.server.in(`user:${userId}`).fetchSockets();
      if (sockets.length > 0) return;
      const signal = await this.calls.endActiveCallForDisconnectedUser(
        userId,
        onlyOwnRinging,
      );
      if (signal) this.emitEnded(signal);
    } catch (error) {
      this.logger.error(
        `Failed to clean up disconnected call for user ${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
