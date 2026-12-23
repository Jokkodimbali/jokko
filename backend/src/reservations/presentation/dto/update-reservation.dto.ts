import {
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsUUID,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { VALIDATION_MESSAGES } from '../../../core/http/app-messages';
import { API_DOCS } from '../../../core/messages/api-docs.messages';

export class CancelReservationDto {
  @ApiPropertyOptional({
    description: API_DOCS.reservations.cancelReasonField,
    example: 'Le client n’est plus disponible à cette heure.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000, {
    message: VALIDATION_MESSAGES.RESERVATION_CANCEL_REASON_MAX,
  })
  reason?: string;
}

export class RescheduleReservationDto {
  @ApiProperty({
    description: API_DOCS.reservations.newDateTimeField,
    example: '2026-05-03T14:30:00.000Z',
  })
  @IsDateString({}, { message: VALIDATION_MESSAGES.RESERVATION_DATE_INVALID })
  newDateTime!: string;
}

export class ProposeReservationPriceAdjustmentDto {
  @ApiProperty({
    description: API_DOCS.reservations.proposedPriceField,
    example: 32000,
  })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    {
      message: VALIDATION_MESSAGES.RESERVATION_PRICE_ADJUSTMENT_AMOUNT_INVALID,
    },
  )
  @Min(1, {
    message: VALIDATION_MESSAGES.RESERVATION_PRICE_ADJUSTMENT_AMOUNT_MIN,
  })
  @Max(100000000, {
    message: VALIDATION_MESSAGES.RESERVATION_PRICE_ADJUSTMENT_AMOUNT_MAX,
  })
  proposedPrice!: number;

  @ApiPropertyOptional({
    description: API_DOCS.reservations.priceAdjustmentReasonField,
    example: 'Des pièces supplémentaires doivent être remplacées sur place.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000, {
    message: VALIDATION_MESSAGES.RESERVATION_PRICE_ADJUSTMENT_REASON_MAX,
  })
  reason?: string;
}

export class CompleteReservationPrescriptionDto {
  @ApiPropertyOptional({
    description:
      'Actes médicaux saisis par le médecin pendant la consultation.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  acts?: string[];

  @ApiPropertyOptional({
    description: 'Vaccins administres pendant la consultation.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  vaccines?: string[];

  @ApiPropertyOptional({
    description: 'Traitements prescrits au client.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  treatments?: string[];
}

export class ParcelQuoteDto {
  @ApiProperty()
  @IsUUID()
  serviceId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(180)
  pickupAddress!: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(180)
  dropoffAddress!: string;
}

export class ParcelCheckpointDto {
  @ApiPropertyOptional({
    description: 'Code présenté au livreur (livraisons de colis uniquement).',
    example: '482913',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  parcelCode?: string;
}

export class CompleteReservationDto extends ParcelCheckpointDto {
  @ApiPropertyOptional({
    description: 'Ordonnance médicale à synchroniser avec le client.',
    type: CompleteReservationPrescriptionDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CompleteReservationPrescriptionDto)
  prescription?: CompleteReservationPrescriptionDto;
}

export class SubmitReservationReviewDto {
  @ApiProperty({
    description: API_DOCS.reservations.reviewRatingField,
    example: 5,
  })
  @IsNumber(
    { maxDecimalPlaces: 0 },
    {
      message: VALIDATION_MESSAGES.RESERVATION_REVIEW_RATING_INVALID,
    },
  )
  @Min(1, {
    message: VALIDATION_MESSAGES.RESERVATION_REVIEW_RATING_MIN,
  })
  @Max(5, {
    message: VALIDATION_MESSAGES.RESERVATION_REVIEW_RATING_MAX,
  })
  rating!: number;

  @ApiPropertyOptional({
    description: API_DOCS.reservations.reviewCommentField,
    example: 'Intervention rapide, propre et très professionnelle.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000, {
    message: VALIDATION_MESSAGES.RESERVATION_REVIEW_MAX,
  })
  review?: string;
}
