import { Controller, Get, Post, Delete, Body, Param, UseGuards, Req } from '@nestjs/common';
import { ConsentService } from './consent.service.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';

@Controller('api/v1/consent')
@UseGuards(GuestSessionGuard)
export class ConsentController {
  constructor(private readonly consentService: ConsentService) {}

  @Get()
  async getConsent(@Req() req: any) {
    const session = req.guestSession;
    return this.consentService.getConsentState(session.id);
  }

  @Post()
  async updateConsent(
    @Req() req: any,
    @Body() body: { scope: string; granted: boolean; version: string; phone?: string },
  ) {
    const session = req.guestSession;
    return this.consentService.updateConsent(session.id, body);
  }

  @Delete(':scope')
  async withdrawConsent(@Req() req: any, @Param('scope') scope: string) {
    const session = req.guestSession;
    return this.consentService.withdrawConsent(session.id, scope);
  }
}
