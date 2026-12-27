import { BrevoTracking, trackingInput } from './brevo-tracking.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ReportGenerateSchema,
  ReportScheduleSchema,
  ReportScheduleUpdateSchema,
  ReportQuerySchema,
  ReportRecipientSchema,
  ReportEmailSchema,
  EmailConnectionTestSchema,
  ReportVerificationSchema,
  ReportFormatSchema,
  ReportWebhookSchema,
} from '@hotelqr/contracts';
import type { ReportGenerate, ReportScheduleInput, ReportQuery } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Public } from '../auth/public.decorator.js';
import { EmailDesignSchema } from './email-template.js';
import { ReportsService } from './reports.service.js';
const uuid = new ParseUUIDPipe();
const reason = z.object({ reason: z.string().trim().min(8).max(500) }).strict();
const hold = reason.extend({ hold: z.boolean() });
const retry = z.object({ acknowledgeUnknown: z.boolean().default(false) }).strict();
const revision = z.object({ revision: z.number().int().min(0) }).strict();
const emailTemplateSettings = revision.extend({
  design: EmailDesignSchema,
  approvedWelcomeVersion: z.number().int().min(0),
});
const emailTemplatePreview = z
  .object({
    design: EmailDesignSchema,
    sample: z.enum(['welcome', 'badge']),
  })
  .strict();
const preference = z.object({ emailEnabled: z.boolean(), inAppEnabled: z.boolean() }).strict();
@Controller('api/v1/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly tracking: BrevoTracking,
  ) {}
  @Get('meta') meta(@CurrentUser() actor: StaffUserData) {
    return this.reports.meta(actor);
  }
  @Get('runs') list(
    @CurrentUser() actor: StaffUserData,
    @Query(new ZodValidationPipe(ReportQuerySchema)) q: ReportQuery,
  ) {
    return this.reports.list(actor, q);
  }
  @Get('my') mine(
    @CurrentUser() actor: StaffUserData,
    @Query(new ZodValidationPipe(ReportQuerySchema)) q: ReportQuery,
  ) {
    return this.reports.list(actor, q, true);
  }
  @Post('runs') @Throttle({ default: { limit: 10, ttl: 60_000 } }) create(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(ReportGenerateSchema)) body: ReportGenerate,
    @Headers('idempotency-key') key: string,
  ) {
    return this.reports.create(actor, body, key ?? '');
  }
  @Get('runs/:id') get(@CurrentUser() actor: StaffUserData, @Param('id', uuid) id: string) {
    return this.reports.get(actor, id);
  }
  @Get('runs/:id/download/:format')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async download(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Param('format', new ZodValidationPipe(ReportFormatSchema))
    format: z.infer<typeof ReportFormatSchema>,
    @Query(
      'dataset',
      new ZodValidationPipe(
        z
          .string()
          .regex(/^[a-z_]{1,60}$/)
          .optional(),
      ),
    )
    dataset: string | undefined,
    @Res() reply: FastifyReply,
  ) {
    const file = await this.reports.download(actor, id, format, dataset);
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.name}"`)
      .type(file.mime)
      .send(file.body);
  }
  @Post('runs/:id/regenerate') @Throttle({ default: { limit: 5, ttl: 60_000 } }) regenerate(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(reason)) body: z.infer<typeof reason>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.reports.regenerate(actor, id, body.reason, key ?? '');
  }
  @Post('runs/:id/retry') retryRun(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
  ) {
    return this.reports.retryRun(actor, id);
  }
  @Post('runs/:id/cancel') cancel(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
  ) {
    return this.reports.cancel(actor, id);
  }
  @Patch('runs/:id/hold') hold(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(hold)) body: z.infer<typeof hold>,
  ) {
    return this.reports.setHold(actor, id, body.hold, body.reason);
  }
  @Get('schedules') schedules(
    @CurrentUser() actor: StaffUserData,
    @Query('propertyId', new ZodValidationPipe(z.string().uuid().optional())) id?: string,
  ) {
    return this.reports.schedules(actor, id);
  }
  @Post('schedules/preview') preview(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(ReportScheduleSchema)) body: ReportScheduleInput,
  ) {
    return this.reports.previewSchedule(actor, body);
  }
  @Post('schedules') createSchedule(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(ReportScheduleSchema)) body: ReportScheduleInput,
  ) {
    return this.reports.saveSchedule(actor, body);
  }
  @Put('schedules/:id') async saveSchedule(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(ReportScheduleUpdateSchema))
    body: z.infer<typeof ReportScheduleUpdateSchema>,
  ) {
    const current = await this.reports.db.reportSchedule.findUniqueOrThrow({ where: { id } });
    const { revision, ...input } = body;
    return this.reports.saveSchedule(
      actor,
      { ...input, propertyId: current.propertyId },
      id,
      revision,
    );
  }
  @Post('schedules/:id/pause') pause(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(revision)) body: z.infer<typeof revision>,
  ) {
    return this.reports.pauseSchedule(actor, id, body.revision);
  }
  @Delete('schedules/:id') remove(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(revision)) body: z.infer<typeof revision>,
  ) {
    return this.reports.removeSchedule(actor, id, body.revision);
  }
  @Get('properties/:propertyId/recipients') recipients(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.recipients(actor, id);
  }
  @Post('properties/:propertyId/recipients') saveRecipient(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(ReportRecipientSchema)) body: z.infer<typeof ReportRecipientSchema>,
  ) {
    return this.reports.saveRecipient(actor, id, body);
  }
  @Post('properties/:propertyId/recipients/self') self(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.selfRecipient(actor, id).then((r) => ({ id: r.id }));
  }
  @Delete('recipients/:id') revoke(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
  ) {
    return this.reports.revokeRecipient(actor, id);
  }
  @Post('recipients/:id/suppression') suppression(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(reason.extend({ suppressed: z.boolean() })))
    body: { reason: string; suppressed: boolean },
  ) {
    return this.reports.suppressRecipient(actor, id, body.suppressed, body.reason);
  }
  @Post('recipients/:id/verification')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  sendVerification(@CurrentUser() actor: StaffUserData, @Param('id', uuid) id: string) {
    return this.reports.verifyRecipientSend(actor, id);
  }
  @Post('recipients/:id/verify') @Throttle({ default: { limit: 5, ttl: 60_000 } }) verify(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(ReportVerificationSchema)) body: { code: string },
  ) {
    return this.reports.verifyRecipient(actor, id, body.code);
  }
  @Patch('recipients/:id/preferences') preferences(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(preference)) body: z.infer<typeof preference>,
  ) {
    return this.reports.preferences(actor, id, body);
  }
  @Get('properties/:propertyId/email-template') template(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.emailTemplate(actor, id);
  }
  @Put('properties/:propertyId/email-template') saveTemplate(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(emailTemplateSettings))
    input: z.infer<typeof emailTemplateSettings>,
  ) {
    return this.reports.saveEmailTemplate(actor, id, input);
  }
  @Get('properties/:propertyId/email-template/preview') previewTemplate(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Query(new ZodValidationPipe(emailTemplatePreview)) query: z.infer<typeof emailTemplatePreview>,
  ) {
    return this.reports.previewEmailTemplate(actor, id, query.design, query.sample);
  }
  @Get('properties/:propertyId/channel') channel(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.emailChannel(actor, id);
  }
  @Put('properties/:propertyId/channel') saveChannel(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(ReportEmailSchema)) body: z.infer<typeof ReportEmailSchema>,
  ) {
    return this.reports.saveEmailChannel(actor, id, body);
  }
  @Get('properties/:propertyId/channel/tracking')
  trackingStatus(@CurrentUser() actor: StaffUserData, @Param('propertyId', uuid) id: string) {
    return this.tracking.view(actor, id);
  }
  @Put('properties/:propertyId/channel/tracking')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  configureTracking(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(trackingInput)) body: z.infer<typeof trackingInput>,
  ) {
    return this.tracking.configure(actor, id, body.revision, body.apiKey);
  }
  @Delete('properties/:propertyId/channel/tracking')
  removeTracking(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(revision)) body: z.infer<typeof revision>,
  ) {
    return this.tracking.configure(actor, id, body.revision);
  }
  @Post('properties/:propertyId/channel/tracking/sync')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  syncTracking(@CurrentUser() actor: StaffUserData, @Param('propertyId', uuid) id: string) {
    return this.tracking.sync(id, actor);
  }
  @Post('properties/:propertyId/channel/test')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  testChannel(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(EmailConnectionTestSchema))
    body: { subject?: string; message?: string },
  ) {
    return this.reports.testEmail(actor, id, body);
  }
  @Post('properties/:propertyId/channel/verify')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  confirmChannel(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(ReportVerificationSchema)) body: { code: string },
  ) {
    return this.reports.confirmEmail(actor, id, body.code);
  }
  @Post('properties/:propertyId/channel/webhook-secret') rotateSecret(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.webhookSecret(actor, id);
  }
  @Post('properties/:propertyId/storage/test') storage(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', uuid) id: string,
  ) {
    return this.reports.testStorage(actor, id);
  }
  @Get('deliveries') deliveries(
    @CurrentUser() actor: StaffUserData,
    @Query(new ZodValidationPipe(ReportQuerySchema)) q: ReportQuery,
  ) {
    return this.reports.deliveries(actor, q);
  }
  @Post('deliveries/:id/retry') retryDelivery(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(retry)) body: z.infer<typeof retry>,
  ) {
    return this.reports.retryDelivery(actor, id, body.acknowledgeUnknown);
  }
  @Get('inbox') inbox(@CurrentUser() actor: StaffUserData) {
    return this.reports.inbox(actor);
  }
  @Post('inbox/read') readAll(@CurrentUser() actor: StaffUserData) {
    return this.reports.markRead(actor);
  }
  @Post('inbox/:id/read') readOne(
    @CurrentUser() actor: StaffUserData,
    @Param('id', uuid) id: string,
  ) {
    return this.reports.markRead(actor, id);
  }
  @Public()
  @Post('provider-events/:propertyId/:provider')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  providerEvent(
    @Param('propertyId', uuid) propertyId: string,
    @Param('provider', new ZodValidationPipe(z.enum(['resend', 'brevo'])))
    provider: 'resend' | 'brevo',
    @Req() request: FastifyRequest & { rawBody?: Buffer },
  ) {
    return this.reports.providerEvent(
      propertyId,
      provider,
      request.rawBody ?? Buffer.alloc(0),
      request.headers,
    );
  }
  @Public()
  @Post('email-events/:propertyId')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  event(
    @Param('propertyId', uuid) id: string,
    @Body(new ZodValidationPipe(ReportWebhookSchema)) body: z.infer<typeof ReportWebhookSchema>,
    @Headers('x-hotelqr-report-signature') signature: string,
  ) {
    return this.reports.webhook(id, body, signature ?? '');
  }
}
