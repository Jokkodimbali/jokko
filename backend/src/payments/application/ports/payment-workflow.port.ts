import { type Payment } from '../../domain/entities/payment.entity';

export const PAYMENT_WORKFLOW_PORT = Symbol('PAYMENT_WORKFLOW_PORT');

export type PaymentReservationPaidWorkflowResult = {
  reservationId: string;
  clientId: string;
  professionalUserId: string;
  serviceName: string;
};

export type PaymentReservationWorkflowOutcome =
  /** The reservation just moved to PAYEE_SEQUESTRE: notify the parties. */
  | { kind: 'paid'; result: PaymentReservationPaidWorkflowResult }
  /** Already paid (replayed webhook / reconciliation): nothing to do. */
  | { kind: 'already_paid' }
  /**
   * The money was captured but the reservation can no longer be paid
   * (cancelled, no-show...). The payment needs a manual/automatic refund.
   */
  | { kind: 'not_payable'; reservationStatus: string }
  | { kind: 'reservation_missing' };

export interface PaymentWorkflowPort {
  /**
   * Idempotent and race-safe: the reservation only moves from CONFIRMEE to
   * PAYEE_SEQUESTRE, never resurrecting a cancelled or finished reservation.
   */
  markReservationAsPaid(
    payment: Payment,
  ): Promise<PaymentReservationWorkflowOutcome>;
}
