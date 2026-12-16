export const PAYMENT_IDEMPOTENCY_PORT = Symbol('PAYMENT_IDEMPOTENCY_PORT');

export type PaymentInitiationCache = {
  paymentId: string;
  paymentUrl: string;
  gatewayReference: string;
};

export type PaymentIdempotencyBeginResult =
  /** The caller owns the key and may run the operation. */
  | { outcome: 'acquired' }
  /** The same request already completed: return its stored response. */
  | { outcome: 'replay'; response: PaymentInitiationCache }
  /** Another identical request is genuinely still running. */
  | { outcome: 'in_progress' }
  /** The key was used with a different request payload. */
  | { outcome: 'conflict' };

export interface PaymentIdempotencyPort {
  /**
   * Atomically claims `key` (unique in the database). A key left behind by a
   * failed attempt, an expired key or a crashed in-flight request (no progress
   * for `staleAfterMs`) is taken over instead of locking the user out.
   */
  begin(params: {
    key: string;
    scope: string;
    requestHash: string;
    expiresAt: Date;
    staleAfterMs: number;
  }): Promise<PaymentIdempotencyBeginResult>;
  complete(key: string, response: PaymentInitiationCache): Promise<void>;
  fail(key: string): Promise<void>;
}
