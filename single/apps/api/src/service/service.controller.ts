import { Controller, Post, UseGuards, Req } from '@nestjs/common';
import { ServiceCallService } from './service.service.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';

@Controller('api/v1/service')
@UseGuards(GuestSessionGuard)
export class ServiceController {
  constructor(private readonly serviceCall: ServiceCallService) {}

  @Post('call')
  async callWaiter(@Req() req: any) {
    const session = req.guestSession;
    return this.serviceCall.callWaiter(session.id);
  }

  @Post('bill-request')
  async requestBill(@Req() req: any) {
    const session = req.guestSession;
    return this.serviceCall.requestBill(session.id);
  }
}
