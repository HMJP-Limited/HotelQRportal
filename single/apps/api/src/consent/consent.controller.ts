import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ConsentScopeSchema, UpdateConsentSchema } from '@hotelqr/contracts';
import type { ConsentScope, UpdateConsent } from '@hotelqr/contracts';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ConsentService } from './consent.service.js';

@Controller('api/v1/consent')
@UseGuards(GuestSessionGuard)
export class ConsentController {
  constructor(private readonly consentService: ConsentService) {}

  @Get()
  getConsent(@GuestSession() session: GuestSessionData) {
    return this.consentService.getConsentState(session.id);
  }

  @Post()
  updateConsent(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(UpdateConsentSchema)) body: UpdateConsent,
  ) {
    return this.consentService.updateConsent(session.id, body);
  }

  @Delete(':scope')
  withdrawConsent(
    @GuestSession() session: GuestSessionData,
    @Param('scope', new ZodValidationPipe(ConsentScopeSchema)) scope: ConsentScope,
  ) {
    return this.consentService.withdrawConsent(session.id, scope);
  }
}
