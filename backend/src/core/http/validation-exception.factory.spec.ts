import { buildValidationException } from './validation-exception.factory';

function messagesFor(constraints: Record<string, string>): string[] {
  const exception = buildValidationException([
    { property: 'field', constraints },
  ]);
  return (exception.getResponse() as { message: string[] }).message;
}

describe('buildValidationException', () => {
  it.each([
    'allergies must contain no more than 30 elements',
    'each value in allergies must be a string',
    'allergies should not be empty',
  ])('replaces the English default "%s"', (message) => {
    expect(messagesFor({ rule: message })).toEqual([
      'La valeur du champ "allergies" est invalide.',
    ]);
  });

  it('keeps a French message as written', () => {
    const message = 'Le nom est obligatoire.';

    expect(messagesFor({ rule: message })).toEqual([message]);
  });
});
