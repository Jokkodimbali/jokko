import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpsertMyProfessionalExpertiseDto {
  @ApiProperty({
    description: 'Expertise ou acte professionnel à ajouter ou à retirer.',
    example: 'Chirurgie dentaire pédiatrique',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;
}
