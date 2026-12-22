import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../auth/security/current-user.decorator';
import type { AuthUser } from '../../auth/security/auth-user.type';
import { JwtAuthGuard } from '../../auth/security/jwt-auth.guard';
import { CloudinaryMediaService } from './cloudinary-media.service';
import { PrivateMediaAccessService } from './private-media-access.service';

@Controller('media')
@UseGuards(JwtAuthGuard)
export class PrivateMediaController {
  constructor(
    private readonly access: PrivateMediaAccessService,
    private readonly media: CloudinaryMediaService,
  ) {}

  @Get('private')
  async download(
    @CurrentUser() user: AuthUser,
    @Query('url') url: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.access.assertCanRead(user, url);
    const download = this.media.createPrivateDownloadUrl(url);
    const remote = await fetch(download.url);
    if (!remote.ok) {
      response.sendStatus(404);
      return;
    }

    const contentType =
      remote.headers.get('content-type') || 'application/octet-stream';
    const inline = /^image\/(?:jpeg|png|webp|gif)$|^audio\//i.test(contentType);
    response.setHeader('Content-Type', contentType);
    response.setHeader('Content-Disposition', inline ? 'inline' : 'attachment');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', 'sandbox');
    response.send(Buffer.from(await remote.arrayBuffer()));
  }
}
