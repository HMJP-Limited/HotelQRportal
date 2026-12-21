import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  Logger,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

export function clock(timeZone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: [parts.year, parts.month, parts.day].join('-'),
    time: parts.hour + ':' + parts.minute,
  };
}
const rule = z
  .object({
    outletId: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    enabled: z.boolean(),
    floatMinor: z.number().int().min(0).max(2147483647),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();
type Rule = z.infer<typeof rule> & { propertyId: string; actorId: string };
const logger = new Logger('POS day');
async function lock(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'pos-day:' + id}))`;
}
export async function ensureDay(db: PrismaClient, outletId: string, propertyId: string) {
  const enabled = await db.$queryRaw<
    { enabled: boolean }[]
  >`SELECT enabled FROM pos_day_rules WHERE "outletId"=${outletId} AND "propertyId"=${propertyId} AND enabled`;
  if (!enabled.length) return;
  return db
    .$transaction(async (tx) => {
      await lock(tx, outletId);
      const [r] = await tx.$queryRaw<
        Rule[]
      >`SELECT * FROM pos_day_rules WHERE "outletId"=${outletId} AND "propertyId"=${propertyId} AND enabled FOR UPDATE`;
      if (!r) return;
      const o = await tx.outlet.findFirst({
        where: { id: outletId, propertyId, status: 'active', property: { status: 'active' } },
        select: { property: { select: { baseCurrency: true, timeZone: true } } },
      });
      if (!o) return;
      const local = clock(o.property.timeZone);
      if (local.time < r.startTime) return;
      const businessDate = new Date(local.date);
      if (
        await tx.businessDay.findFirst({
          where: { outletId, OR: [{ status: 'open' }, { businessDate: { gte: businessDate } }] },
          select: { id: true },
        })
      )
        return;
      if (
        !(await tx.roleAssignment.findFirst({
          where: {
            userId: r.actorId,
            role: 'group_admin',
            propertyId,
            outletId: null,
            user: { status: 'active' },
          },
        }))
      )
        return;
      const day = await tx.businessDay.create({
        data: {
          propertyId,
          outletId,
          businessDate,
          currency: o.property.baseCurrency,
          openingFloatMinor: r.floatMinor,
          openingNotes:
            'Automatic opening approved in QR Admin · ' + r.startTime + ' ' + o.property.timeZone,
          openedBy: r.actorId,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId,
          action: 'business_day.opened',
          actorType: 'system',
          targetType: 'business_day',
          targetId: day.id,
          after: {
            approvedBy: r.actorId,
            revision: r.revision,
            outletId,
            date: local.date,
            floatMinor: r.floatMinor,
          },
        },
      });
    })
    .catch((e) => {
      if (e?.code !== 'P2002') throw e;
    });
}

@Injectable()
export class DayScheduler {
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private db: PrismaClient) {}
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 60000);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const rows = await this.db.$queryRaw<
        Rule[]
      >`SELECT "propertyId","outletId" FROM pos_day_rules r WHERE enabled AND NOT EXISTS (SELECT 1 FROM business_days b WHERE b."outletId"=r."outletId" AND b.status='open')`;
      for (const r of rows)
        await ensureDay(this.db, r.outletId, r.propertyId).catch(() =>
          logger.error('Opening failed for outlet ' + r.outletId),
        );
    } catch {
      logger.error('Schedule unavailable. Retrying in one minute.');
    } finally {
      this.busy = false;
    }
  }
}
const resolveOffline = z
  .object({
    batch: z.string().uuid(),
    reason: z.string().trim().min(10).max(200),
    reviewed: z.literal(true),
  })
  .strict();
type ReviewBatch = {
  opening: number;
  baseline: number;
  counted: number;
  entries: {
    id: string;
    amount: number;
    method: string;
    request: string | null;
    order: string | null;
    reference: string | null;
  }[];
};
@Controller('api/v1/admin/properties/:id/pos-days')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class DayRulesController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  private owner(id: string, a: StaffUserData) {
    if (!a.roles.some((r) => r.propertyId === id && !r.outletId && r.role === 'group_admin'))
      throw new ForbiddenException();
  }
  @Get('offline')
  async offline(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    this.owner(id, actor);
    const rows = await this.db.$queryRaw<
      {
        id: string;
        outletId: string;
        cashier: string;
        terminal: string;
        day: string;
        payload: ReviewBatch;
        result: null | {
          resolved?: boolean;
          reason: string;
          variance: number;
          rejected: unknown[];
        };
      }[]
    >`
     SELECT f.id,f."outletId",u.name AS cashier,d.terminal->>'name' AS terminal,f."businessDate"::text AS day,f.payload,f.result
     FROM pos_offline_finance f JOIN users u ON u.id=f."cashierId" LEFT JOIN staff_devices d ON d.id=f."deviceId" AND d."propertyId"=f."propertyId"
     WHERE f."propertyId"=${id} ORDER BY (f.result IS NULL) DESC,f."receivedAt" DESC LIMIT 100`;
    const orders = await this.db.order.findMany({
      where: {
        propertyId: id,
        id: {
          in: rows.flatMap((r) => r.payload.entries.flatMap((e) => (e.order ? [e.order] : []))),
        },
      },
      select: { id: true, number: true },
    });
    const numbers = new Map(orders.map((o) => [o.id, o.number]));
    return rows.map(({ payload, result, ...row }) => {
      const expected =
        payload.baseline +
        payload.entries.reduce((v, e) => v + (e.method === 'cash_on_delivery' ? e.amount : 0), 0);
      return {
        ...row,
        status: !result ? 'Pending' : result.resolved ? 'Reviewed without posting' : 'Reconciled',
        counted: payload.counted,
        expected,
        reason: result?.reason,
        rejected: result?.rejected.length ?? 0,
        entries: payload.entries.map((e) => ({
          number: e.order ? numbers.get(e.order) : 'L-' + e.request?.slice(0, 8).toUpperCase(),
          method:
            e.method === 'manual_pos'
              ? 'POS'
              : e.method === 'manual_transfer'
                ? 'Transfer'
                : 'Cash',
          amount: e.amount,
          suffix: e.reference?.slice(-3),
        })),
      };
    });
  }
  @Put('offline')
  async resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(resolveOffline)) input: z.infer<typeof resolveOffline>,
  ) {
    this.owner(id, actor);
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to resolve this offline shift',
        },
      });
    return this.db.$transaction(async (tx) => {
      const [record] = await tx.$queryRaw<
        { payload: ReviewBatch }[]
      >`SELECT payload FROM pos_offline_finance WHERE id=${input.batch} AND "propertyId"=${id} AND result IS NULL FOR UPDATE`;
      if (!record) throw new ConflictException('Refresh this shift before continuing.');
      const b = record.payload;
      const expected =
        b.baseline +
        b.entries.reduce((v, e) => v + (e.method === 'cash_on_delivery' ? e.amount : 0), 0);
      const result = {
        resolved: true,
        reason: input.reason,
        expected,
        counted: b.counted,
        variance: b.counted - expected,
        posted: [],
        rejected: b.entries.map((e) => ({ id: e.id, reason: 'Owner review · no posting' })),
      };
      await tx.$executeRaw`UPDATE pos_offline_finance SET result=${JSON.stringify(result)}::jsonb,"finalizedAt"=now() WHERE id=${input.batch}`;
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorType: 'staff',
          actorId: actor.id,
          targetId: input.batch,
          targetType: 'offline_shift',
          action: 'offline.shift.resolved_without_posting',
          reason: input.reason,
          after: result,
        },
      });
      return { resolved: true };
    });
  }
  @Get()
  async read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    this.owner(id, actor);
    const p = await this.db.property.findUniqueOrThrow({
      where: { id },
      select: {
        timeZone: true,
        baseCurrency: true,
        outlets: { select: { id: true, status: true, nameI18n: true } },
      },
    });
    const rules = await this.db.$queryRaw<
      Rule[]
    >`SELECT * FROM pos_day_rules WHERE "propertyId"=${id}`;
    const days = await this.db.businessDay.findMany({
      where: { propertyId: id, status: 'open' },
      select: { outletId: true, businessDate: true },
    });
    return {
      currency: p.baseCurrency,
      timeZone: p.timeZone,
      today: clock(p.timeZone).date,
      outlets: p.outlets
        .map((o) => {
          const r = rules.find((x) => x.outletId === o.id);
          return {
            outletId: o.id,
            name: String((o.nameI18n as any)?.en ?? Object.values(o.nameI18n ?? {})[0] ?? 'Outlet'),
            active: o.status === 'active',
            open: days
              .find((d) => d.outletId === o.id)
              ?.businessDate.toISOString()
              .slice(0, 10),
            enabled: r?.enabled ?? false,
            startTime: r?.startTime ?? '00:00',
            floatMinor: r?.floatMinor ?? 0,
            revision: r?.revision ?? 0,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
  @Put()
  async save(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(rule)) r: z.infer<typeof rule>,
  ) {
    this.owner(id, actor);
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change automatic opening',
        },
      });
    await this.db.$transaction(async (tx) => {
      await lock(tx, r.outletId);
      await tx.outlet.findFirstOrThrow({
        where: { id: r.outletId, propertyId: id, ...(r.enabled ? { status: 'active' } : {}) },
      });
      const [old] = await tx.$queryRaw<
        Rule[]
      >`SELECT * FROM pos_day_rules WHERE "propertyId"=${id} AND "outletId"=${r.outletId} FOR UPDATE`;
      if ((old?.revision ?? 0) !== r.revision)
        throw new ConflictException('Schedule changed. Reload before saving.');
      await tx.$executeRaw`INSERT INTO pos_day_rules ("propertyId","outletId","actorId","startTime","floatMinor",enabled) VALUES (${id},${r.outletId},${actor.id},${r.startTime},${r.floatMinor},${r.enabled}) ON CONFLICT ("outletId") DO UPDATE SET "actorId"=EXCLUDED."actorId","startTime"=EXCLUDED."startTime","floatMinor"=EXCLUDED."floatMinor",enabled=EXCLUDED.enabled,revision=pos_day_rules.revision+1,"updatedAt"=CURRENT_TIMESTAMP WHERE pos_day_rules."propertyId"=${id}`;
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorId: actor.id,
          actorType: 'staff',
          action: 'pos.day.schedule',
          targetType: 'outlet',
          targetId: r.outletId,
          after: { ...r, revision: r.revision + 1 },
        },
      });
    });
    return this.read(id, actor);
  }
}
