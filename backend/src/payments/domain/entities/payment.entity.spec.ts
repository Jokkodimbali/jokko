import { Payment } from './payment.entity';
import { PaymentAmount } from '../value-objects/payment-amount.vo';
import {
  EscrowStatus,
  PaymentMethod,
  PaymentStatus,
} from '../value-objects/payment-types.vo';

const MINUTE = 60 * 1000;

const create = (amount = 10_000) =>
  Payment.create({
    id: 'payment-1',
    bookingId: 'booking-1',
    clientId: 'client-1',
    professionalId: 'professional-1',
    method: PaymentMethod.WAVE,
    amount: PaymentAmount.create(amount),
  });

const reconstitute = (
  status: PaymentStatus,
  updatedAt = new Date(),
  escrowStatus = EscrowStatus.LOCKED,
) =>
  Payment.reconstitute({
    id: 'payment-1',
    bookingId: 'booking-1',
    clientId: 'client-1',
    professionalId: 'professional-1',
    method: PaymentMethod.WAVE,
    status,
    escrowStatus,
    amount: 10_000,
    commissionAmount: 1_000,
    netAmount: 9_000,
    transactionReference: null,
    gatewayReference: 'gateway-1',
    processedAt: null,
    escrowReleasedAt: null,
    disputedAt: null,
    refundReason: null,
    createdAt: new Date(),
    updatedAt,
  });

describe('Payment', () => {
  describe('commission', () => {
    it('rounds the commission to a whole FCFA and keeps gross = commission + net', () => {
      const payment = create(15_005);
      expect(Number.isInteger(payment.commissionAmount.getValue())).toBe(true);
      expect(
        payment.commissionAmount.getValue() + payment.netAmount.getValue(),
      ).toBe(15_005);
    });
  });

  describe('settled payments never regress', () => {
    it.each([PaymentStatus.SUCCESS, PaymentStatus.REFUNDED])(
      'refuses FAILED and CANCELLED once %s',
      (status) => {
        expect(() => reconstitute(status).markAsFailed()).toThrow();
        expect(() => reconstitute(status).markAsCancelled()).toThrow();
      },
    );

    it('refuses to capture a payment that was refunded', () => {
      expect(() =>
        reconstitute(PaymentStatus.REFUNDED).markAsSuccess('ref'),
      ).toThrow();
    });

    it('treats a second capture as a no-op', () => {
      const payment = reconstitute(PaymentStatus.SUCCESS);
      payment.markAsSuccess('ref');
      expect(payment.getDomainEvents()).toHaveLength(0);
    });
  });

  describe('retryAttempt', () => {
    const retry = (payment: Payment, now?: Date) =>
      payment.retryAttempt({
        method: PaymentMethod.ORANGE_MONEY,
        staleAfterMs: 30 * MINUTE,
        now,
      });

    it('restarts a failed payment with the new method and a clean slate', () => {
      const payment = reconstitute(PaymentStatus.FAILED);
      retry(payment);
      expect(payment.status).toBe(PaymentStatus.PENDING);
      expect(payment.method).toBe(PaymentMethod.ORANGE_MONEY);
      expect(payment.gatewayReference).toBeNull();
      expect(payment.getDomainEvents()).toHaveLength(1);
    });

    it('restarts an attempt abandoned for more than the stale delay', () => {
      const payment = reconstitute(
        PaymentStatus.PROCESSING,
        new Date(Date.now() - 31 * MINUTE),
      );
      retry(payment);
      expect(payment.status).toBe(PaymentStatus.PENDING);
    });

    it('refuses while a recent attempt is running', () => {
      expect(() => retry(reconstitute(PaymentStatus.PROCESSING))).toThrow(
        expect.objectContaining({ code: 'PAYMENT_IN_PROGRESS' }),
      );
    });

    it.each([PaymentStatus.SUCCESS, PaymentStatus.REFUNDED])(
      'refuses a %s payment',
      (status) => {
        expect(() => retry(reconstitute(status))).toThrow(
          expect.objectContaining({ code: 'PAYMENT_ALREADY_PROCESSED' }),
        );
      },
    );
  });

  describe('escrow contestation window', () => {
    it('is opened once and not extended by a replay', () => {
      const payment = reconstitute(PaymentStatus.SUCCESS);
      const first = new Date(Date.now() + 1000);
      payment.scheduleEscrowRelease(first);
      payment.scheduleEscrowRelease(new Date(Date.now() + 999_999));
      expect(payment.escrowReleasableAt).toBe(first);
    });

    it('is elapsed only once its date has passed', () => {
      const payment = reconstitute(PaymentStatus.SUCCESS);
      expect(payment.isEscrowReleaseWindowElapsed()).toBe(false);
      payment.scheduleEscrowRelease(new Date(Date.now() + 10_000));
      expect(payment.isEscrowReleaseWindowElapsed()).toBe(false);
      expect(
        payment.isEscrowReleaseWindowElapsed(new Date(Date.now() + 20_000)),
      ).toBe(true);
    });

    it('is not opened on funds that are already released', () => {
      const payment = reconstitute(
        PaymentStatus.SUCCESS,
        new Date(),
        EscrowStatus.RELEASED,
      );
      payment.scheduleEscrowRelease(new Date());
      expect(payment.escrowReleasableAt).toBeNull();
    });
  });
});
