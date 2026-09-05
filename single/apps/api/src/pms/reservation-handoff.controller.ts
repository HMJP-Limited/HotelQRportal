import { Controller, Post, UseGuards } from '@nestjs/common';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession, type GuestSessionData } from '../common/decorators/request.decorators.js';
import { ReservationHandoffService } from './reservation-handoff.service.js';

@Controller('api/v1/reservations')
@UseGuards(GuestSessionGuard)
export class ReservationHandoffController {
  constructor(private readonly handoff: ReservationHandoffService) {}

  @Post('handoff')
  create(@GuestSession() session: GuestSessionData) {
    return this.handoff.create(session.propertyId, 'guest_qr');
  }
}
