import { TypeEspaceProfessionnel } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

export class UpdateServiceSubCategoryDto {
  @ApiProperty({
    enum: TypeEspaceProfessionnel,
    nullable: true,
    required: false,
    description:
      'Type d’espace spécifique, ou null pour hériter de la catégorie.',
  })
  @IsOptional()
  @IsEnum(TypeEspaceProfessionnel)
  professionalSpaceType?: TypeEspaceProfessionnel | null;
}
