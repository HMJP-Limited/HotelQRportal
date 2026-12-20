import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { CreateServiceRequestSchema } from '@hotelqr/contracts';
import type { CreateServiceRequest } from '@hotelqr/contracts';
import { CartService } from '../cart/cart.service.js';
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
  constructor(
    private readonly serviceCall: ServiceCallService,
    private readonly cart: CartService,
  ) {}

  @Get('catalogue')
  catalogue(@GuestSession() session: GuestSessionData) {
    return this.serviceCall.catalogue(session.propertyId, session.outletId);
  }

  @Post('cart')
  async addPaidService(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CreateServiceRequestSchema)) body: CreateServiceRequest,
  ) {
    this.serviceCall.validateTime(body);
    const offers = await this.catalogue(session);
    const offer = offers.find((row) => row.type === body.type);
    if (!offer?.available || !offer.outletMenuItemId || offer.priceMinor <= 0)
      throw new ConflictException(
        'Service availability or pricing changed. Reopen Hotel services.',
      );
    const notes = [body.details, body.requestedFor && 'Preferred time (UTC): ' + body.requestedFor]
      .filter(Boolean)
      .join(' · ');
    if (notes.length > 500)
      throw new ConflictException('Shorten the service details before adding to your order.');
    return this.cart.addItem(session.id, session.outletId, {
      outletMenuItemId: offer.outletMenuItemId,
      quantity: body.type === 'towels' ? body.quantity! : 1,
      notes: notes || null,
      selectedModifiers: [],
      allergenAcknowledgements: [],
    });
  }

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
  list(@Query('outletId', ParseUUIDPipe) outletId: string, @Query('status') status?: string) {
    return this.serviceCall.list(outletId, status);
  }

  @Get('summary')
  @Roles('runner', 'waiter', 'front_desk', 'manager', 'property_admin')
  summary(@Query('outletId', ParseUUIDPipe) outletId: string) {
    return this.serviceCall.summary(outletId);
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
