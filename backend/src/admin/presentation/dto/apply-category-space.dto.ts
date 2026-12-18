import { TypeEspaceProfessionnel } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';

export class ApplyCategorySpaceDto {
  @ApiProperty({
    enum: TypeEspaceProfessionnel,
    description:
      'Type d’espace à appliquer à toutes les sous-catégories de la catégorie.',
  })
  @IsEnum(TypeEspaceProfessionnel)
  professionalSpaceType!: TypeEspaceProfessionnel;
}
