import { createHmac } from 'node:crypto';

/** Signs a webhook body the way the payment provider would. */
export function signWebhook(body: object): Record<string, string> {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return {};

  const timestamp = String(Math.floor(Date.now() / 1000));
  return {
    'x-webhook-timestamp': timestamp,
    'x-webhook-signature': createHmac('sha256', secret)
      .update(`${timestamp}.${JSON.stringify(body)}`)
      .digest('hex'),
  };
}
