import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { VALIDATION_MESSAGES } from '../../../core/http/app-messages';
import { API_DOCS } from '../../../core/messages/api-docs.messages';

export class CreateConversationDto {
  @IsOptional()
  @IsBoolean()
  support?: boolean;

  @ApiProperty({
    description: API_DOCS.messaging.reservationIdField,
    format: 'uuid',
    example: '650e8400-e29b-41d4-a716-446655440001',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: VALIDATION_MESSAGES.MESSAGING_RESERVATION_ID_FORMAT })
  reservationId?: string;

  @ApiProperty({
    description:
      'Identifiant de la négociation pour ouvrir une discussion avant réservation.',
    format: 'uuid',
    example: '850e8400-e29b-41d4-a716-446655440111',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: VALIDATION_MESSAGES.MESSAGING_RESERVATION_ID_FORMAT })
  negotiationId?: string;

  @ApiProperty({
    description:
      'Identifiant du profil prestataire pour ouvrir une discussion directe.',
    format: 'uuid',
    example: '750e8400-e29b-41d4-a716-446655440099',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: VALIDATION_MESSAGES.MESSAGING_RESERVATION_ID_FORMAT })
  professionalProfileId?: string;

  @ApiProperty({
    description:
      'Identifiant de l’utilisateur prestataire ou médecin permettant d’ouvrir une discussion directe lorsqu’il est déjà connu du client.',
    format: 'uuid',
    example: '950e8400-e29b-41d4-a716-446655440099',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: VALIDATION_MESSAGES.MESSAGING_RESERVATION_ID_FORMAT })
  professionalUserId?: string;
}
