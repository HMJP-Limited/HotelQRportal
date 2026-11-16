import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  SaveSmsChannelSchema,
  SmsTestSchema,
  SmsVerifySchema,
  type SaveSmsChannel,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { SmsSettingsService } from './sms-settings.service.js';
@Controller('api/v1/admin/properties/:id/notifications/sms')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class SmsSettingsController {
  constructor(private readonly sms: SmsSettingsService) {}
  @Get() view(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.sms.view(id);
  }
  @Put() save(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SaveSmsChannelSchema)) body: SaveSmsChannel,
  ) {
    return this.sms.save(id, body, actor);
  }
  @Post('test') @Throttle({ default: { limit: 3, ttl: 60000 } }) test(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SmsTestSchema)) body: { phone: string; message: string },
  ) {
    return this.sms.test(id, actor, body);
  }
  @Post('verify') @Throttle({ default: { limit: 5, ttl: 60000 } }) verify(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(SmsVerifySchema)) body: { code: string },
  ) {
    return this.sms.verify(id, actor, body.code);
  }
}
