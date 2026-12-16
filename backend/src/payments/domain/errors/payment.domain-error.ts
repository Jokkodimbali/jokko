import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from '../../../shared/domain/errors/domain-error';
import { domainMessage } from '../../../core/messages/domain-message.catalog';

export class PaymentDomainError extends ValidationError {
  constructor(code: string, message: string) {
    super(code, message);
  }

  static invalidAmount(reason: string): PaymentDomainError {
    return new PaymentDomainError(
      'PAYMENT_INVALID_AMOUNT',
      domainMessage('PAYMENT_INVALID_AMOUNT', { reason }),
    );
  }

  static invalidAmountNotNumeric(): PaymentDomainError {
    return PaymentDomainError.invalidAmount(
      domainMessage('PAYMENT_AMOUNT_NOT_NUMERIC'),
    );
  }

  static invalidAmountNegative(): PaymentDomainError {
    return PaymentDomainError.invalidAmount(
      domainMessage('PAYMENT_AMOUNT_NEGATIVE'),
    );
  }

  static invalidAmountTooHigh(): PaymentDomainError {
    return PaymentDomainError.invalidAmount(
      domainMessage('PAYMENT_AMOUNT_TOO_HIGH'),
    );
  }

  static invalidAmountResultNegative(): PaymentDomainError {
    return PaymentDomainError.invalidAmount(
      domainMessage('PAYMENT_AMOUNT_RESULT_NEGATIVE'),
    );
  }

  static invalidAmountDivisionByZero(): PaymentDomainError {
    return PaymentDomainError.invalidAmount(
      domainMessage('PAYMENT_AMOUNT_DIVISION_BY_ZERO'),
    );
  }

  static invalidReference(reason: string): PaymentDomainError {
    return new PaymentDomainError(
      'PAYMENT_INVALID_REFERENCE',
      domainMessage('PAYMENT_INVALID_REFERENCE', { reason }),
    );
  }

  static invalidReferenceLength(): PaymentDomainError {
    return PaymentDomainError.invalidReference(
      domainMessage('PAYMENT_REFERENCE_LENGTH_INVALID'),
    );
  }

  static invalidReferenceFormat(): PaymentDomainError {
    return PaymentDomainError.invalidReference(
      domainMessage('PAYMENT_REFERENCE_FORMAT_INVALID'),
    );
  }

  static insufficientFunds(
    requested: number,
    available: number,
  ): PaymentDomainError {
    return new PaymentDomainError(
      'PAYMENT_INSUFFICIENT_FUNDS',
      domainMessage('PAYMENT_INSUFFICIENT_FUNDS', { requested, available }),
    );
  }

  static invalidMethod(method: string): ValidationError {
    return new ValidationError(
      'PAYMENT_INVALID_METHOD',
      domainMessage('PAYMENT_INVALID_METHOD', { method }),
    );
  }

  static alreadyProcessed(): ConflictError {
    return new ConflictError(
      'PAYMENT_ALREADY_PROCESSED',
      domainMessage('PAYMENT_ALREADY_PROCESSED'),
    );
  }

  static paymentInProgress(): ConflictError {
    return new ConflictError(
      'PAYMENT_IN_PROGRESS',
      domainMessage('PAYMENT_IN_PROGRESS'),
    );
  }

  static concurrentUpdate(): ConflictError {
    return new ConflictError(
      'PAYMENT_CONCURRENT_UPDATE',
      domainMessage('PAYMENT_CONCURRENT_UPDATE'),
    );
  }

  static invalidAmountNotWholeXof(): PaymentDomainError {
    return new PaymentDomainError(
      'PAYMENT_AMOUNT_NOT_WHOLE_XOF',
      domainMessage('PAYMENT_AMOUNT_NOT_WHOLE_XOF'),
    );
  }

  static escrowReleaseWindowNotElapsed(): ConflictError {
    return new ConflictError(
      'ESCROW_RELEASE_WINDOW_NOT_ELAPSED',
      domainMessage('ESCROW_RELEASE_WINDOW_NOT_ELAPSED'),
    );
  }

  static withdrawalProviderNotConfigured(): ConflictError {
    return new ConflictError(
      'WITHDRAWAL_PROVIDER_NOT_CONFIGURED',
      domainMessage('WITHDRAWAL_PROVIDER_NOT_CONFIGURED'),
    );
  }

  static idempotencyKeyRequired(): ValidationError {
    return new ValidationError(
      'PAYMENT_IDEMPOTENCY_KEY_REQUIRED',
      domainMessage('PAYMENT_IDEMPOTENCY_KEY_REQUIRED'),
    );
  }

  static idempotencyConflict(): ConflictError {
    return new ConflictError(
      'PAYMENT_IDEMPOTENCY_CONFLICT',
      domainMessage('PAYMENT_IDEMPOTENCY_CONFLICT'),
    );
  }

  static idempotencyInProgress(): ConflictError {
    return new ConflictError(
      'PAYMENT_IDEMPOTENCY_IN_PROGRESS',
      domainMessage('PAYMENT_IDEMPOTENCY_IN_PROGRESS'),
    );
  }

  static escrowAlreadyReleased(): ConflictError {
    return new ConflictError(
      'ESCROW_ALREADY_RELEASED',
      domainMessage('ESCROW_ALREADY_RELEASED'),
    );
  }

  static escrowAlreadyDisputed(): ConflictError {
    return new ConflictError(
      'ESCROW_ALREADY_DISPUTED',
      domainMessage('ESCROW_ALREADY_DISPUTED'),
    );
  }

  static escrowReleaseProfessionalOnly(): ValidationError {
    return new ValidationError(
      'ESCROW_RELEASE_PROFESSIONAL_ONLY',
      domainMessage('ESCROW_RELEASE_PROFESSIONAL_ONLY'),
    );
  }

  static escrowReleaseRequiresCompletedReservation(): ConflictError {
    return new ConflictError(
      'ESCROW_RELEASE_REQUIRES_COMPLETED_RESERVATION',
      domainMessage('ESCROW_RELEASE_REQUIRES_COMPLETED_RESERVATION'),
    );
  }

  static escrowReleaseForbiddenDuringDispute(): ConflictError {
    return new ConflictError(
      'ESCROW_RELEASE_FORBIDDEN_DURING_DISPUTE',
      domainMessage('ESCROW_RELEASE_FORBIDDEN_DURING_DISPUTE'),
    );
  }

  static withdrawalTooSoon(hoursRemaining: number): ValidationError {
    return new ValidationError(
      'WITHDRAWAL_TOO_SOON',
      domainMessage('WITHDRAWAL_TOO_SOON', { hoursRemaining }),
    );
  }

  static withdrawalAmountTooLow(
    minimum: number,
    requested: number,
  ): ValidationError {
    return new ValidationError(
      'WITHDRAWAL_AMOUNT_TOO_LOW',
      domainMessage('WITHDRAWAL_AMOUNT_TOO_LOW', { minimum, requested }),
    );
  }

  static withdrawalAmountTooHigh(
    maximum: number,
    requested: number,
  ): ValidationError {
    return new ValidationError(
      'WITHDRAWAL_AMOUNT_TOO_HIGH',
      domainMessage('WITHDRAWAL_AMOUNT_TOO_HIGH', { maximum, requested }),
    );
  }

  static paymentNotFound(paymentId: string): NotFoundError {
    return new NotFoundError(
      'PAYMENT_NOT_FOUND',
      domainMessage('PAYMENT_NOT_FOUND', { paymentId }),
    );
  }

  static escrowNotFound(paymentId: string): NotFoundError {
    return new NotFoundError(
      'ESCROW_NOT_FOUND',
      domainMessage('ESCROW_NOT_FOUND', { paymentId }),
    );
  }

  static gatewayError(details: string): ValidationError {
    return new ValidationError(
      'PAYMENT_GATEWAY_ERROR',
      domainMessage('PAYMENT_GATEWAY_ERROR', { details }),
    );
  }

  static gatewayUnknownError(): ValidationError {
    return PaymentDomainError.gatewayError(
      domainMessage('PAYMENT_GATEWAY_UNKNOWN_ERROR'),
    );
  }

  static failedByProvider(): ValidationError {
    return PaymentDomainError.gatewayError(
      domainMessage('PAYMENT_FAILED_BY_PROVIDER'),
    );
  }

  static unauthorizedAccess(paymentId: string): ValidationError {
    return new ValidationError(
      'PAYMENT_UNAUTHORIZED_ACCESS',
      domainMessage('PAYMENT_UNAUTHORIZED_ACCESS', { paymentId }),
    );
  }

  static withdrawalNotFound(withdrawalId: string): NotFoundError {
    return new NotFoundError(
      'WITHDRAWAL_NOT_FOUND',
      domainMessage('WITHDRAWAL_NOT_FOUND', { withdrawalId }),
    );
  }

  static withdrawalAlreadyProcessed(status: string): ConflictError {
    return new ConflictError(
      'WITHDRAWAL_ALREADY_PROCESSED',
      domainMessage('WITHDRAWAL_ALREADY_PROCESSED', { status }),
    );
  }

  static invalidWebhookSignature(): ValidationError {
    return new ValidationError(
      'PAYMENT_INVALID_WEBHOOK_SIGNATURE',
      domainMessage('PAYMENT_INVALID_WEBHOOK_SIGNATURE'),
    );
  }
}
