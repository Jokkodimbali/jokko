import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../../auth/security/auth-user.type';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CloudinaryMediaService } from './cloudinary-media.service';
import { PrivateMediaAccessService } from './private-media-access.service';

describe('PrivateMediaAccessService', () => {
  const user = { sub: 'client-1', role: 'CLIENT' } as AuthUser;
  const url =
    'https://res.cloudinary.com/cloud/image/authenticated/v1/jokko/conversation-media/photo.jpg';
  const media = {
    isManagedAssetUrl: jest.fn((value: string, folder: string) =>
      value.includes(folder),
    ),
  };
  const message = { findFirst: jest.fn() };
  const prisma = { message };
  const access = new PrivateMediaAccessService(
    prisma as unknown as PrismaService,
    media as unknown as CloudinaryMediaService,
  );

  beforeEach(() => {
    message.findFirst.mockReset();
  });

  it('denies an unreferenced attachment or a non-participant', async () => {
    message.findFirst.mockResolvedValue(null);
    await expect(access.assertCanRead(user, url)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(message.findFirst).toHaveBeenCalledWith({
      where: {
        urlMedia: url,
        conversation: {
          OR: [{ clientId: 'client-1' }, { prestataireId: 'client-1' }],
        },
      },
      select: { id: true },
    });
  });

  it('allows a referenced attachment belonging to the conversation', async () => {
    message.findFirst.mockResolvedValue({ id: 'message-1' });
    await expect(access.assertCanRead(user, url)).resolves.toBeUndefined();
  });
});
