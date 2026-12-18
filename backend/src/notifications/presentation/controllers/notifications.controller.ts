import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../auth/security/current-user.decorator';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { JwtAuthGuard } from '../../../auth/security/jwt-auth.guard';
import { appMessage } from '../../../core/http/app-http.exception';
import { API_DOCS } from '../../../core/messages/api-docs.messages';
import {
  createApiResponse,
  createPaginatedResponse,
} from '../../../shared/dto/api-response.dto';
import {
  ApiStandardErrorResponse,
  ApiStandardSuccessResponse,
} from '../../../shared/swagger/api-response-swagger.dto';
import { SWAGGER_RESPONSE_EXAMPLES } from '../../../shared/swagger/swagger-response.examples';
import { NotificationsService } from '../../application/services/notifications.service';
import { ListNotificationsQueryDto } from '../dto/list-notifications-query.dto';
import { UpdateFcmTokenDto } from '../dto/update-fcm-token.dto';

@ApiTags(API_DOCS.notifications.tag)
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('delivery-offers')
  async deliveryOffers(@CurrentUser() user: AuthUser) {
    return createApiResponse(
      await this.notificationsService.listDeliveryOffers(user.sub),
    );
  }

  @Post(':id/delivery-offer/decline')
  @HttpCode(HttpStatus.OK)
  async declineDeliveryOffer(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    await this.notificationsService.declineDeliveryOffer(user.sub, id);
    return createApiResponse(null);
  }

  @Get()
  @ApiOperation({ summary: API_DOCS.notifications.listSummary })
  @ApiQuery({
    name: 'read',
    required: false,
    type: Boolean,
    description: API_DOCS.notifications.readFilter,
  })
  @ApiQuery({
    name: 'type',
    required: false,
    type: String,
    description: 'Type de notification à afficher.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Recherche dans le titre et le message.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: API_DOCS.notifications.limitDescription,
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    description: API_DOCS.notifications.offsetDescription,
  })
  @ApiStandardSuccessResponse({
    status: 200,
    description: API_DOCS.notifications.listSuccess,
    messageExample: API_DOCS.notifications.listSuccess,
    dataSchema: {
      type: 'array',
      items: {
        type: 'object',
      },
      example: SWAGGER_RESPONSE_EXAMPLES.notifications.listData,
    },
  })
  async listMine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListNotificationsQueryDto,
  ) {
    const result = await this.notificationsService.listForUser({
      userId: user.sub,
      isRead: query.read,
      search: query.search,
      type: query.type,
      limit: query.limit,
      offset: query.offset,
    });
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const [total, allCount, unreadCount] = await Promise.all([
      this.notificationsService.countForUser({
        userId: user.sub,
        isRead: query.read,
        search: query.search,
        type: query.type,
      }),
      this.notificationsService.countForUser({ userId: user.sub }),
      this.notificationsService.countForUser({
        userId: user.sub,
        isRead: false,
      }),
    ]);
    const response = createPaginatedResponse(
      result,
      total,
      Math.floor(offset / limit) + 1,
      limit,
    );
    response.meta = { ...response.meta, allCount, unreadCount };
    return response;
  }

  @Patch('read-all')
  @ApiOperation({ summary: API_DOCS.notifications.markAllAsReadSummary })
  @ApiStandardSuccessResponse({
    status: 200,
    description: appMessage('NOTIFICATIONS_ALL_MARKED_AS_READ').message,
    messageExample: appMessage('NOTIFICATIONS_ALL_MARKED_AS_READ').message,
    dataSchema: {
      type: 'object',
      example: {
        count: 4,
      },
    },
  })
  async markAllAsRead(@CurrentUser() user: AuthUser) {
    const result = await this.notificationsService.markAllAsRead(user.sub);
    return createApiResponse(
      result,
      appMessage('NOTIFICATIONS_ALL_MARKED_AS_READ').message,
    );
  }

  @Patch(':id/read')
  @ApiOperation({ summary: API_DOCS.notifications.markAsReadSummary })
  @ApiParam({
    name: 'id',
    description: API_DOCS.notifications.notificationIdParam,
  })
  @ApiStandardErrorResponse({
    status: 404,
    description: appMessage('NOTIFICATIONS_NOT_FOUND').message,
    errorCode: 'NOTIFICATIONS_NOT_FOUND',
    messageExample: appMessage('NOTIFICATIONS_NOT_FOUND').message,
  })
  @ApiStandardSuccessResponse({
    status: 200,
    description: appMessage('NOTIFICATIONS_MARKED_AS_READ').message,
    messageExample: appMessage('NOTIFICATIONS_MARKED_AS_READ').message,
    dataSchema: {
      type: 'object',
      example: {
        id: '950e8400-e29b-41d4-a716-446655440004',
        isRead: true,
      },
    },
  })
  async markAsRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const result = await this.notificationsService.markAsRead(id, user.sub);
    return createApiResponse(
      result,
      appMessage('NOTIFICATIONS_MARKED_AS_READ').message,
    );
  }

  @Post('device-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: API_DOCS.notifications.updateFcmTokenSummary })
  @ApiStandardSuccessResponse({
    status: 200,
    description: appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    messageExample: appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    dataSchema: {
      type: 'null',
      example: null,
    },
  })
  async updateFcmToken(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateFcmTokenDto,
  ) {
    await this.notificationsService.registerDeviceToken(
      user.sub,
      dto.fcmToken,
      dto.platform,
    );
    return createApiResponse(
      null,
      appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    );
  }

  /** Call it before logging out so the phone stops receiving this account's notifications. */
  @Delete('device-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: API_DOCS.notifications.removeFcmTokenSummary })
  @ApiStandardSuccessResponse({
    status: 200,
    description: appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    messageExample: appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    dataSchema: {
      type: 'null',
      example: null,
    },
  })
  async removeFcmToken(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateFcmTokenDto,
  ) {
    await this.notificationsService.removeDeviceToken(user.sub, dto.fcmToken);
    return createApiResponse(
      null,
      appMessage('NOTIFICATIONS_FCM_TOKEN_UPDATED').message,
    );
  }
}
