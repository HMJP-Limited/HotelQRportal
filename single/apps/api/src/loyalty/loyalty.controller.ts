import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Delete } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AdjustLoyaltyPointsSchema,
  CreateLoyaltyAccountSchema,
  LoyaltyCredentialsSchema,
  MobileLoyaltyLoginSchema,
} from '@hotelqr/contracts';
import type {
  AdjustLoyaltyPoints,
  CreateLoyaltyAccount,
  LoyaltyCredentials,
  MobileLoyaltyLogin,
} from '@hotelqr/contracts';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  GuestSession,
  MobileLoyaltySession,
  type GuestSessionData,
  type StaffUserData,
} from '../common/decorators/request.decorators.js';
import { MobileLoyaltyGuard, type MobileLoyaltySessionData } from './mobile-loyalty.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { LoyaltyService } from './loyalty.service.js';
import { ReservationHandoffService } from '../pms/reservation-handoff.service.js';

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

@Controller('api/v1/mobile/loyalty')
export class MobileLoyaltyController {
  constructor(
    private readonly loyalty: LoyaltyService,
    private readonly reservations: ReservationHandoffService,
  ) {}

  @Post('sessions')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createSession(@Body(new ZodValidationPipe(MobileLoyaltyLoginSchema)) body: MobileLoyaltyLogin) {
    return this.loyalty.createMobileSession(body);
  }

  @Get('profile')
  @UseGuards(MobileLoyaltyGuard)
  profile(@MobileLoyaltySession() session: MobileLoyaltySessionData) {
    return this.loyalty.mobileProfile(session.accountId);
  }

  @Get('entries')
  @UseGuards(MobileLoyaltyGuard)
  entries(@MobileLoyaltySession() session: MobileLoyaltySessionData) {
    return this.loyalty.mobileEntries(session.accountId);
  }

  @Post('reservation-handoff')
  @UseGuards(MobileLoyaltyGuard)
  reservationHandoff(@MobileLoyaltySession() session: MobileLoyaltySessionData) {
    return this.reservations.create(session.propertyId, 'native_app');
  }

  @Delete('session')
  @UseGuards(MobileLoyaltyGuard)
  async revoke(@MobileLoyaltySession() session: MobileLoyaltySessionData) {
    await this.loyalty.revokeMobileSession(session.id);
    return { revoked: true };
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
