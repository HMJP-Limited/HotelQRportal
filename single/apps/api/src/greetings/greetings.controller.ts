import { Body, Controller, Get, Post, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { draft, profile, type Details, type Draft } from './calendar.js';
import { GreetingsService } from './greetings.service.js';
const action = z.enum(['test', 'approve', 'pause', 'resume', 'cancel', 'view']);
@Controller('api/v1/greetings/:property')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GreetingsController {
  constructor(private svc: GreetingsService) {}
  @Get() list(@CurrentUser() actor: StaffUserData, @Param('property', ParseUUIDPipe) p: string) {
    return this.svc.dashboard(actor, p);
  }
  @Post('profiles/:uid') update(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Param('uid', ParseUUIDPipe) uid: string,
    @Body(new ZodValidationPipe(profile)) input: Details,
  ) {
    return this.svc.save(actor, p, uid, input);
  }
  @Post('preview') preview(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(draft)) input: Draft,
  ) {
    return this.svc.create(actor, p, input, true);
  }
  @Post('campaigns') create(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(draft)) input: Draft,
  ) {
    return this.svc.create(actor, p, input);
  }
  @Post('campaigns/:id/:action')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  act(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action', new ZodValidationPipe(action)) op: z.infer<typeof action>,
  ) {
    return this.svc.action(actor, p, id, op);
  }
}
