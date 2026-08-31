import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { GuestSession, type GuestSessionData } from '../common/decorators/request.decorators.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { NotificationService } from './notification.service.js';

@Controller('api/v1/notifications')
@UseGuards(GuestSessionGuard)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get('push-key')
  publicKey() {
    return this.notifications.publicKey();
  }

  @Post('push-subscriptions')
  subscribe(
    @GuestSession() session: GuestSessionData,
    @Body()
    body: {
      endpoint?: string;
      expirationTime?: number | null;
      keys?: { p256dh?: string; auth?: string };
    },
  ) {
    if (!body.endpoint || !body.keys?.p256dh || !body.keys.auth) {
      throw new BadRequestException({
        error: {
          code: 'INVALID_PUSH_SUBSCRIPTION',
          message: 'A complete push subscription is required',
        },
      });
    }
    return this.notifications.subscribe(session.id, {
      endpoint: body.endpoint,
      expirationTime: body.expirationTime,
      keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
    });
  }

  @Delete('push-subscriptions')
  unsubscribe(@GuestSession() session: GuestSessionData, @Body() body: { endpoint?: string }) {
    if (!body.endpoint) throw new BadRequestException('Push endpoint is required');
    return this.notifications.unsubscribe(session.id, body.endpoint);
  }
}
