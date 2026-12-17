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
