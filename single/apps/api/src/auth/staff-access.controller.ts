import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  CorporateSsoConfigSchema,
  StaffBadgePinSchema,
  SaveStaffTimeoutPolicySchema,
  type StaffTimeoutPolicy,
  StaffBadgePolicySchema,
  StaffIdDesignSchema,
  StaffIdOrientationSchema,
  StaffIdExportSchema,
  StaffIdIssueSchema,
  type CorporateSsoConfig,
  type StaffIdExport,
  type StaffIdIssue,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { Roles } from './roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { AuthService } from './auth.service.js';
import { StaffAccessConfigService } from './staff-access-config.service.js';
import { StaffCardsService } from './staff-cards.service.js';
import { Throttle } from '@nestjs/throttler';
import { SsoService } from './sso.service.js';
import { StaffManagementService } from './staff-management.service.js';

@Controller('api/v1/superadmin/staff-access')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class StaffAccessController {
  constructor(
    private readonly settings: StaffAccessConfigService,
    private readonly cards: StaffCardsService,
    private readonly sso: SsoService,
    private readonly auth: AuthService,
    private readonly staff: StaffManagementService,
  ) {}
  private step(token: string | undefined, actor: StaffUserData) {
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage staff access' },
      });
  }
  @Delete('staff/:id/sso')
  unlinkSso(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(z.object({ reason: z.string().trim().min(8).max(500) })))
    input: { reason: string },
  ) {
    this.step(token, actor);
    return this.staff.unlinkSso(actor, id, input.reason);
  }
  @Get('properties/:id') read(@CurrentUser() actor: StaffUserData, @Param('id') id: string) {
    return this.settings.read(actor, id);
  }
  @Get('properties/:id/timeouts')
  timeouts(@CurrentUser() actor: StaffUserData, @Param('id') id: string) {
    return this.settings.timeoutPolicy(actor, id);
  }
  @Put('properties/:id/timeouts')
  saveTimeouts(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(SaveStaffTimeoutPolicySchema))
    input: { policy: StaffTimeoutPolicy; revision: number },
  ) {
    this.step(token, actor);
    return this.settings.saveTimeouts(actor, id, input.policy, input.revision);
  }
  @Get('properties/:id/cards') propertyCards(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Query(
      new ZodValidationPipe(
        z.object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          cursor: z.string().uuid().optional(),
          search: z.string().trim().max(160).optional(),
        }),
      ),
    )
    query: { limit: number; cursor?: string; search?: string },
  ) {
    return this.cards.listProperty(actor, id, query.limit, query.cursor, query.search);
  }
  @Put('properties/:id/sso') async saveSso(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(CorporateSsoConfigSchema)) input: CorporateSsoConfig,
  ) {
    this.step(token, actor);
    await this.settings.assertOwner(actor, id);
    if (input.enabled) await this.sso.testConnection(input.issuer);
    return this.settings.save(actor, id, input);
  }
  @Post('properties/:id/sso/test') async testSso(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
  ) {
    const settings = await this.settings.read(actor, id);
    return this.sso.testConnection(settings.sso.issuer);
  }
  @Put('properties/:id/badges') badgePolicy(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(StaffBadgePolicySchema)) input: { enabled: boolean },
  ) {
    this.step(token, actor);
    return this.settings.setBadges(actor, id, input.enabled);
  }
  @Get('staff/:id/cards') list(@CurrentUser() actor: StaffUserData, @Param('id') id: string) {
    return this.cards.list(actor, id);
  }
  @Get('staff/:id/badge-pin')
  badgePin(@CurrentUser() actor: StaffUserData, @Param('id') id: string) {
    return this.cards.pinStatus(actor, id);
  }
  @Post('staff/:id/badge-pin')
  @Throttle({ default: { limit: 10, ttl: 60000, blockDuration: 60000 } })
  async emailBadgePin(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
  ) {
    this.step(token, actor);
    return this.cards.emailPin(actor, id);
  }
  @Post('staff/:id/cards') issue(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(StaffIdIssueSchema)) input: StaffIdIssue,
  ) {
    this.step(token, actor);
    return this.cards.issue(actor, id, input);
  }
  @Post('cards/:id/email')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  emailCard(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
  ) {
    this.step(token, actor);
    return this.cards.emailBadge(actor, id);
  }
  @Delete('cards/:id') revoke(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(z.object({ reason: z.string().trim().min(8).max(500) })))
    input: { reason: string },
  ) {
    this.step(token, actor);
    return this.cards.revoke(actor, id, input.reason);
  }
  @Patch('cards/:id/pin') pin(
    @CurrentUser() actor: StaffUserData,
    @Param('id') id: string,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(StaffBadgePinSchema)) input: { pin: string; reason: string },
  ) {
    this.step(token, actor);
    return this.cards.resetPin(actor, id, input.pin, input.reason);
  }
  @Post('cards/export')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async export(
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(StaffIdExportSchema)) input: StaffIdExport,
    @Res() reply: FastifyReply,
  ) {
    this.step(token, actor);
    const result = await this.cards.export(actor, input);
    return reply
      .header('Cache-Control', 'no-store')
      .header('Content-Type', result.mime)
      .header(
        'Content-Disposition',
        `attachment; filename="hotelqr-staff-cards.${result.extension}"`,
      )
      .send(Buffer.from(result.data));
  }
  @Get('cards/preview') async preview(
    @Query(
      new ZodValidationPipe(
        z.object({
          design: StaffIdDesignSchema,
          orientation: StaffIdOrientationSchema,
          side: z.enum(['front', 'back']).default('front'),
        }),
      ),
    )
    query: { design: string; orientation: string; side: 'front' | 'back' },
    @Res() reply: FastifyReply,
  ) {
    const design = StaffIdDesignSchema.options.find((value) => value === query.design);
    const orientation = StaffIdOrientationSchema.options.find(
      (value) => value === query.orientation,
    );
    if (!design || !orientation) throw new BadRequestException('Unknown staff card layout');
    const svg = await this.cards.preview(
      design,
      orientation,
      query.side === 'back' ? 'back' : 'front',
    );
    return reply
      .header('Content-Type', 'image/svg+xml')
      .header('Content-Security-Policy', "default-src 'none'; sandbox")
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'no-store')
      .send(Buffer.from(svg, 'utf8'));
  }
}
