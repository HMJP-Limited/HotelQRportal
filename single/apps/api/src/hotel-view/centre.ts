import { statementFields } from './statement.js';
import { DayRulesController } from '../finance/pos-day.js';
import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  ForbiddenException,
  NotFoundException,
  Header,
  BadRequestException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  ReportGenerateSchema,
  ReportScheduleSchema,
  ReportQuerySchema,
  ReportRecipientSchema,
  ReportVerificationSchema,
} from '@hotelqr/contracts';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import { AuthService } from '../auth/auth.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { ViewGuard, check, parse, type Viewer } from './access.js';

const command = z
  .object({
    action: z.enum([
      'generate',
      'schedule',
      'pause',
      'remove',
      'correct',
      'retry',
      'cancel',
      'hold',
      'retryDelivery',
      'recipient',
      'revoke',
      'preferences',
      'verify',
      'sendCode',
      'self',
      'readAll',
      'suppress',
      'testStorage',
      'resolveBatch',
      'previewSchedule',
      'testEmail',
      'verifyChannel',
      'read',
    ]),
    id: z.string().uuid().optional(),
    fields: statementFields.optional(),
    key: z.string().uuid().optional(),
    revision: z.number().int().nonnegative().optional(),
    reason: z.string().trim().min(8).max(500).optional(),
    enabled: z.boolean().optional(),
    code: z.string().max(64).optional(),
    data: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

@Controller('api/v1/hotel-view/:p/centre')
@UseGuards(ViewGuard)
export class ReportCentre {
  constructor(
    private db: PrismaClient,
    private reports: ReportsService,
    private auth: AuthService,
  ) {}
  async access(user: Viewer, p: string) {
    const opts = await check(this.db, user, p);
    if (!opts.exports) throw new ForbiddenException('Report access disabled.');
    return opts;
  }
  @Get(':kind')
  @Header('Cache-Control', 'no-store')
  async load(
    @CurrentUser() user: Viewer,
    @Param('p') p: string,
    @Param('kind') kind: string,
    @Query() raw: Record<string, string>,
  ) {
    const opts = await this.access(user, p);
    if (['channel', 'deliveries', 'schedules'].includes(kind) && !opts.controls)
      throw new ForbiddenException();
    if (kind === 'batches') {
      if (!opts.controls) throw new ForbiddenException();
      return { items: await new DayRulesController(this.db, this.auth).offline(p, user) };
    }
    if (kind === 'channel') {
      const channel = await this.reports.emailChannel(user, p);
      return {
        provider: channel.provider,
        enabled: channel.enabled,
        verified: channel.testedRevision === channel.revision,
        testedAt: channel.testedAt,
        storageConfigured: channel.storageConfigured,
        webhookConfigured: channel.webhookConfigured || channel.nativeWebhookConfigured,
      };
    }
    if (kind === 'settings') {
      const { recipients, users } = opts.controls
        ? await this.reports.recipients(user, p)
        : { recipients: [], users: [] };
      const outlets = await this.db.outlet.findMany({
        where: { propertyId: p },
        select: { id: true, nameI18n: true },
      });
      return {
        recipients: recipients.map((r) => ({ ...r, user: { name: r.user.name } })),
        users: users.map((u) => ({ id: u.id, name: u.name, allowedPacks: u.allowedPacks })),
        outlets,
      };
    }
    if (kind === 'schedules') {
      const items = await this.reports.schedules(user, p);
      const choices = await this.db.auditLog.findMany({
        where: {
          propertyId: p,
          actorId: user.id,
          action: 'owner.statement.fields',
          targetId: { in: items.map((i) => i.id) },
        },
        distinct: ['targetId'],
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { after: true, targetId: true },
      });
      return {
        items: items.map((i) => ({
          ...i,
          fields:
            (choices.find((c) => c.targetId === i.id)?.after as { fields: string[] } | undefined)
              ?.fields ?? [],
        })),
      };
    }
    if (kind === 'inbox') {
      const inbox = await this.reports.inbox(user);
      return {
        items: inbox.items.filter((n) => n.propertyId === p),
        recipients: inbox.recipients.filter((r) => r.propertyId === p),
      };
    }
    if (kind === 'preview') {
      const id = parse(z.string().uuid(), raw.id);
      const run = await this.reports.get(user, id);
      if (run.propertyId !== p) throw new NotFoundException();
      const versions = await this.db.reportRun.findMany({
        where: {
          propertyId: p,
          OR: [{ id: run.supersedesId ?? id }, { supersedesId: run.supersedesId ?? id }],
        },
        select: { id: true, revision: true, status: true, createdAt: true },
        orderBy: { revision: 'desc' },
      });
      return { ...run, versions };
    }
    const q = parse(ReportQuerySchema, { ...raw, propertyId: p });
    if (kind === 'deliveries') return this.reports.deliveries(user, q);
    if (kind !== 'library') throw new NotFoundException();
    const page = await this.reports.list(user, q);
    return { ...page, items: page.items.map(({ preview: _preview, ...r }) => r) };
  }
  @Post('verification')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  async verification(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() raw: unknown) {
    return this.execute(user, p, raw, true);
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async change(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() raw: unknown) {
    return this.execute(user, p, raw, false);
  }
  private async execute(user: Viewer, p: string, raw: unknown, verification: boolean) {
    const opts = await this.access(user, p);
    const { fields, action, id, key, revision, reason, enabled, code, data } = parse(command, raw);
    if (verification !== ['verify', 'sendCode', 'testEmail', 'verifyChannel'].includes(action))
      throw new BadRequestException();
    if (action === 'readAll') {
      await this.db.reportNotification.updateMany({
        where: { propertyId: p, userId: user.id, readAt: null },
        data: { readAt: new Date() },
      });
      return { ok: true };
    }
    const item = () => parse(z.string().uuid(), id);
    const input = { ...data, propertyId: p };
    if (action === 'read') {
      const result = await this.db.reportNotification.updateMany({
        where: { id: item(), userId: user.id, run: { propertyId: p } },
        data: { readAt: new Date() },
      });
      if (!result.count) throw new NotFoundException();
      return { ok: true };
    }
    if (action === 'previewSchedule') {
      if (!opts.controls) throw new ForbiddenException();
      return this.reports.previewSchedule(user, parse(ReportScheduleSchema, input));
    }
    const gen = action === 'generate' ? parse(ReportGenerateSchema, input) : null;
    const elevated = !gen || gen.recipientIds.length > 0 || gen.channels.includes('email');
    if (elevated) {
      if (!opts.controls) throw new ForbiddenException('Executive controls disabled.');
      const proof = await this.auth.stepUp(user.id, parse(z.string().min(6), code));
      if (action === 'resolveBatch')
        return new DayRulesController(this.db, this.auth).resolve(p, user, proof.stepUpToken, {
          batch: item(),
          reviewed: parse(z.literal(true), enabled),
          reason: parse(z.string().trim().min(10).max(200), reason),
        });
    }
    const requestKey = () => parse(z.string().uuid(), key);
    if (gen) return this.reports.create(user, gen, requestKey());
    const version = () => parse(z.number().int().nonnegative(), revision);
    const requiredReason = () => parse(z.string().min(8), reason);
    if (action === 'self') {
      await this.reports.selfRecipient(user, p);
      return { ok: true };
    }
    if (action === 'testStorage') {
      await this.reports.testStorage(user, p);
      return { ok: true };
    }
    if (action === 'testEmail') {
      await this.reports.testEmail(user, p, {});
      return { ok: true };
    }
    if (action === 'verifyChannel') {
      await this.reports.confirmEmail(user, p, parse(ReportVerificationSchema, data).code);
      return { ok: true };
    }
    if (action === 'schedule') {
      const schedule = parse(ReportScheduleSchema, input);
      if (
        fields?.length &&
        (schedule.pack !== 'management' ||
          schedule.outletIds.length > 1 ||
          schedule.recipientIds.length)
      )
        throw new BadRequestException(
          'Choose management, one outlet or the whole hotel, and self delivery.',
        );
      const saved = await this.reports.saveSchedule(user, schedule, id, id ? version() : undefined);
      if (fields)
        await this.db.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: user.id,
            propertyId: p,
            action: 'owner.statement.fields',
            targetType: 'report_schedule',
            targetId: saved.id,
            after: { fields },
          },
        });
    } else if (action === 'recipient') {
      await this.reports.saveRecipient(user, p, parse(ReportRecipientSchema, data));
    } else {
      const where = { propertyId: p, id: item() };
      if (action === 'pause' || action === 'remove') {
        if (!(await this.db.reportSchedule.count({ where }))) throw new NotFoundException();
        if (action === 'pause') await this.reports.pauseSchedule(user, item(), version());
        else await this.reports.removeSchedule(user, item(), version());
      } else if (action === 'retryDelivery') {
        if (!(await this.db.reportDelivery.count({ where }))) throw new NotFoundException();
        await this.reports.retryDelivery(user, item(), enabled === true);
      } else if (['suppress', 'revoke', 'preferences', 'verify', 'sendCode'].includes(action)) {
        if (!(await this.db.reportRecipient.count({ where }))) throw new NotFoundException();
        if (action === 'suppress')
          await this.reports.suppressRecipient(
            user,
            item(),
            parse(z.boolean(), enabled),
            requiredReason(),
          );
        if (action === 'revoke') await this.reports.revokeRecipient(user, item());
        if (action === 'preferences')
          await this.reports.preferences(
            user,
            item(),
            parse(
              z.object({ emailEnabled: z.boolean(), inAppEnabled: z.boolean() }).strict(),
              data,
            ),
          );
        if (action === 'verify')
          await this.reports.verifyRecipient(
            user,
            item(),
            parse(ReportVerificationSchema, data).code,
          );
        if (action === 'sendCode') await this.reports.verifyRecipientSend(user, item());
      } else {
        if (!(await this.db.reportRun.count({ where }))) throw new NotFoundException();
        if (action === 'retry') await this.reports.retryRun(user, item());
        else if (action === 'cancel') await this.reports.cancel(user, item());
        else if (action === 'hold')
          await this.reports.setHold(user, item(), parse(z.boolean(), enabled), requiredReason());
        else if (action === 'correct')
          return this.reports.regenerate(user, item(), requiredReason(), requestKey());
        else throw new BadRequestException();
      }
    }
    return { ok: true };
  }
}
