import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
  type VideoGrant,
} from 'livekit-server-sdk';
import type { MediaRoomProviderPort } from '../application/ports/media-room-provider.port';
import type { CallKind } from '../domain/call.types';

@Injectable()
export class LiveKitMediaRoomAdapter implements MediaRoomProviderPort {
  constructor(private readonly config: ConfigService) {}

  async createJoinCredential(input: {
    roomName: string;
    userId: string;
    displayName: string;
    kind: CallKind;
  }) {
    const serverUrl = this.config.get<string>('LIVEKIT_URL');
    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const apiSecret = this.config.get<string>('LIVEKIT_API_SECRET');
    if (!serverUrl || !apiKey || !apiSecret) {
      throw new ServiceUnavailableException(
        'Le service d’appel n’est pas configuré.',
      );
    }
    const accessToken = new AccessToken(apiKey, apiSecret, {
      identity: input.userId,
      name: input.displayName,
      ttl: '3m',
    });
    const grant: VideoGrant = {
      room: input.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources:
        input.kind === 'VIDEO'
          ? [TrackSource.CAMERA, TrackSource.MICROPHONE]
          : [TrackSource.MICROPHONE],
    };
    accessToken.addGrant(grant);
    return { serverUrl, token: await accessToken.toJwt() };
  }

  async countParticipants(roomName: string): Promise<number | null> {
    const serverUrl = this.config.get<string>('LIVEKIT_URL');
    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const apiSecret = this.config.get<string>('LIVEKIT_API_SECRET');
    if (!serverUrl || !apiKey || !apiSecret) return null;
    try {
      const rooms = new RoomServiceClient(
        serverUrl.replace(/^ws/, 'http'),
        apiKey,
        apiSecret,
        { requestTimeout: 4 },
      );
      // LiveKit deletes an empty room: an unknown room has nobody in it.
      const [room] = await rooms.listRooms([roomName]);
      if (!room) return 0;
      return (await rooms.listParticipants(roomName)).length;
    } catch {
      return null;
    }
  }
}
