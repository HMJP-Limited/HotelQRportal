import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Put,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { clock } from '../finance/pos-day.js';
import {
  defaultDailyReporting,
  defaultShiftStart,
  editablePlan,
  protectTemplates,
  systemTemplates,
  initial,
  offset,
  publication,
  schedule,
  validatePlan,
  type Edition,
  type Target,
} from './shift-plan.js';

type Tx = Prisma.TransactionClient;
function access(a: Actor, p: string, admin = false) {
  if (
    a.lockedStation ||
    !a.roles.some(
      (r) =>
        r.propertyId === p &&
        (!admin ||
          (!r.outletId &&
            (r.role === 'group_admin' ||
              (r.role === 'property_admin' &&
                a.roles.some((x) => x.propertyId === p && x.role === 'director' && !x.outletId))))),
    )
  )
    throw new ForbiddenException('No access to this shift schedule.');
}
async function hotel(db: Tx, p: string, now = new Date()) {
  const { timeZone: zone, name } = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true, name: true },
  });
  return { zone, name, today: clock(zone, now).date, now };
}
async function directory(db: Tx, p: string) {
  const sites = await db.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: { id: true, nameI18n: true },
  });
  return sites
    .map((o) => ({ id: o.id, name: (o.nameI18n as { en?: string }).en || 'Outlet' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
async function targets(db: Tx, p: string) {
  const outlets = await directory(db, p);
  const people = await db.user.findMany({
    where: { status: 'active', roleAssignments: { some: { propertyId: p } } },
    select: {
      id: true,
      name: true,
      employeeNumber: true,
      roleAssignments: { where: { propertyId: p }, select: { role: true, outletId: true } },
    },
    orderBy: { name: 'asc' },
  });
  const rows: Target[] = [];
  for (const u of people)
    for (const o of outlets) {
      const roles = [
        ...new Set(
          u.roleAssignments.filter((r) => !r.outletId || r.outletId === o.id).map((r) => r.role),
        ),
      ];
      if (roles.length)
        rows.push({
          user: u.id,
          name: u.name + (u.employeeNumber ? ' · ' + u.employeeNumber : ''),
          outlet: o.id,
          roles,
        });
    }
  return { outlets, rows };
}
async function versions(db: Tx, p: string, min: string) {
  // One baseline plus the latest publication per effective date. A newer plan
  // replaces any pending older revisions from its effective day onward.
  return db.$queryRaw<
    Edition[]
  >`SELECT revision,effective::text,settings FROM shift_plans WHERE property_id=${p}
 AND revision >= coalesce((SELECT max(revision) FROM shift_plans WHERE property_id=${p} AND effective<=${min}::date),0)
 AND revision IN (SELECT max(revision) FROM shift_plans WHERE property_id=${p} GROUP BY effective)
 ORDER BY revision DESC`;
}

const preview = publication.omit({ reason: true }).extend({
  user: z.string().uuid(),
  outlet: z.string().uuid(),
  week: publication.shape.effective,
});
async function roster(db: Tx, p: string, userId: string, day: string, zone: string) {
  const at = (n: number) =>
    new Date(Temporal.PlainDate.from(offset(day, n)).toZonedDateTime(zone).epochMilliseconds);
  return db.staffShift.findMany({
    where: {
      propertyId: p,
      userId,
      status: { not: 'cancelled' },
      startsAt: { lt: at(9) },
      endsAt: { gt: at(-3) },
    },
    select: { id: true, startsAt: true, endsAt: true, role: true, outletId: true, origin: true },
  });
}
@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class ShiftPlanController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get('admin/properties/:propertyId/shift-plan')
  @Header('Cache-Control', 'private, no-store')
  async read(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: Actor) {
    access(a, p, true);
    const info = await hotel(this.db, p);
    const history = await this.db.$queryRaw<
      (Edition & { publisher: string; reason: string; published: Date })[]
    >`SELECT s.revision,s.effective::text,s.settings,u.name as publisher,s.reason,s.published FROM shift_plans s JOIN users u ON u.id=s.publisher WHERE s.property_id=${p} ORDER BY s.revision DESC LIMIT 12`;
    const active = (await versions(this.db, p, info.today)).find((x) => x.effective <= info.today);
    const settings = editablePlan(history[0]?.settings ?? initial);
    const reporting = settings.reporting ?? defaultDailyReporting(p);
    return {
      ...info,
      ...(await targets(this.db, p)),
      revision: history[0]?.revision ?? 0,
      settings: {
        ...settings,
        baseline: history.length ? settings.baseline : (reporting?.template ?? settings.baseline),
        reporting,
      },
      systemTemplateIds: systemTemplates.map((t) => t.id),
      effective: history[0]?.effective,
      active: active?.settings.enabled ?? false,
      history,
    };
  }
  @Post('admin/properties/:propertyId/shift-plan/preview')
  @Header('Cache-Control', 'private, no-store')
  async preview(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(preview)) b: z.infer<typeof preview>,
  ) {
    access(a, p, true);
    const { zone, now, today } = await hotel(this.db, p);
    if (
      b.week < today ||
      b.effective < today ||
      b.week > offset(today, 730) ||
      b.effective > offset(today, 366)
    )
      throw new BadRequestException(
        'Preview upcoming dates only. Choose an effective date within one year.',
      );
    const t = (await targets(this.db, p)).rows.find(
      (t) => t.user === b.user && t.outlet === b.outlet,
    );
    if (!t) throw new BadRequestException('Select an employee assigned to the outlet.');
    const editions = await versions(
      this.db,
      p,
      offset(b.week < b.effective ? b.week : b.effective, -3),
    );
    if ((editions[0]?.revision ?? 0) !== b.revision)
      throw new ConflictException('The schedule changed. Reload before previewing.');
    protectTemplates(b.settings);
    validatePlan(
      b.settings,
      [t],
      b.effective,
      editions.find((e) => e.effective < b.effective)?.settings,
      true,
      editions.find((e) => e.effective < b.effective)?.effective,
    );
    const result = schedule(
      [{ ...b, revision: b.revision + 1 }, ...editions],
      t,
      b.week,
      zone,
      await roster(this.db, p, b.user, b.week, zone),
      now,
    );
    return Array.from({ length: 7 }, (_, i) => {
      const day = offset(b.week, i);
      return {
        day,
        periods: result.periods.filter((w) => w.day === day),
        status: result.ambiguous.includes(day)
          ? 'Review dates'
          : result.off.includes(day)
            ? 'Day off'
            : 'Unscheduled',
      };
    });
  }
  @Put('admin/properties/:propertyId/shift-plan')
  async publish(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(publication)) b: z.infer<typeof publication>,
    @Headers('x-step-up-token') token?: string,
  ) {
    access(a, p, true);
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the shift schedule change.' },
      });
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
      const info = await hotel(tx, p);
      if (b.effective < info.today || b.effective > offset(info.today, 366))
        throw new BadRequestException('Use today or a date within the next year.');
      const editions = await versions(tx, p, offset(b.effective, -1));
      if ((editions[0]?.revision ?? 0) !== b.revision)
        throw new ConflictException('The schedule changed. Reload before publishing.');
      const { rows } = await targets(tx, p);
      const activeUsers = new Set(rows.map((r) => r.user));
      const priorOverrides = new Set(editions[0]?.settings.reporting?.staff.map((r) => r.user));
      if (
        b.settings.reporting?.staff.some(
          (r) => !activeUsers.has(r.user) && !priorOverrides.has(r.user),
        )
      )
        throw new BadRequestException('Select active staff for Daily Summary overrides.');
      protectTemplates(b.settings);
      validatePlan(
        b.settings,
        rows,
        b.effective,
        editions.find((e) => e.effective < b.effective)?.settings,
        false,
        editions.find((e) => e.effective < b.effective)?.effective,
      );
      const revision = b.revision + 1;
      await tx.$executeRaw`INSERT INTO shift_plans(property_id,revision,effective,settings,publisher,reason) VALUES(${p},${revision},${b.effective}::date,${JSON.stringify(b.settings)}::jsonb,${a.id},${b.reason})`;
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: a.id,
          actorType: 'staff',
          action: 'shift_plan.published',
          targetType: 'property',
          targetId: p,
          reason: b.reason,
          after: { revision, effective: b.effective, enabled: b.settings.enabled },
        },
      });
    });
    return this.read(p, a);
  }
  @Get('staff/properties/:propertyId/my-shifts')
  @Header('Cache-Control', 'private, no-store')
  async mine(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: Actor) {
    access(a, p);
    return staffSchedule(this.db, p, a);
  }
}

export async function staffSchedule(db: Tx, p: string, a: Actor, at = new Date()) {
  const info = await hotel(db, p, at),
    { today, zone, now } = info;
  const [editions, outlets, manual] = await Promise.all([
    versions(db, p, offset(today, -3)),
    directory(db, p),
    roster(db, p, a.id, today, zone),
  ]);
  const defaultReporting = defaultDailyReporting(p);
  const fallback: Edition[] =
    defaultReporting?.template && !editions.length
      ? [
          {
            revision: 0,
            effective: defaultShiftStart,
            settings: {
              ...initial,
              enabled: true,
              baseline: defaultReporting.template,
              reporting: defaultReporting,
            },
          },
        ]
      : [];
  const workEditions = (editions.length ? editions : fallback).map((edition) => {
    const { settings } = edition;
    if (settings.enabled || !settings.reporting?.template) return edition;
    return {
      ...edition,
      settings: { ...settings, enabled: true, rules: [], baseline: settings.reporting.template },
    };
  });
  return {
    ...info,
    outlets: outlets.flatMap((o) => {
      const roles = a.roles
        .filter((r) => r.propertyId === p && (!r.outletId || r.outletId === o.id))
        .map((r) => r.role);
      if (!roles.length) return [];
      return [
        {
          ...o,
          ...schedule(
            workEditions,
            { outlet: o.id, user: a.id, roles, name: a.name },
            today,
            zone,
            manual,
            now,
          ),
        },
      ];
    }),
  };
}
