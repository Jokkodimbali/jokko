import { DomainError } from '../../../shared/domain/errors/domain-error';

export class NegotiationDomainError extends DomainError {
  constructor(code: string, message: string) {
    super(code, message);
  }

  static amountInvalid(): NegotiationDomainError {
    return new NegotiationDomainError(
      'NEGOTIATIONS_AMOUNT_INVALID',
      'Le montant négocie doit être strictement positif.',
    );
  }

  static wrongTurn(): NegotiationDomainError {
    return new NegotiationDomainError(
      'NEGOTIATIONS_WRONG_TURN',
      'Cette action nest pas autorisée pour le tour de négociation actuel.',
    );
  }

  static alreadyClosed(): NegotiationDomainError {
    return new NegotiationDomainError(
      'NEGOTIATIONS_ALREADY_CLOSED',
      'Cette negotiation est déjà clôturée.',
    );
  }

  static acceptedRequired(): NegotiationDomainError {
    return new NegotiationDomainError(
      'NEGOTIATIONS_ACCEPTED_REQUIRED',
      'La negotiation doit être acceptée avant de créer une réservation.',
    );
  }

  static alreadyConverted(): NegotiationDomainError {
    return new NegotiationDomainError(
      'NEGOTIATIONS_ALREADY_CONVERTED',
      'Cette negotiation est déjà liée à une réservation.',
    );
  }
}
