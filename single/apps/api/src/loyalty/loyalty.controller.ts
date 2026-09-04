import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  AdjustLoyaltyPointsSchema,
  CreateLoyaltyAccountSchema,
  LoyaltyCredentialsSchema,
} from '@hotelqr/contracts';
import type {
  AdjustLoyaltyPoints,
  CreateLoyaltyAccount,
  LoyaltyCredentials,
} from '@hotelqr/contracts';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  GuestSession,
  type GuestSessionData,
  type StaffUserData,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { LoyaltyService } from './loyalty.service.js';

@Controller('api/v1/loyalty')
@UseGuards(GuestSessionGuard)
export class GuestLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}
  @Post('balance')
  balance(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(LoyaltyCredentialsSchema)) body: LoyaltyCredentials,
  ) {
    return this.loyalty.balance(session.propertyId, body);
  }
}

@Controller('api/v1/admin/properties/:id/loyalty')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class AdminLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}
  @Get() list(@Param('id') propertyId: string) {
    return this.loyalty.list(propertyId);
  }
  @Post() create(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(CreateLoyaltyAccountSchema)) body: CreateLoyaltyAccount,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.loyalty.create(propertyId, body, user);
  }
  @Patch(':accountId/points') adjust(
    @Param('id') propertyId: string,
    @Param('accountId') accountId: string,
    @Body(new ZodValidationPipe(AdjustLoyaltyPointsSchema)) body: AdjustLoyaltyPoints,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.loyalty.adjust(propertyId, accountId, body, user);
  }
}
