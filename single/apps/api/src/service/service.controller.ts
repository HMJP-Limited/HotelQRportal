import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CreateServiceRequestSchema } from '@hotelqr/contracts';
import type { CreateServiceRequest } from '@hotelqr/contracts';
import { ServiceCallService } from './service.service.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData, StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Controller('api/v1/service')
@UseGuards(GuestSessionGuard)
export class ServiceController {
  constructor(private readonly serviceCall: ServiceCallService) {}

  @Post('call')
  callWaiter(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.create(session.id, 'waiter');
  }

  @Post('bill-request')
  requestBill(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.create(session.id, 'bill');
  }

  @Post('requests')
  request(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CreateServiceRequestSchema)) body: CreateServiceRequest,
  ) {
    return this.serviceCall.create(session.id, body);
  }
}

@Controller('api/v1/staff/service-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffServiceRequestController {
  constructor(private readonly serviceCall: ServiceCallService) {}

  @Get()
  @Roles('runner', 'waiter', 'front_desk', 'manager', 'property_admin')
  list(@Query('outletId') outletId: string, @Query('status') status?: string) {
    return this.serviceCall.list(outletId, status);
  }

  @Post(':id/claim')
  @Roles('runner', 'waiter', 'front_desk', 'manager')
  claim(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.serviceCall.claim(id, user.id);
  }

  @Post(':id/complete')
  @Roles('runner', 'waiter', 'front_desk', 'manager')
  complete(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.serviceCall.complete(id, user.id);
  }
}
