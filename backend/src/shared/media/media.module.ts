import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { CloudinaryMediaService } from './cloudinary-media.service';
import { TeleconsultationDocumentService } from './teleconsultation-document.service';
import { PrivateMediaAccessService } from './private-media-access.service';
import { PrivateMediaController } from './private-media.controller';
import { AuthModule } from '../../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [PrivateMediaController],
  providers: [
    CloudinaryMediaService,
    TeleconsultationDocumentService,
    PrivateMediaAccessService,
  ],
  exports: [
    CloudinaryMediaService,
    TeleconsultationDocumentService,
    PrivateMediaAccessService,
  ],
})
export class MediaModule {}
