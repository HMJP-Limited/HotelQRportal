import {
  Body,
  Header,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  SaveNotificationTemplateSchema,
  PreviewNotificationTemplateSchema,
  SaveNotificationRuleSchema,
  NotificationHistoryQuerySchema,
  NotificationRetrySchema,
  NOTIFICATION_EVENTS,
  type SaveNotificationTemplate,
  type SaveNotificationRule,
  type NotificationHistoryQuery,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { NotificationPolicyService } from './notification-policy.service.js';
import { NotificationLedgerService } from './notification-ledger.service.js';
import { NotificationService } from './notification.service.js';
import { ReportsService } from '../reports/reports.service.js';
@Controller('api/v1/admin/properties/:id/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class NotificationCentreController {
  constructor(
    private readonly policy: NotificationPolicyService,
    private readonly ledger: NotificationLedgerService,
    private readonly reports: ReportsService,
    private readonly notifications: NotificationService,
  ) {}
  @Get('catalogue') @Header('Cache-Control', 'private, no-store') async catalogue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.policy.authorize(id, actor);
    return {
      events: NOTIFICATION_EVENTS,
      recipients: await this.policy.recipients(id),
      retention: { contentDays: 7, historyDays: 90 },
      emailAudience: 'verified_staff',
      push: {
        configured: this.notifications.publicKey().enabled,
        subscriptions: await this.policy.db.pushSubscription.count({
          where: {
            guestSession: { outlet: { propertyId: id } },
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        }),
      },
    };
  }
  @Get('templates') @Header('Cache-Control', 'private, no-store') async templates(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.templates(id);
  }
  @Put('templates') async template(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SaveNotificationTemplateSchema)) body: SaveNotificationTemplate,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.saveTemplate(id, body, actor);
  }
  @Post('templates/preview') @Throttle({ default: { limit: 60, ttl: 60000 } }) async preview(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(PreviewNotificationTemplateSchema))
    body: Omit<SaveNotificationTemplate, 'revision'>,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.preview(body);
  }
  @Post('templates/reset') async reset(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SaveNotificationTemplateSchema)) body: SaveNotificationTemplate,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.saveTemplate(id, body, actor, true);
  }
  @Get('rules') @Header('Cache-Control', 'private, no-store') async rules(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.rules(id);
  }
  @Put('rules') async rule(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SaveNotificationRuleSchema)) body: SaveNotificationRule,
  ) {
    await this.policy.authorize(id, actor);
    return this.policy.saveRule(id, body, actor);
  }
  @Get('history') @Header('Cache-Control', 'private, no-store') async history(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Query(new ZodValidationPipe(NotificationHistoryQuerySchema)) q: NotificationHistoryQuery,
  ) {
    await this.policy.authorize(id, actor);
    return this.ledger.history(id, q);
  }
  @Get('history/:delivery') @Header('Cache-Control', 'private, no-store') async detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Param('delivery') delivery: string,
  ) {
    await this.policy.authorize(id, actor);
    return this.ledger.detail(id, delivery);
  }
  @Post('history/:delivery/retry') @Throttle({ default: { limit: 10, ttl: 60000 } }) async retry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Param('delivery') delivery: string,
    @Body(new ZodValidationPipe(NotificationRetrySchema))
    body: { acknowledgeDuplicateRisk: boolean },
  ) {
    await this.policy.authorize(id, actor);
    const key = this.ledger.parseId(delivery);
    if (key.source === 'r') {
      await this.ledger.requireReport(id, key.id);
      return this.reports.retryDelivery(actor, key.id, body.acknowledgeDuplicateRisk);
    }
    return this.ledger.retry(id, key.id, actor, body.acknowledgeDuplicateRisk);
  }
}
