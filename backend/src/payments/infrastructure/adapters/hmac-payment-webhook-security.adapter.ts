import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { type PaymentWebhookSecurityPort } from '../../application/ports/payment-webhook-security.port';

const FIVE_MINUTES_IN_SECONDS = 300;
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

@Injectable()
export class HmacPaymentWebhookSecurityAdapter implements PaymentWebhookSecurityPort {
  constructor(private readonly configService: ConfigService) {}

  verifySignature(params: {
    rawPayload: string;
    signature?: string;
    timestamp?: string;
  }): boolean {
    const signingKey = this.configService.get<string>('PAYMENT_WEBHOOK_SECRET');
    if (!signingKey) {
      // Without a signing key anyone could mark a payment as paid: only the
      // mock gateway (no real money involved) may run unsigned.
      return this.isMockGateway();
    }

    if (!params.signature || !params.timestamp) {
      return false;
    }

    const timestamp = Number(params.timestamp);
    if (!Number.isFinite(timestamp)) {
      return false;
    }

    const nowInSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowInSeconds - timestamp) > FIVE_MINUTES_IN_SECONDS) {
      return false;
    }

    if (!HEX_PATTERN.test(params.signature)) {
      return false;
    }

    const signedPayload = `${params.timestamp}.${params.rawPayload}`;
    const expected = createHmac('sha256', signingKey)
      .update(signedPayload)
      .digest('hex');

    const expectedBuffer = Buffer.from(expected, 'hex');
    const receivedBuffer = Buffer.from(params.signature, 'hex');

    if (expectedBuffer.length !== receivedBuffer.length) {
      return false;
    }

    return timingSafeEqual(expectedBuffer, receivedBuffer);
  }

  private isMockGateway(): boolean {
    const mode =
      this.configService.get<string>('PAYMENT_GATEWAY_MODE') ??
      (this.configService.get<string>('NODE_ENV') === 'production'
        ? 'external'
        : 'mock');
    return mode === 'mock';
  }
}
