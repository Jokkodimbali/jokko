import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleAuth } from 'google-auth-library';
import { TECHNICAL_MESSAGES } from '../../../core/messages/technical-message.catalog';
import {
  type NotificationDeliveryResult,
  type PushNotificationSenderPort,
  type SendPushNotificationInput,
} from '../../application/ports/notification-delivery.port';

const FCM_TIMEOUT_MS = 10_000;

/**
 * FCM answers 404 UNREGISTERED when the app was uninstalled or the device
 * token was rotated, and 400 when the token itself is malformed. Either way it
 * will never work again and should be forgotten.
 */
export function isUnregisteredToken(status: number, body: string): boolean {
  if (status === 404) return true;
  if (/UNREGISTERED/.test(body)) return true;
  return status === 400 && /registration token/i.test(body);
}

@Injectable()
export class FcmPushNotificationAdapter implements PushNotificationSenderPort {
  private readonly logger = new Logger(FcmPushNotificationAdapter.name);
  private cachedAuth: { key: string; auth: GoogleAuth } | null = null;

  constructor(private readonly configService: ConfigService) {}

  async sendPush(
    input: SendPushNotificationInput,
  ): Promise<NotificationDeliveryResult> {
    const projectId = this.configService.get<string>('FCM_PROJECT_ID');
    const clientEmail = this.configService.get<string>('FCM_CLIENT_EMAIL');
    const privateKey = this.normalizePrivateKey(
      this.configService.get<string>('FCM_PRIVATE_KEY'),
    );

    if (!projectId || !clientEmail || !privateKey) {
      return {
        status: 'CONFIGURATION_MANQUANTE',
        provider: 'fcm',
        error:
          TECHNICAL_MESSAGES.NOTIFICATION_FCM_PROVIDER_CONFIGURATION_MISSING,
      };
    }

    try {
      const client = await this.getAuth(clientEmail, privateKey).getClient();
      const accessToken = await client.getAccessToken();
      const token = accessToken.token;

      if (!token) {
        return {
          status: 'ECHEC',
          provider: 'fcm',
          error: TECHNICAL_MESSAGES.NOTIFICATION_FCM_TOKEN_MISSING,
        };
      }

      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          // A slow provider must not hold the business request that triggered
          // the notification.
          signal: AbortSignal.timeout(FCM_TIMEOUT_MS),
          body: JSON.stringify({
            message: {
              token: input.token,
              notification: {
                title: input.title,
                body: input.body,
              },
              data: this.toFcmData(input.data),
            },
          }),
        },
      );

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(
          TECHNICAL_MESSAGES.NOTIFICATION_FCM_FAILED(errorText),
        );
        return {
          status: 'ECHEC',
          provider: 'fcm',
          error: errorText,
          invalidToken: isUnregisteredToken(response.status, errorText),
        };
      }

      const responseBody = (await response.json()) as { name?: string };
      return {
        status: 'ENVOYE',
        provider: 'fcm',
        providerMessageId: responseBody.name ?? null,
        error: null,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : JSON.stringify(error);
      this.logger.error(
        TECHNICAL_MESSAGES.NOTIFICATION_FCM_FAILED(errorMessage),
      );
      return {
        status: 'ECHEC',
        provider: 'fcm',
        error: errorMessage,
      };
    }
  }

  /** Reuse one client: it caches the OAuth access token between pushes. */
  private getAuth(clientEmail: string, signingKey: string): GoogleAuth {
    const cacheKey = `${clientEmail}:${signingKey.length}`;
    if (this.cachedAuth?.key !== cacheKey) {
      this.cachedAuth = {
        key: cacheKey,
        auth: new GoogleAuth({
          credentials: { client_email: clientEmail, private_key: signingKey },
          scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
        }),
      };
    }
    return this.cachedAuth.auth;
  }

  private normalizePrivateKey(value?: string): string {
    return value?.replace(/\\n/g, '\n') ?? '';
  }

  private toFcmData(
    data?: Record<string, unknown> | null,
  ): Record<string, string> {
    if (!data) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(data).map(([key, value]) => [key, String(value)]),
    );
  }
}
