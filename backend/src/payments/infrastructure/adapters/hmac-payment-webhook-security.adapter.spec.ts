import { createHmac } from 'node:crypto';
import { HmacPaymentWebhookSecurityAdapter } from './hmac-payment-webhook-security.adapter';

const SIGNING_KEY = 'test-signing-key-with-enough-length-0123456789';

const adapterFor = (values: Record<string, string | undefined>) =>
  new HmacPaymentWebhookSecurityAdapter({
    get: (key: string) => values[key],
  } as never);

const sign = (timestamp: string, body: string) =>
  createHmac('sha256', SIGNING_KEY)
    .update(`${timestamp}.${body}`)
    .digest('hex');

describe('HmacPaymentWebhookSecurityAdapter', () => {
  const body = '{"gatewayReference":"ref","status":"completed"}';
  const now = () => String(Math.floor(Date.now() / 1000));

  it('accepts a correctly signed, fresh payload', () => {
    const adapter = adapterFor({ PAYMENT_WEBHOOK_SECRET: SIGNING_KEY });
    const timestamp = now();
    expect(
      adapter.verifySignature({
        rawPayload: body,
        timestamp,
        signature: sign(timestamp, body),
      }),
    ).toBe(true);
  });

  it('rejects a payload altered after signing', () => {
    const adapter = adapterFor({ PAYMENT_WEBHOOK_SECRET: SIGNING_KEY });
    const timestamp = now();
    expect(
      adapter.verifySignature({
        rawPayload: body.replace('completed', 'failed'),
        timestamp,
        signature: sign(timestamp, body),
      }),
    ).toBe(false);
  });

  it('rejects a replayed payload outside the 5 minute window', () => {
    const adapter = adapterFor({ PAYMENT_WEBHOOK_SECRET: SIGNING_KEY });
    const timestamp = String(Math.floor(Date.now() / 1000) - 3600);
    expect(
      adapter.verifySignature({
        rawPayload: body,
        timestamp,
        signature: sign(timestamp, body),
      }),
    ).toBe(false);
  });

  it.each([undefined, '', 'not-hex!', 'abc'])(
    'rejects a missing or malformed signature (%s)',
    (signature) => {
      const adapter = adapterFor({ PAYMENT_WEBHOOK_SECRET: SIGNING_KEY });
      expect(
        adapter.verifySignature({
          rawPayload: body,
          timestamp: now(),
          signature,
        }),
      ).toBe(false);
    },
  );

  it('accepts unsigned webhooks only while the gateway is simulated', () => {
    expect(
      adapterFor({ PAYMENT_GATEWAY_MODE: 'mock' }).verifySignature({
        rawPayload: body,
      }),
    ).toBe(true);
  });

  it('rejects unsigned webhooks against a real gateway', () => {
    expect(
      adapterFor({ PAYMENT_GATEWAY_MODE: 'external' }).verifySignature({
        rawPayload: body,
      }),
    ).toBe(false);
    expect(
      adapterFor({ NODE_ENV: 'production' }).verifySignature({
        rawPayload: body,
      }),
    ).toBe(false);
  });
});
