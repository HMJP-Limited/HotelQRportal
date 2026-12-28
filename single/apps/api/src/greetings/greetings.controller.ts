import { Public } from '../auth/public.decorator.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { enrollment, optOut, withdraw } from './contacts.js';
import { Body, Controller, Get, Post, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { draft, profile, type Details, type Draft } from './calendar.js';
import { GreetingsService } from './greetings.service.js';
const action = z.enum(['schedule', 'test', 'approve', 'pause', 'resume', 'cancel', 'view']);
@Controller('api/v1/greetings/:property')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GreetingsController {
  constructor(private svc: GreetingsService) {}
  @Get() list(@CurrentUser() actor: StaffUserData, @Param('property', ParseUUIDPipe) p: string) {
    return this.svc.dashboard(actor, p);
  }
  @Get('card')
  async card(@CurrentUser() actor: StaffUserData, @Param('property', ParseUUIDPipe) p: string) {
    await this.svc.access(actor, p, 'greetings.cards');
    const { brand } = await this.svc.context(p);
    return {
      name: brand.name,
      website: brand.website,
      logo: 'data:image/png;base64,' + Buffer.from(brand.light).toString('base64'),
    };
  }
  @Get('export') download(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
  ) {
    return this.svc.exportResults(actor, p);
  }
  @Post('refresh') @Throttle({ default: { limit: 5, ttl: 60000 } }) refresh(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
  ) {
    return this.svc.sync(actor, p);
  }
  @Post('templates') template(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(draft)) input: Draft,
  ) {
    return this.svc.create(actor, p, input, false, 'template');
  }
  @Post('revisions/:id') revise(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(draft)) input: Draft,
  ) {
    return this.svc.create(actor, p, input, false, id);
  }
  @Post('contacts')
  add(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(enrollment)) input: z.infer<typeof enrollment>,
  ) {
    return this.svc.enrollContact(actor, p, input);
  }
  @Post('contacts/:id/withdraw')
  remove(
    @CurrentUser() actor: StaffUserData,
    @Param('property', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.svc.removeContact(actor, p, id);
  }
  @Public()
  @Post('unsubscribe')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  unsubscribe(
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(optOut)) input: z.infer<typeof optOut>,
  ) {
    return runWithTenantScope([p], () => withdraw(this.svc.db, p, input));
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
