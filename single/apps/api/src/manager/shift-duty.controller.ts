import { staffAssignment } from '@hotelqr/contracts';
import {
  correctionInput,
  previewChange,
  candidates,
  policy,
  rolePolicy,
} from './shift-correction.js';
import { createHash } from 'node:crypto';
import { reloadActor } from './transaction-policy.js';
import { closingSnapshot } from '../reports/shift-reports.js';
import { cashierProperties, checkedIn } from '../auth/cashier-duty.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { pendingApprovals } from './staff-shifts.js';
import { AllowTask, myTasks } from '../staff/tasks.js';
import { boardQuery, boardShift, outputQuery, shiftBoard, shiftOutput } from './staff-shifts.js';
import { preferences, configure, shiftHistory, detail } from '../reports/shift-reports.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient, type StaffShift } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { clock } from '../finance/pos-day.js';
import { dateWindow } from '../reports/report-calendar.js';
import {
  dailyReporting,
  dutyWindow,
  dutyWindows,
  initial,
  localShiftTime,
  offset,
  periodFor,
  type Edition,
} from './shift-plan.js';

type Tx = Prisma.TransactionClient;
const reason = z.string().trim().min(3).max(300);
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const selection = z.strictObject({ day: z.iso.date(), outletId: z.uuid() });
const startInput = selection.extend({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() });
const requestInput = z.strictObject({ requestedEnd: localTime, reason });
export const endInput = z.strictObject({
  updatedAt: z.iso.datetime(),
  confirm: z
    .strictObject({
      reason: z.string().trim().min(3).max(240),
      review: z.string().length(64),
      acknowledge: z.literal(true),
    })
    .optional(),
});
const change = z.strictObject({ updatedAt: z.iso.datetime(), reason });
export const extendInput = z.discriminatedUnion('decision', [
  change.extend({ decision: z.literal('extend'), endsAt: localTime }),
  change.extend({ decision: z.literal('approved'), requestId: z.uuid(), endsAt: localTime }),
  change.extend({ decision: z.literal('declined'), requestId: z.uuid() }),
]);
const adjustInput = z.strictObject({
  startsAt: localTime,
  endsAt: localTime,
  updatedAt: z.iso.datetime(),
  reason,
});
const decideInput = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approved'), endsAt: localTime, reason }),
  z.strictObject({ decision: z.literal('declined'), reason }),
]);
const queueQuery = z.strictObject({
  day: z.iso.date().optional(),
  staff: z.string().trim().max(80).optional(),
});

function allow(actor: Actor, propertyId: string, admin = false) {
  if (
    actor.lockedStation ||
    !actor.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!admin || (!r.outletId && ['group_admin', 'property_admin'].includes(r.role))),
    )
  )
    throw new ForbiddenException('You do not have access to these shifts.');
}

async function hotel(db: Tx, propertyId: string, now = new Date()) {
  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { timeZone: true },
  });
  return { zone: property.timeZone, today: clock(property.timeZone, now).date, now };
}
const localEntry = (time: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(+time)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'minute' });
const snapshot = (shift: Pick<StaffShift, 'startsAt' | 'endsAt'>) => ({
  startsAt: shift.startsAt.toISOString(),
  endsAt: shift.endsAt.toISOString(),
});
const dutySelect = {
  status: true,
  outletId: true,
  id: true,
  startsAt: true,
  endsAt: true,
  origin: true,
  updatedAt: true,
  userId: true,
} as const;

async function sites(db: Tx, propertyId: string, actor: Actor) {
  const roles = actor.roles.filter((r) => r.propertyId === propertyId);
  return (
    await db.outlet.findMany({
      where: {
        propertyId,
        status: 'active',
        ...(!roles.some((r) => !r.outletId) && {
          id: { in: roles.flatMap((r) => r.outletId ?? []) },
        }),
      },
      select: { id: true, nameI18n: true },
    })
  )
    .map((o) => ({ id: o.id, name: (o.nameI18n as { en?: string }).en || 'Outlet' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function latestDuty(db: Tx, propertyId: string, userId: string, at: Date) {
  return db.staffShift.findFirst({
    where: { propertyId, userId, status: { not: 'cancelled' }, startsAt: { lte: at } },
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    select: dutySelect,
  });
}

// Read persisted staff windows rather than the calendar's projected occurrences.
export async function reportingDuty(
  db: Tx,
  propertyId: string,
  userId: string,
  outletId: string,
  day: string | undefined,
  zone: string,
  now: Date,
) {
  const window = day ? dateWindow(day, day, zone) : undefined;
  return db.staffShift.findFirst({
    where: {
      propertyId,
      userId,
      status: { not: 'cancelled' },
      OR: [{ outletId: null }, { outletId }],
      startsAt: window ? { gte: window.start, lt: window.end, lte: now } : { lte: now },
    },
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    select: { id: true, startsAt: true, endsAt: true },
  });
}

async function plannedDuty(
  db: Tx,
  propertyId: string,
  actor: Actor,
  input: z.infer<typeof selection>,
  now: Date,
) {
  const info = await hotel(db, propertyId, now);
  const available = await sites(db, propertyId, actor);
  const outlet = available.find((o) => o.id === input.outletId);
  if (!outlet) throw new ForbiddenException('Choose an assigned service outlet.');
  if (input.day < offset(info.today, -3) || input.day > info.today)
    throw new BadRequestException(
      'Choose today or the start date of your current overnight shift.',
    );
  const roles = actor.roles
    .filter((r) => r.propertyId === propertyId && (!r.outletId || r.outletId === outlet.id))
    .map((r) => r.role);
  const assigned = await latestDuty(db, propertyId, actor.id, now);
  if (
    (assigned?.origin === 'roster' || assigned?.origin === 'correction') &&
    assigned.status === 'scheduled' &&
    assigned.endsAt > now &&
    cashierProperties(actor).includes(propertyId)
  ) {
    if (
      (assigned.outletId && assigned.outletId !== outlet.id) ||
      clock(info.zone, assigned.startsAt).date !== input.day
    )
      throw new BadRequestException('Choose the assigned outlet and shift start date.');
    return { ...assigned, zone: info.zone, name: 'Assigned shift', role: roles[0]! };
  }
  const [edition] = await db.$queryRaw<Edition[]>`
    SELECT revision,effective::text,settings FROM shift_plans WHERE property_id=${propertyId}
    AND effective<=${input.day}::date ORDER BY revision DESC LIMIT 1`;
  const planned = edition?.settings.enabled
    ? dutyWindows(
        edition,
        { outlet: outlet.id, user: actor.id, roles, name: actor.name },
        input.day,
        info.zone,
      )
    : null;
  const defaultTemplate = (edition?.settings ?? initial).templates.find(
    (t) => t.id === (edition?.settings ?? initial).baseline,
  )!;
  const choices = planned ?? [
    {
      name: 'Assigned shift',
      ...dutyWindow(
        input.day,
        (await dailyReporting(db, propertyId, actor.id, input.day)) ?? periodFor(defaultTemplate),
        info.zone,
      ),
    },
  ];
  if (!choices.length) throw new BadRequestException('The selected date is a scheduled day off.');
  const active = choices.filter((window) => window.startsAt <= now && window.endsAt > now);
  if (active.length !== 1)
    throw new BadRequestException('No shift for that start date covers the current time.');
  return { ...active[0]!, zone: info.zone, role: roles[0]! };
}

async function transaction<T>(db: PrismaClient, fn: (tx: Tx) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 30000 });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === 'P2034' && attempt < 2) continue;
      if (error.code === 'P2034' || error.code === 'P2002')
        throw new ConflictException('The shift changed. Refresh and try again.');
      throw error;
    }
  }
}

async function checkOverlap(tx: Tx, userId: string, startsAt: Date, endsAt: Date, id?: string) {
  if (endsAt <= startsAt) throw new BadRequestException('Shift end must be after its start.');
  if (
    await tx.staffShift.findFirst({
      where: {
        userId,
        status: { not: 'cancelled' },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(id && { id: { not: id } }),
      },
      select: { id: true },
    })
  )
    throw new ConflictException('This time overlaps another shift assigned to the staff member.');
}
async function audit(
  tx: Tx,
  actor: Actor,
  propertyId: string,
  shiftId: string,
  action: string,
  before: Prisma.InputJsonObject | undefined,
  after: Prisma.InputJsonObject,
  note?: string,
) {
  await tx.auditLog.create({
    data: {
      propertyId,
      targetType: 'staff_shift',
      targetId: shiftId,
      actorType: 'staff',
      actorId: actor.id,
      action: 'staff_shift.' + action,
      before,
      after,
      reason: note,
    },
  });
}

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class ShiftDutyController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    @Optional() private gateway?: RealtimeGateway,
  ) {}

  // Re-check current roles, outlet coverage and granular write grants. The
  // socket carries only an invalidation. The approval queue is durable.
  private async notify(p: string, staffId: string) {
    if (!this.gateway) return;
    try {
      this.gateway.shiftChanged(p, [staffId]);
      const ids = await this.db.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT a."userId" AS id FROM role_assignments a
        LEFT JOIN staff_effective_grants g ON g.assignment_id=a.id AND g.user_id=a."userId"
        WHERE a."propertyId"=${p} AND a."userId"<>${staffId}
        AND (a.role IN ('group_admin','property_admin','hotel_manager') OR 'shifts.manage'=ANY(g.tasks))`;
      const users = await this.db.user.findMany({
        where: { id: { in: ids.map((r) => r.id) }, status: 'active' },
        select: {
          id: true,
          name: true,
          email: true,
          roleAssignments: { where: { propertyId: p } },
        },
      });
      await Promise.allSettled(
        users.map(async (u) => {
          const roles = u.roleAssignments
            .filter((r) => r.scope !== 'unassigned')
            .map((r) => ({ propertyId: p, role: r.role, outletId: r.outletId ?? undefined }));
          const actor: Actor = { id: u.id, name: u.name, email: u.email, propertyId: p, roles };
          actor.grants = await myTasks(this.db, actor);
          if (
            (await pendingApprovals(this.db, p, actor)) ||
            roles.some((r) => !r.outletId && ['group_admin', 'property_admin'].includes(r.role))
          )
            this.gateway!.shiftChanged(p, [actor.id]);
        }),
      );
    } catch {
      // A transport outage must not turn an already committed request into a failed submission.
      console.warn('Shift notification unavailable. The approval queue will refresh on reconnect.');
    }
  }

  @Get('staff/oversight/:propertyId/shift-approvals')
  @AllowTask('shifts.manage')
  @Header('Cache-Control', 'private, no-store')
  async approvals(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: Actor) {
    allow(a, p);
    return { pending: await pendingApprovals(this.db, p, a) };
  }

  private admin(actor: Actor, propertyId: string, token?: string, write = false) {
    allow(actor, propertyId, true);
    if (write && !this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the shift change.' },
      });
  }

  @Put('admin/properties/:propertyId/shift-duty/policy/roles')
  async policyUpdate(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(rolePolicy)) b: z.infer<typeof rolePolicy>,
    @Headers('x-step-up-token') token?: string,
  ) {
    this.admin(a, p, token, true);
    return transaction(this.db, async (tx) => {
      allow(await reloadActor(tx, a.id), p, true);
      const before = await policy(tx, p);
      if (before.revision !== b.revision)
        throw new ConflictException('Settings changed. Refresh first.');
      const { revision, ...settings } = b;
      await tx.$executeRaw`insert into shift_correction_policy(property_id,revision,settings) values(${p},${revision + 1},${JSON.stringify(settings)}::jsonb) on conflict(property_id) do update set revision=excluded.revision,settings=excluded.settings`;
      await audit(tx, a, p, p, 'correction_policy', before, {
        ...settings,
        revision: revision + 1,
      });
      return { saved: true };
    });
  }

  @Post('staff/oversight/:propertyId/staff-shifts/corrections/review')
  @AllowTask('shifts.backdate', 'shifts.create_missing')
  @Header('Cache-Control', 'private, no-store')
  async correct(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(correctionInput)) b: z.infer<typeof correctionInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    allow(a, p);
    if (b.confirm && !this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the shift correction.' },
      });
    const result = await transaction(this.db, async (tx) => {
      const actor = await reloadActor(tx, a.id);
      allow(actor, p);
      const current = await tx.roleAssignment.findMany({
        where: { userId: a.id, propertyId: p },
        select: {
          role: true,
          scope: true,
          outletId: true,
          propertyId: true,
          user: { select: { jobTitle: true } },
        },
      });
      actor.roles = current
        .filter((r) => r.scope !== 'unassigned')
        .map((r) => ({
          role: staffAssignment(r).role,
          propertyId: p,
          outletId: r.outletId ?? undefined,
        }));
      actor.supervisor = /\bsupervisor\b/i.test(current[0]?.user.jobTitle ?? '');
      allow(actor, p);
      actor.grants = await myTasks(tx, actor);
      const { zone, now } = await hotel(tx, p);
      const startsAt = localShiftTime(b.startsAt, zone),
        endsAt = localShiftTime(b.endsAt, zone);
      const t = b.target;
      const old =
        t.mode === 'backdate'
          ? await boardShift(tx, p, actor, t.id, t.updatedAt, false)
          : undefined;
      if (old && !old.canBackdate) throw new ForbiddenException();
      const choice =
        t.mode === 'missing'
          ? (await candidates(tx, p, actor)).find(
              (c) => c.assignment === t.assignment && c.outlet === t.outlet,
            )
          : undefined;
      const who = old ?? (choice && { ...choice, siteIds: [choice.outlet] });
      if (!who) throw new ForbiddenException('Staff or outlet is unavailable.');
      if (startsAt > now) throw new BadRequestException('Select a start in the past.');
      if (old && startsAt >= old.startsAt && endsAt >= old.endsAt)
        throw new BadRequestException('Move the start or end earlier. Use Extend to add time.');
      if (old && endsAt > old.endsAt)
        throw new BadRequestException('Use Extend to move the end later.');
      if (+endsAt - +startsAt > 72 * 3600000)
        throw new BadRequestException('Maximum shift duration is 72 hours.');
      await checkOverlap(tx, who.userId, startsAt, endsAt, old?.id);
      const next = { startsAt, endsAt };
      const preview = await previewChange(tx, p, actor, b, who, old, next);
      if (!b.confirm) return { preview };
      if (b.confirm.review !== preview.review)
        throw new ConflictException('The impact changed. Preview again.');
      const shift = old
        ? await tx.staffShift.update({ where: { id: old.id, propertyId: p }, data: next })
        : await tx.staffShift.create({
            data: {
              ...next,
              propertyId: p,
              userId: who.userId,
              outletId: choice!.outlet,
              role: who.role,
              createdBy: a.id,
              origin: 'correction',
            },
          });
      if (old)
        await tx.staffShiftExtension.updateMany({
          where: { propertyId: p, shiftId: old.id, status: 'pending' },
          data: { status: 'superseded', decidedAt: now, decidedBy: a.id, decisionReason: b.reason },
        });
      const { changed, before, ...impact } = preview;
      await audit(
        tx,
        a,
        p,
        shift.id,
        old ? 'backdated' : 'missing_created',
        old ? { ...snapshot(old), totals: before } : undefined,
        {
          ...snapshot(shift),
          userId: who.userId,
          outletId: shift.outletId,
          role: shift.role,
          stockRowsChanged: changed.length,
          ...impact,
        },
        b.reason,
      );
      return { saved: true, id: shift.id, recipient: shift.userId };
    });
    if (result.recipient) await this.notify(p, result.recipient);
    return result;
  }
  @Get('staff/oversight/:propertyId/staff-shifts')
  @AllowTask(
    'shifts.review',
    'shifts.manage',
    'shifts.end',
    'shifts.backdate',
    'shifts.create_missing',
  )
  @Header('Cache-Control', 'private, no-store')
  board(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query(new ZodValidationPipe(boardQuery)) q: z.infer<typeof boardQuery>,
  ) {
    allow(a, p);
    return shiftBoard(this.db, p, a, q);
  }

  @Get('staff/oversight/:propertyId/staff-shifts/:shiftId')
  @AllowTask(
    'shifts.review',
    'shifts.manage',
    'shifts.end',
    'shifts.backdate',
    'shifts.create_missing',
  )
  @Header('Cache-Control', 'private, no-store')
  shiftSummary(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('shiftId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Query(new ZodValidationPipe(outputQuery)) q: z.infer<typeof outputQuery>,
  ) {
    allow(a, p);
    return shiftOutput(this.db, p, a, id, q);
  }

  @Post([
    'staff/oversight/:propertyId/staff-shifts/:shiftId/end',
    'admin/properties/:propertyId/shift-duty/:shiftId/end',
  ])
  @AllowTask('shifts.end')
  async endNow(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('shiftId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(endInput)) input: z.infer<typeof endInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    allow(a, p);
    if (input.confirm && !this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the shift change.' },
      });
    const result = await transaction(this.db, async (tx) => {
      const actor = await reloadActor(tx, a.id);
      actor.grants = await myTasks(tx, actor);
      if (input.confirm)
        await tx.$queryRaw`select id from staff_shifts where id=${id} and "propertyId"=${p} for update`;
      const row = await boardShift(tx, p, actor, id, input.updatedAt, false);
      if (!row.canEnd)
        throw new ForbiddenException('End Shift Now permission is required for this staff member.');
      const s = await tx.staffShift.findUniqueOrThrow({ where: { id } });
      const now = new Date();
      if (s.status !== 'scheduled' || s.startsAt >= now || s.endsAt <= now)
        throw new ConflictException('Only an active shift can be ended.');
      const report = await closingSnapshot(tx, s, now);
      const { bills, receipts, totals, currency } = report;
      const review = createHash('sha256')
        .update(JSON.stringify([id, s.updatedAt, bills, receipts, totals, row.extension]))
        .digest('hex');
      const unpaid = bills
        .filter((b) => b.due > 0)
        .map((b) => ({ number: b.dailyNumber ?? b.number, due: b.due }));
      const details = {
        review,
        unpaid,
        orders: totals.orders,
        payments: receipts.length,
        outstanding: totals.outstanding,
        net: totals.net,
        currency,
      };
      if (!input.confirm) return { ...details, ended: false };
      if (input.confirm.review !== review)
        throw new ConflictException(
          'Shift activity changed. Close this review and check the totals again.',
        );
      await tx.staffShift.update({ where: { id }, data: { endsAt: now } });
      await tx.staffShiftExtension.updateMany({
        where: { propertyId: p, shiftId: id, status: 'pending' },
        data: {
          status: 'superseded',
          decidedAt: now,
          decidedBy: a.id,
          decisionReason: input.confirm.reason,
        },
      });
      await tx.$executeRaw`insert into shift_report(property_id,shift_id,staff_id,starts,ends,scope,detail) values(${p},${id},${s.userId},${s.startsAt},${now},${s.outletId ?? '*'},${JSON.stringify(report)}::jsonb)`;
      await audit(
        tx,
        a,
        p,
        id,
        'ended_now',
        { ...snapshot(s), pending: row.extension?.id ?? null },
        { ...snapshot({ ...s, endsAt: now }), staffId: s.userId, ...details },
        input.confirm.reason,
      );
      return { ...details, ended: true, recipient: s.userId };
    });
    if ('recipient' in result && result.recipient) await this.notify(p, result.recipient);
    return result;
  }

  @Post('staff/oversight/:propertyId/staff-shifts/:shiftId')
  @AllowTask('shifts.manage')
  async extend(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('shiftId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(extendInput)) input: z.infer<typeof extendInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    allow(a, p);
    const recipient = await transaction(this.db, async (tx) => {
      const s = await boardShift(tx, p, a, id, input.updatedAt, true);
      if (!this.auth.verifyStepUp(token, a.id))
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Verify the shift change.' },
        });
      const { zone, now } = await hotel(tx, p);
      const pending = s.extension?.status === 'pending' ? s.extension : null;
      if (
        (input.decision === 'extend' && pending) ||
        (input.decision !== 'extend' &&
          (pending?.id !== input.requestId || +pending.baseEnd !== +s.endsAt))
      )
        throw new ConflictException('The extension request changed. Refresh and review it.');
      let endsAt = s.endsAt;
      if (input.decision !== 'declined') {
        endsAt = localShiftTime(input.endsAt, zone);
        if (endsAt <= s.endsAt) throw new BadRequestException('Choose a later shift end.');
        await checkOverlap(tx, s.userId, s.startsAt, endsAt, id);
        await tx.staffShift.update({ where: { id, propertyId: p }, data: { endsAt } });
      }
      const decision = { decidedBy: a.id, decidedAt: now, decisionReason: input.reason };
      const request =
        input.decision === 'extend'
          ? await tx.staffShiftExtension.create({
              data: {
                ...decision,
                propertyId: p,
                shiftId: id,
                requestedBy: a.id,
                baseEnd: s.endsAt,
                requestedEnd: endsAt,
                status: 'approved',
                reason: input.reason,
              },
            })
          : await tx.staffShiftExtension.update({
              where: { id: input.requestId, propertyId: p },
              data: { ...decision, status: input.decision },
            });
      await audit(
        tx,
        a,
        p,
        id,
        input.decision === 'extend' ? 'extended' : 'extension_' + input.decision,
        snapshot(s),
        {
          requestId: request.id,
          requestedEnd: request.requestedEnd.toISOString(),
          endsAt: endsAt.toISOString(),
        },
        input.reason,
      );
      return s.userId;
    });
    await this.notify(p, recipient);
    return { saved: true };
  }

  @Get('staff/oversight/:propertyId/shift-reports')
  @Header('Cache-Control', 'private, no-store')
  history(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query() q: unknown,
  ) {
    allow(a, p);
    return shiftHistory(this.db, p, a.id, q);
  }
  @Get('staff/oversight/:propertyId/shift-reports/:shift')
  @Header('Cache-Control', 'private, no-store')
  async report(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('live') live: string | undefined,
    @Param('shift', ParseUUIDPipe) id: string,
  ) {
    allow(a, p);
    const data = await detail(this.db, p, a.id, id, false, live === '1');
    const shift = await this.db.staffShift.findFirstOrThrow({
      where: {
        id,
        propertyId: p,
        status: { not: 'cancelled' },
        startsAt: data.starts,
        endsAt: data.ends,
      },
    });
    const site = await this.db.outlet.findFirst({
      where: { propertyId: p, ...(shift.outletId ? { id: shift.outletId } : {}), status: 'active' },
      orderBy: { id: 'asc' },
      select: { id: true, nameI18n: true, property: { select: { receiptPrintPaper: true } } },
    });
    const ended = +data.ends <= Date.now();
    const canVerify =
      ended &&
      shift.userId !== a.id &&
      a.roles.some(
        (r) =>
          r.propertyId === p &&
          (!r.outletId || r.outletId === shift.outletId) &&
          ['accountant', 'manager', 'hotel_manager', 'property_admin', 'group_admin'].includes(
            r.role,
          ),
      );
    const version = createHash('sha256')
      .update(
        JSON.stringify(
          [
            shift.userId,
            shift.updatedAt,
            data.starts,
            data.ends,
            data.totals,
            data.bills,
            data.receipts,
            data.items,
            data.losses,
          ],
          (_, value: unknown) =>
            value && typeof value === 'object' && !Array.isArray(value)
              ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
              : value,
        ),
      )
      .digest('hex');
    const checked = ended
      ? await this.db.auditLog.findFirst({
          where: {
            propertyId: p,
            targetType: 'staff_shift',
            targetId: id,
            action: 'staff_shift.report_verified',
            after: { path: ['version'], equals: version },
          },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, actorId: true },
        })
      : null;
    const reviewer = checked?.actorId
      ? await this.db.user.findUnique({ where: { id: checked.actorId }, select: { name: true } })
      : null;
    return {
      ...data,
      ended,
      canPrint:
        shift.userId === a.id ||
        !a.roles.some((r) => r.propertyId === p && r.role === 'supervisor') ||
        a.roles.some(
          (r) =>
            r.propertyId === p &&
            (!r.outletId || r.outletId === shift.outletId) &&
            ['accountant', 'hotel_manager', 'group_admin', 'property_admin'].includes(r.role),
        ) ||
        (await myTasks(this.db, a)).some(
          (g) =>
            g.propertyId === p &&
            (!g.outletId || g.outletId === shift.outletId) &&
            g.tasks.includes('shifts.print'),
        ),
      canVerify,
      version,
      verified: checked ? { at: checked.createdAt, name: reviewer?.name || 'Reviewer' } : null,
      outletId: site?.id,
      outlet: shift.outletId
        ? (site?.nameI18n as { en?: string } | null)?.en || 'Assigned outlet'
        : 'All outlets',
      paper: site?.property.receiptPrintPaper,
    };
  }
  @Post('staff/oversight/:propertyId/shift-reports/:shift/verify')
  async verifyReport(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Param('shift', ParseUUIDPipe) id: string,
    @Body(
      new ZodValidationPipe(
        z.strictObject({ version: z.string().regex(/^[a-f0-9]{64}$/), confirmed: z.literal(true) }),
      ),
    )
    b: { version: string; confirmed: true },
  ) {
    const report = await this.report(p, a, '1', id);
    if (!report.canVerify)
      throw new ForbiddenException('An independent reviewer is required after shift end.');
    if (report.version !== b.version)
      throw new ConflictException('Shift figures changed. Review again before verifying.');
    if (!report.verified)
      await audit(this.db, a, p, id, 'report_verified', undefined, {
        version: b.version,
        starts: report.starts.toISOString(),
        ends: report.ends.toISOString(),
        outstanding: report.totals.outstanding,
      });
    return { saved: true };
  }
  @Put('staff/oversight/:propertyId/shift-reports')
  mailSettings(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Headers('x-step-up-token') token: string | undefined,
    @Body(new ZodValidationPipe(preferences)) b: z.infer<typeof preferences>,
  ) {
    this.admin(a, p, token, true);
    return configure(this.db, p, a.id, b);
  }

  @Get('staff/properties/:propertyId/shift-duty')
  @Header('Cache-Control', 'private, no-store')
  async status(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: Actor) {
    allow(a, p);
    const info = await hotel(this.db, p);
    const [shift, outlets] = await Promise.all([
      latestDuty(this.db, p, a.id, info.now),
      sites(this.db, p, a),
    ]);
    const extension =
      shift &&
      (await this.db.staffShiftExtension.findFirst({
        where: { shiftId: shift.id, propertyId: p, requestedBy: a.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { status: true, requestedEnd: true, decisionReason: true },
      }));
    return {
      ...info,
      outlets,
      shift,
      extension,
      state: !shift
        ? 'unstarted'
        : shift.endsAt <= info.now || shift.status !== 'scheduled'
          ? 'ended'
          : cashierProperties(a).includes(p) && !(await checkedIn(this.db, p, a.id, shift))
            ? 'unstarted'
            : 'active',
    };
  }

  @Post('staff/properties/:propertyId/shift-duty/preview')
  async preview(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(selection)) input: z.infer<typeof selection>,
  ) {
    allow(a, p);
    const shift = await plannedDuty(this.db, p, a, input, new Date());
    return { ...snapshot(shift), zone: shift.zone, name: shift.name };
  }

  @Post('staff/properties/:propertyId/shift-duty/start')
  async start(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(startInput)) input: z.infer<typeof startInput>,
  ) {
    allow(a, p);
    await transaction(this.db, async (tx) => {
      const now = new Date();
      const latest = await latestDuty(tx, p, a.id, now);
      if (latest && latest.endsAt > now) {
        if (
          +latest.startsAt === Date.parse(input.startsAt) &&
          +latest.endsAt === Date.parse(input.endsAt)
        ) {
          if (latest.status !== 'scheduled') throw new ConflictException('This shift is closed.');
          if (!(await checkedIn(tx, p, a.id, latest))) {
            await plannedDuty(tx, p, a, input, now);
            await audit(tx, a, p, latest.id, 'checked_in', undefined, {
              ...snapshot(latest),
              serviceDate: input.day,
              ruleOutletId: input.outletId,
            });
          }
          return;
        }
        throw new ConflictException('You already have an active shift.');
      }
      const planned = await plannedDuty(tx, p, a, input, now);
      await checkOverlap(tx, a.id, planned.startsAt, planned.endsAt);
      if (
        +planned.startsAt !== Date.parse(input.startsAt) ||
        +planned.endsAt !== Date.parse(input.endsAt)
      )
        throw new ConflictException('The shift rule changed. Preview its hours again.');
      const shift = await tx.staffShift.create({
        data: {
          propertyId: p,
          userId: a.id,
          createdBy: a.id,
          role: planned.role,
          origin: 'staff_login',
          startsAt: planned.startsAt,
          endsAt: planned.endsAt,
        },
      });
      await audit(tx, a, p, shift.id, 'checked_in', undefined, {
        ...snapshot(shift),
        serviceDate: input.day,
        ruleOutletId: input.outletId,
      });
    });
    return this.status(p, a);
  }

  @Post('staff/properties/:propertyId/shift-duty/:shiftId/extensions')
  async request(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('shiftId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(requestInput)) input: z.infer<typeof requestInput>,
  ) {
    allow(a, p);
    await transaction(this.db, async (tx) => {
      const { now, zone } = await hotel(tx, p);
      const shift = await latestDuty(tx, p, a.id, now);
      if (!shift || shift.id !== id) throw new NotFoundException('This is not your latest shift.');
      if (
        shift.status !== 'scheduled' ||
        (cashierProperties(a).includes(p) && !(await checkedIn(tx, p, a.id, shift)))
      )
        throw new ConflictException('Only a checked-in shift can be extended.');
      if (shift.endsAt > now) throw new ConflictException('Your current shift is still active.');
      const requestedEnd = localShiftTime(input.requestedEnd, zone);
      if (requestedEnd <= now)
        throw new BadRequestException('Choose an end time after the current time.');
      const existing = await tx.staffShiftExtension.findFirst({
        where: { propertyId: p, shiftId: id, status: 'pending' },
      });
      if (existing) {
        if (+existing.requestedEnd === +requestedEnd && existing.reason === input.reason) return;
        throw new ConflictException('An extension is already waiting for a decision.');
      }
      await checkOverlap(tx, a.id, shift.startsAt, requestedEnd, id);
      const extension = await tx.staffShiftExtension.create({
        data: {
          propertyId: p,
          shiftId: id,
          requestedBy: a.id,
          baseEnd: shift.endsAt,
          requestedEnd,
          reason: input.reason,
        },
      });
      await audit(
        tx,
        a,
        p,
        id,
        'extension_requested',
        snapshot(shift),
        {
          requestId: extension.id,
          requestedEnd: requestedEnd.toISOString(),
        },
        input.reason,
      );
    });
    await this.notify(p, a.id);
    return this.status(p, a);
  }

  @Get('admin/properties/:propertyId/shift-duty')
  @Header('Cache-Control', 'private, no-store')
  async queue(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query(new ZodValidationPipe(queueQuery)) query: z.infer<typeof queueQuery>,
  ) {
    this.admin(a, p);
    const { today, zone, now } = await hotel(this.db, p);
    const day = query.day ?? today;
    const range = dateWindow(day, day, zone);
    const rows = await this.db.staffShift.findMany({
      where: {
        propertyId: p,
        status: { not: 'cancelled' },
        ...(query.staff && { user: { name: { contains: query.staff, mode: 'insensitive' } } }),
        OR: [
          {
            startsAt: { lt: range.end },
            endsAt: { gt: range.start },
          },
          { extensions: { some: { propertyId: p, status: 'pending' } } },
        ],
      },
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      select: {
        ...dutySelect,
        user: { select: { name: true } },
        outlet: { select: { nameI18n: true } },
        extensions: {
          where: { propertyId: p },
          take: 5,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            baseEnd: true,
            requestedEnd: true,
            status: true,
            reason: true,
            decisionReason: true,
          },
        },
      },
    });
    return {
      today,
      zone,
      now,
      policy: await policy(this.db, p),
      rows: rows.map(({ user, userId: _userId, outlet, extensions, ...shift }) => ({
        ...shift,
        startsLocal: localEntry(shift.startsAt, zone),
        endsLocal: localEntry(shift.endsAt, zone),
        staff: user.name,
        outlet: (outlet?.nameI18n as { en?: string } | undefined)?.en ?? 'Assigned outlets',
        extensions: extensions.map((item) => ({
          ...item,
          endLocal: localEntry(item.requestedEnd, zone),
        })),
      })),
    };
  }

  @Put('admin/properties/:propertyId/shift-duty/:shiftId')
  async adjust(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('shiftId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(adjustInput)) input: z.infer<typeof adjustInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    this.admin(a, p, token, true);
    const recipient = await transaction(this.db, async (tx) => {
      const { zone, now } = await hotel(tx, p);
      const shift = await tx.staffShift.findFirst({
        where: { id, propertyId: p, status: { not: 'cancelled' } },
        select: dutySelect,
      });
      if (!shift) throw new NotFoundException('Shift unavailable.');
      if (+shift.updatedAt !== Date.parse(input.updatedAt))
        throw new ConflictException('The shift changed. Reload its hours before saving.');
      const startsAt = localShiftTime(input.startsAt, zone),
        endsAt = localShiftTime(input.endsAt, zone);
      if (+startsAt === +shift.startsAt && +endsAt === +shift.endsAt) return;
      await checkOverlap(tx, shift.userId, startsAt, endsAt, id);
      await tx.staffShift.update({ where: { id, propertyId: p }, data: { startsAt, endsAt } });
      await tx.staffShiftExtension.updateMany({
        where: { propertyId: p, shiftId: id, status: 'pending' },
        data: {
          status: 'superseded',
          decidedAt: now,
          decidedBy: a.id,
          decisionReason: input.reason,
        },
      });
      await audit(
        tx,
        a,
        p,
        id,
        'hours_adjusted',
        snapshot(shift),
        snapshot({ startsAt, endsAt }),
        input.reason,
      );
      return shift.userId;
    });
    if (recipient) await this.notify(p, recipient);
    return { saved: true };
  }

  @Post('admin/properties/:propertyId/shift-duty/extensions/:requestId')
  async decide(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('requestId', ParseUUIDPipe) id: string,
    @CurrentUser() a: Actor,
    @Body(new ZodValidationPipe(decideInput)) input: z.infer<typeof decideInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    this.admin(a, p, token, true);
    const recipient = await transaction(this.db, async (tx) => {
      const { zone, now } = await hotel(tx, p);
      const request = await tx.staffShiftExtension.findFirst({
        where: { propertyId: p, id, shift: { propertyId: p, status: { not: 'cancelled' } } },
        include: { shift: { select: dutySelect } },
      });
      if (!request) throw new NotFoundException('Extension request unavailable.');
      if (request.status !== 'pending')
        throw new ConflictException('This request has already been decided.');
      const shift = request.shift;
      let endsAt = shift.endsAt;
      if (input.decision === 'approved') {
        if (+request.baseEnd !== +shift.endsAt)
          throw new ConflictException(
            'The shift end changed. Adjust the shift directly if it still needs more time.',
          );
        endsAt = localShiftTime(input.endsAt, zone);
        if (endsAt <= shift.endsAt)
          throw new BadRequestException('Choose an end time after the current shift end.');
        await checkOverlap(tx, shift.userId, shift.startsAt, endsAt, shift.id);
        await tx.staffShift.update({ where: { id: shift.id, propertyId: p }, data: { endsAt } });
      }
      await tx.staffShiftExtension.update({
        where: { id, propertyId: p },
        data: {
          status: input.decision,
          decidedBy: a.id,
          decidedAt: now,
          decisionReason: input.reason,
        },
      });
      await audit(
        tx,
        a,
        p,
        shift.id,
        'extension_' + input.decision,
        snapshot(shift),
        {
          requestId: id,
          requestedEnd: request.requestedEnd.toISOString(),
          endsAt: endsAt.toISOString(),
        },
        input.reason,
      );
      return shift.userId;
    });
    await this.notify(p, recipient);
    return { saved: true };
  }
}
