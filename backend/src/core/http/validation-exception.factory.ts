import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { appMessage } from './app-http.exception';
import { VALIDATION_MESSAGES } from './app-messages';
import { resolveValidationMessage } from '../messages/validation-message.catalog';

// class-validator writes its default messages in English ("x must be a
// string"): users only ever read French, so name the field instead.
const DEFAULT_ENGLISH_MESSAGE =
  /^(?:each value in )?(?:nested property )?([\w.]+) (?:must|should|has to|is not) /;

function normalizeValidationMessage(message: string): string {
  if (message.includes('should not exist')) {
    return resolveValidationMessage(VALIDATION_MESSAGES.NON_WHITELISTED_FIELD);
  }

  const resolved = resolveValidationMessage(message);
  const field = DEFAULT_ENGLISH_MESSAGE.exec(resolved)?.[1];
  return field ? `La valeur du champ "${field}" est invalide.` : resolved;
}

function flattenValidationErrors(
  errors: ValidationError[],
  accumulator: string[],
): void {
  for (const error of errors) {
    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        accumulator.push(normalizeValidationMessage(message));
      }
    }

    if (error.children?.length) {
      flattenValidationErrors(error.children, accumulator);
    }
  }
}

export function buildValidationException(
  errors: ValidationError[],
): BadRequestException {
  const validationEntry = appMessage('VALIDATION_REQUEST_INVALID');
  const messages: string[] = [];
  flattenValidationErrors(errors, messages);

  return new BadRequestException({
    message: messages.length > 0 ? messages : [validationEntry.message],
    errorCode: validationEntry.code,
  });
}
