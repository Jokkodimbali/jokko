import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UploadMyProfessionalCredentialDto {
  @ApiPropertyOptional({
    description: 'Titre du diplôme ou certificat.',
    example: 'Diplôme de médecine générale',
  })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @ApiPropertyOptional({
    description: 'Établissement ayant delivre le document.',
    example: 'Université Cheikh Anta Diop',
  })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  institution?: string;

  @ApiPropertyOptional({
    description: 'Promotion ou année d obtention.',
    example: '2021',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  graduationYear?: string;

  @ApiPropertyOptional({
    description: 'Numéro de référence du document.',
    example: 'REF-MED-2021-0042',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNumber?: string;
}
