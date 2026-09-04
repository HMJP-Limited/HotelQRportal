import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AllergyMessageInputSchema } from '@hotelqr/contracts';
import type { AllergyMessageInput } from '@hotelqr/contracts';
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
import { AllergyChatService } from './allergy-chat.service.js';

@Controller('api/v1/orders/:id/allergy-chat')
@UseGuards(GuestSessionGuard)
export class GuestAllergyChatController {
  constructor(private readonly chat: AllergyChatService) {}

  @Get()
  list(@Param('id') orderId: string, @GuestSession() session: GuestSessionData) {
    return this.chat.listForGuest(orderId, session.id);
  }

  @Post()
  send(
    @Param('id') orderId: string,
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(AllergyMessageInputSchema)) body: AllergyMessageInput,
  ) {
    return this.chat.sendForGuest(orderId, session.id, body);
  }
}

@Controller('api/v1/staff/orders/:id/allergy-chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('kitchen', 'manager', 'property_admin', 'group_admin')
export class StaffAllergyChatController {
  constructor(private readonly chat: AllergyChatService) {}

  @Get()
  list(@Param('id') orderId: string) {
    return this.chat.listForStaff(orderId);
  }

  @Post()
  send(
    @Param('id') orderId: string,
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(AllergyMessageInputSchema)) body: AllergyMessageInput,
  ) {
    return this.chat.sendForStaff(orderId, user.id, user.name, body);
  }
}
