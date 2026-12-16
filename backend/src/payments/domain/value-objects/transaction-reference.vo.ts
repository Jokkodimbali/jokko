import { randomBytes } from 'node:crypto';
import { PaymentDomainError } from '../errors/payment.domain-error';

export class TransactionReference {
  private constructor(private readonly value: string) {}

  static create(raw: string | null | undefined): TransactionReference | null {
    if (!raw) {
      return null;
    }

    const normalized = raw.trim();

    if (normalized.length < 10 || normalized.length > 100) {
      throw PaymentDomainError.invalidReferenceLength();
    }

    const validPattern = /^[A-Za-z0-9_-]+$/;
    if (!validPattern.test(normalized)) {
      throw PaymentDomainError.invalidReferenceFormat();
    }

    return new TransactionReference(normalized);
  }

  static generate(prefix: string = 'TXN'): TransactionReference {
    const timestamp = Date.now();
    // CSPRNG: references must not be guessable (they are used to look
    // payments up from webhooks).
    const random = randomBytes(6).toString('hex').toUpperCase();
    const reference = `${prefix}_${timestamp}_${random}`;
    return new TransactionReference(reference);
  }

  getValue(): string {
    return this.value;
  }

  equals(other: TransactionReference): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
