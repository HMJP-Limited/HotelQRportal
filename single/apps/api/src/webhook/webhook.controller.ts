import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateWebhookSubscriptionSchema,
  UpdateWebhookSubscriptionSchema,
} from '@hotelqr/contracts';
import type { CreateWebhookSubscription, UpdateWebhookSubscription } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { WebhookService } from './webhook.service.js';

@Controller('api/v1/admin/properties/:id/webhooks')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class WebhookController {
  constructor(private readonly webhooks: WebhookService) {}

  @Get() list(@Param('id') propertyId: string) {
    return this.webhooks.list(propertyId);
  }
  @Post() create(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(CreateWebhookSubscriptionSchema)) body: CreateWebhookSubscription,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.webhooks.create(propertyId, body, user);
  }
  @Patch(':subscriptionId') update(
    @Param('id') propertyId: string,
    @Param('subscriptionId') subscriptionId: string,
    @Body(new ZodValidationPipe(UpdateWebhookSubscriptionSchema)) body: UpdateWebhookSubscription,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.webhooks.update(propertyId, subscriptionId, body, user);
  }
  @Delete(':subscriptionId') remove(
    @Param('id') propertyId: string,
    @Param('subscriptionId') subscriptionId: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.webhooks.remove(propertyId, subscriptionId, user);
  }
  @Post(':subscriptionId/test') test(
    @Param('id') p: string,
    @Param('subscriptionId') id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.webhooks.test(p, id, actor);
  }
  @Post(':subscriptionId/rotate-secret') rotate(
    @Param('id') propertyId: string,
    @Param('subscriptionId') subscriptionId: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.webhooks.rotate(propertyId, subscriptionId, user);
  }
  @Get(':subscriptionId/deliveries') deliveries(
    @Param('id') propertyId: string,
    @Param('subscriptionId') subscriptionId: string,
    @Query('status') status?: string,
  ) {
    return this.webhooks.deliveries(propertyId, subscriptionId, status);
  }
  @Post('deliveries/:deliveryId/replay') replay(
    @Param('id') propertyId: string,
    @Param('deliveryId') deliveryId: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.webhooks.replay(propertyId, deliveryId, user);
  }
}
