import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';

export class ActiveProfessionalLocationDto {
  @ApiProperty({ example: 14.7167 })
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: -17.4677 })
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({ example: 35 })
  @IsNumber()
  @Min(0)
  @Max(500)
  accuracyMeters!: number;
}
