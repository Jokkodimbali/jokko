import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/security/auth-user.type';
import { PrismaService } from '../../prisma/prisma.service';
import { CloudinaryMediaService } from './cloudinary-media.service';

@Injectable()
export class PrivateMediaAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: CloudinaryMediaService,
  ) {}

  async assertCanRead(user: AuthUser, url: string): Promise<void> {
    if (!url || url.length > 2048) throw new ForbiddenException();
    const admin = user.role === 'ADMIN';

    if (this.media.isManagedAssetUrl(url, 'jokko/professionals')) {
      const kyc = await this.prisma.profilProfessionnel.findFirst({
        where: {
          OR: [{ urlPieceIdentiteRecto: url }, { urlPieceIdentiteVerso: url }],
          ...(admin ? {} : { utilisateurId: user.sub }),
        },
        select: { id: true },
      });
      if (kyc) return;
    }

    if (this.media.isManagedAssetUrl(url, 'jokko/medical-credentials')) {
      const credential = await this.prisma.diplomeMedical.findFirst({
        where: {
          urlDocument: url,
          ...(admin
            ? {}
            : { profilProfessionnel: { utilisateurId: user.sub } }),
        },
        select: { id: true },
      });
      if (credential) return;
    }

    if (this.media.isManagedAssetUrl(url, 'jokko/dispute-evidence')) {
      const evidence = await this.prisma.preuveLitige.findFirst({
        where: {
          urlFichier: url,
          ...(admin
            ? {}
            : {
                litige: {
                  reservation: {
                    OR: [
                      { clientId: user.sub },
                      { professionnel: { utilisateurId: user.sub } },
                    ],
                  },
                },
              }),
        },
        select: { id: true },
      });
      if (evidence) return;
    }

    if (this.media.isManagedAssetUrl(url, 'jokko/conversation-media')) {
      const message = await this.prisma.message.findFirst({
        where: {
          urlMedia: url,
          ...(admin
            ? {}
            : {
                conversation: {
                  OR: [{ clientId: user.sub }, { prestataireId: user.sub }],
                },
              }),
        },
        select: { id: true },
      });
      if (message) return;
    }

    throw new ForbiddenException();
  }
}
