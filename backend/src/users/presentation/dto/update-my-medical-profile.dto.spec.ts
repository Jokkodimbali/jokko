import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateMyMedicalProfileDto } from './update-my-medical-profile.dto';

describe('UpdateMyMedicalProfileDto', () => {
  async function errorsFor(payload: Record<string, unknown>) {
    return validate(plainToInstance(UpdateMyMedicalProfileDto, payload));
  }

  it('accepts a long list instead of silently dropping the end of it', async () => {
    const allergies = Array.from({ length: 20 }, (_, index) => `A${index}`);
    const dto = plainToInstance(UpdateMyMedicalProfileDto, { allergies });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.allergies).toHaveLength(20);
  });

  it('rejects a list that is too long rather than truncating it', async () => {
    const allergies = Array.from({ length: 31 }, (_, index) => `A${index}`);

    const errors = await errorsFor({ allergies });

    expect(errors.map((error) => error.property)).toContain('allergies');
  });

  it('applies the same limit to conditions', async () => {
    const conditions = Array.from({ length: 31 }, (_, index) => `C${index}`);

    const errors = await errorsFor({ conditions });

    expect(errors.map((error) => error.property)).toContain('conditions');
  });
});
