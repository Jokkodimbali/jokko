import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeNotification } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/core/http/api-exception.filter';
import { buildValidationException } from '../src/core/http/validation-exception.factory';
import { PrismaService } from '../src/prisma/prisma.service';

describe('NotificationsModule (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let accessToken = '';
  let userId = '';
  let notificationId = '';
  const timestamp = Date.now();
  const phoneNumber = `+22176${String(timestamp).slice(-7)}`;
  const password = `NotifPass${timestamp}!`;
  const email = `notifications-${timestamp}@jokko.sn`;

  type AuthResponseData = {
    accessToken?: string;
    user?: {
      id?: string;
    };
  };

  type NotificationResponseData = {
    id: string;
    isRead: boolean;
    title: string;
  };

  type MarkAllResponseData = {
    updatedCount: number;
  };

  type ApiResponse = {
    success: boolean;
    message?: string;
    data?: AuthResponseData | NotificationResponseData[] | MarkAllResponseData;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    prisma = moduleFixture.get(PrismaService);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        forbidUnknownValues: true,
        exceptionFactory: buildValidationException,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix('api/v1');
    await app.init();

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        phoneNumber,
        name: 'Notifications Test',
        email,
        password,
      })
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ phoneNumber, password })
      .expect(200);

    const body = response.body as ApiResponse;
    const data = body.data as AuthResponseData;
    accessToken = data.accessToken ?? '';
    userId = data.user?.id ?? '';
  });

  afterAll(async () => {
    if (userId) {
      await prisma.notification.deleteMany({
        where: { utilisateurId: userId },
      });
      await prisma.communicationReservation.deleteMany({
        where: { utilisateurId: userId },
      });
      await prisma.utilisateur.delete({
        where: { id: userId },
      });
    }
    await app.close();
  });

  it('initializes an authenticated user for the notifications module', () => {
    expect(accessToken).not.toHaveLength(0);
    expect(userId).not.toHaveLength(0);
  });

  it('GET /api/v1/notifications lists current user notifications', async () => {
    const notification = await prisma.notification.create({
      data: {
        utilisateurId: userId,
        type: TypeNotification.NOUVELLE_RESERVATION,
        titre: 'Reservation enregistree',
        corps: 'Votre reservation a ete enregistree.',
        donnees: { source: 'notifications-e2e' },
      },
    });
    notificationId = notification.id;

    const response = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const body = response.body as ApiResponse;
    const data = body.data as NotificationResponseData[];

    expect(body.success).toBe(true);
    expect(data.some((item) => item.id === notificationId)).toBe(true);
  });

  it('POST /api/v1/notifications/device-token stores FCM token', async () => {
    const fcmToken = `fcm-token-${timestamp}`;

    const response = await request(app.getHttpServer())
      .post('/api/v1/notifications/device-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ fcmToken })
      .expect(200);

    const body = response.body as ApiResponse;
    const stored = await prisma.jetonAppareil.findUnique({
      where: { jeton: fcmToken },
      select: { utilisateurId: true },
    });

    expect(body.success).toBe(true);
    expect(body.message).toBe('Token de notification mis à jour avec succès.');
    expect(stored?.utilisateurId).toBe(userId);
  });

  it('DELETE /api/v1/notifications/device-token forgets the token', async () => {
    const fcmToken = `fcm-token-${timestamp}`;

    await request(app.getHttpServer())
      .delete('/api/v1/notifications/device-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ fcmToken })
      .expect(200);

    const stored = await prisma.jetonAppareil.findUnique({
      where: { jeton: fcmToken },
    });
    expect(stored).toBeNull();
  });

  it('PATCH /api/v1/notifications/:id/read marks notification as read', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const body = response.body as {
      success: boolean;
      message: string;
      data: NotificationResponseData;
    };

    expect(body.success).toBe(true);
    expect(body.message).toBe('Notification marquée comme lue avec succès.');
    expect(body.data.isRead).toBe(true);
  });

  it('PATCH /api/v1/notifications/read-all marks all notifications as read', async () => {
    await prisma.notification.create({
      data: {
        utilisateurId: userId,
        type: TypeNotification.NOUVELLE_RESERVATION,
        titre: 'Reservation enregistree',
        corps: 'Votre reservation a ete enregistree.',
      },
    });

    const response = await request(app.getHttpServer())
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    const body = response.body as {
      success: boolean;
      message: string;
      data: MarkAllResponseData;
    };
    const unreadCount = await prisma.notification.count({
      where: {
        utilisateurId: userId,
        estLue: false,
      },
    });

    expect(body.success).toBe(true);
    expect(body.message).toBe(
      'Toutes les notifications ont été marquées comme lues.',
    );
    expect(body.data.updatedCount).toBeGreaterThanOrEqual(1);
    expect(unreadCount).toBe(0);
  });
});
