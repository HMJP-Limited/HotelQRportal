import { summaryBranding } from '../printer/profiles.js';
import { AllowTask } from '../staff/tasks.js';
import { nextOrderNumber } from './order-number.js';
import { z } from 'zod';
import { firstOperator, transferable } from './order-attribution.js';
import { breakfastAccess, breakfastLead } from './breakfast-access.js';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';

import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { PricingService } from '../cart/pricing.service.js';
import { billPayments, billPaymentState, dueOnBill } from '../finance/bill-balance.js';
import { localToday, dateWindow } from '../reports/report-calendar.js';
import {
  breakfastInput,
  pastRoomsInput,
  type PastRooms,
  changeBreakfast,
  deliveryMinor,
  entries,
  type Change,
  type Entry,
} from './breakfast.js';

type Tx = Prisma.TransactionClient;
type Row = {
  roomId: string;
  revision: number;
  entries: unknown;
  updatedAt: Date;
  updatedBy: string;
};
function breakfastTask(
  actor: StaffUserData,
  p: string,
  task: 'breakfast.record' | 'breakfast.supervise',
) {
  return !!actor.grants?.some((g) => g.propertyId === p && !g.outletId && g.tasks.includes(task));
}
async function access(db: Tx, p: string, actor: StaffUserData, date?: string) {
  if (actor.lockedStation) throw new ForbiddenException();
  const { rights, roomOutlet, settings, approveLimit, policyRevision, managesBreakfast } =
    await breakfastAccess(db, p, actor.id, actor.roles);
  const delegated = breakfastTask(actor, p, 'breakfast.record');
  const lead = breakfastLead(
    managesBreakfast,
    rights,
    breakfastTask(actor, p, 'breakfast.supervise'),
  );
  const dated = lead || delegated;
  if (dated) rights.view = true;
  if (managesBreakfast || breakfastTask(actor, p, 'breakfast.supervise')) {
    Object.assign(rights, { reports: true, audit: true, financial: true });
  }
  if (!rights.view) throw new ForbiddenException('Breakfast access required.');
  const property = await db.property.findFirstOrThrow({
    where: { id: p },
    select: {
      timeZone: true,
      name: true,
      receiptPrintPaper: true,
      receiptPrintDesign: true,
      baseCurrency: true,
      taxConfig: true,
      serviceChargePolicy: true,
      checkoutMethods: true,
      posCollection: true,
      transferAccount: true,
    },
  });
  const today = localToday(property.timeZone);
  // Dated register management does not confer cashier or till access.
  if (lead && date && date !== today) {
    Object.assign(rights, {
      occupancy: true,
      guests: true,
      approve: true,
      requests: true,
      correct: true,
      identity: true,
      reports: true,
      delivery: true,
    });
    settings.corrections = 'allowed';
    settings.delivery = true;
    settings.extras = 'automatic';
    settings.freeExtras = 11;
  }
  const outlet =
    roomOutlet && ((roomOutlet.isAcceptingOrders && (rights.delivery || rights.payment)) || dated)
      ? roomOutlet.id
      : null;
  const methods =
    outlet && property.baseCurrency === 'NGN'
      ? property.checkoutMethods.filter((m) => m === 'manual_pos' || m === 'manual_transfer')
      : [];
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: property.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
  return {
    settings,
    approveLimit: lead && date && date !== today ? 11 : approveLimit,
    policyRevision,
    inHours: clock >= settings.start && clock <= settings.end,
    outlet,
    property,
    reportOutlet: rights.reports ? roomOutlet?.id : undefined,
    paymentOutlet: rights.payment ? roomOutlet?.id : undefined,
    dated,
    lead,
    today,
    methods,
    rights: {
      ...rights,
      supervisor: rights.approve && rights.correct,
      reception: rights.occupancy && rights.guests,
      service: rights.requests,
      kitchen: rights.prepare,
    },
  };
}

const historyActions = new Set<Change['action']>([
  'register',
  'vacant',
  'add',
  'approve',
  'reject',
  'reset',
  'confirmReset',
  'denyReset',
  'decline',
  'missed',
  'recordPastService',
  'amendGuest',
]);
const closeInput = z.strictObject({
  day: z.iso.date(),
  closed: z.boolean(),
  reason: z.string().trim().min(3).max(160),
});
async function lock(tx: Tx, p: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'breakfast:' + p}))`;
}
async function closure(tx: Tx, p: string, day: string) {
  const [row] = await tx.$queryRaw<
    { closedAt: Date }[]
  >`SELECT "closedAt" FROM breakfast_close WHERE "propertyId"=${p} AND "serviceDate"=${day}::date`;
  return row?.closedAt ?? null;
}
@Controller('api/v1/staff/breakfast/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BreakfastController {
  constructor(
    private db: PrismaClient,
    private pricing: PricingService,
  ) {}
  @AllowTask('breakfast.record', 'breakfast.supervise')
  @Get('access')
  @Header('Cache-Control', 'no-store')
  async available(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    if (actor.lockedStation || !actor.roles.some((r) => r.propertyId === p)) return { view: false };
    const { rights, managesBreakfast } = await breakfastAccess(this.db, p, actor.id, actor.roles);
    return {
      view:
        rights.view ||
        managesBreakfast ||
        breakfastTask(actor, p, 'breakfast.record') ||
        breakfastTask(actor, p, 'breakfast.supervise'),
      receipts:
        managesBreakfast ||
        breakfastTask(actor, p, 'breakfast.supervise') ||
        (rights.view && (rights.financial || rights.payment)),
    };
  }
  @Post('close')
  async closeService(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(closeInput)) body: z.infer<typeof closeInput>,
  ) {
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const { today, rights } = await access(tx, p, actor);
      if (!rights.close) throw new ForbiddenException();
      if (body.day !== today || !!(await closure(tx, p, today)) === body.closed)
        throw new ConflictException('Refresh the service day.');
      const records = await tx.$queryRaw<
        Row[]
      >`SELECT * FROM breakfast_register WHERE "propertyId"=${p} AND "serviceDate"=${today}::date`;
      const snapshot = records.map((r) => ({
        roomId: r.roomId,
        revision: r.revision,
        entries: entries.parse(r.entries).map((e) => ({
          status: e.status,
          decision: e.decision,
          mode: e.mode,
          orderId: e.orderId,
        })),
      }));
      if (body.closed) {
        if (
          records.some((r) =>
            entries
              .parse(r.entries)
              .some((e) => e.correction || ['requested', 'ready', 'pending'].includes(e.status)),
          )
        )
          throw new ConflictException(
            'Finish open meals, approvals and corrections before closing.',
          );
        await tx.$executeRaw`INSERT INTO breakfast_close ("propertyId","serviceDate","closedBy",snapshot) VALUES (${p},${today}::date,${actor.id},${JSON.stringify(snapshot)}::jsonb)`;
      } else
        await tx.$executeRaw`DELETE FROM breakfast_close WHERE "propertyId"=${p} AND "serviceDate"=${today}::date`;
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'staff',
          actorId: actor.id,
          targetId: p,
          targetType: 'property',
          action: body.closed ? 'breakfast.close' : 'breakfast.reopen',
          reason: body.reason,
          after: { day: today, snapshot },
        },
      });
      return { closed: body.closed };
    });
  }
  @AllowTask('breakfast.supervise')
  @Get('exceptions')
  @Header('Cache-Control', 'no-store')
  async exceptions(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('from') from: string,
    @Query('through') through: string,
  ) {
    const { today, rights, property, reportOutlet } = await access(this.db, p, actor);
    if (!rights.audit || !rights.reports) throw new ForbiddenException();
    if (
      !from ||
      !through ||
      through > today ||
      ![from, through].every((v) => z.iso.date().safeParse(v).success)
    )
      throw new BadRequestException('Choose valid dates through today.');
    dateWindow(from, through, property.timeZone);
    const events = await this.db.auditLog.findMany({
      where: {
        propertyId: p,
        action: {
          in: [
            'add',
            'approve',
            'reject',
            'reset',
            'confirmReset',
            'denyReset',
            'fail',
            'close',
            'reopen',
            'register',
            'vacant',
            'recordPastService',
          ].map((x) => 'breakfast.' + x),
        },
        AND: [{ after: { path: ['day'], gte: from } }, { after: { path: ['day'], lte: through } }],
      },
      orderBy: { createdAt: 'asc' },
      select: {
        actorId: true,
        targetId: true,
        createdAt: true,
        action: true,
        reason: true,
        after: true,
        before: true,
      },
    });
    const rooms = await this.db.room.findMany({
      where: { propertyId: p },
      select: { id: true, number: true },
    });
    const staff = await this.db.user.findMany({
      where: { id: { in: [...new Set(events.flatMap((e) => (e.actorId ? [e.actorId] : [])))] } },
      select: { name: true, id: true },
    });
    return {
      from,
      through,
      propertyName: property.name,
      zone: property.timeZone,
      paper: property.receiptPrintPaper,
      reportOutlet,
      events: events.flatMap((e) => {
        const a = e.after as {
          day: string;
          slots?: number[];
          states?: { status: string; decision?: string }[];
          revision?: number;
          historicalCorrection?: boolean;
        };
        if (
          !a.historicalCorrection &&
          a.revision === 1 &&
          ['breakfast.register', 'breakfast.vacant'].includes(e.action)
        )
          return [];
        const before = (e.before as { states?: { status: string }[] } | null)?.states;
        const describe = (arr?: { status: string; decision?: string }[]) =>
          arr
            ?.filter((_, i) => !a.slots || a.slots.includes(i))
            .map((s) => s.decision ?? s.status)
            .join(', ');
        return [
          {
            day: a.day,
            room: rooms.find((r) => r.id === e.targetId)?.number,
            by: staff.find((u) => u.id === e.actorId)?.name ?? 'Former employee',
            at: e.createdAt,
            action: e.action.slice(10),
            reason: e.reason,
            previous: describe(before),
            next: describe(a.states),
            positions: a.slots?.map((i) => i + 1),
          },
        ];
      }),
    };
  }
  @AllowTask('breakfast.supervise')
  @Get('report')
  @Header('Cache-Control', 'no-store')
  async report(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('from') from: string,
    @Query('through') through: string,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const { property, today, rights, reportOutlet } = await access(tx, p, actor);
        if (!rights.reports) throw new ForbiddenException('Breakfast reports access required.');
        const iso = (v: string) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
        if (!iso(from) || !iso(through) || through > today)
          throw new BadRequestException('Choose valid dates through today.');
        dateWindow(from, through, property.timeZone);
        const rows = await tx.$queryRaw<{ day: string; entries: unknown }[]>`
        SELECT to_char("serviceDate",'YYYY-MM-DD') as day, entries
        FROM breakfast_register WHERE "propertyId"=${p}
        AND "serviceDate" BETWEEN ${from}::date AND ${through}::date ORDER BY "serviceDate"`;
        const blank = () => ({
          automatic: 0,
          approved: 0,
          rejected: 0,
          occupied: 0,
          vacant: 0,
          guests: 0,
          waiting: 0,
          pending: 0,
          requested: 0,
          ready: 0,
          served: 0,
          declined: 0,
          missed: 0,
          dineIn: 0,
          delivered: 0,
          deliveries: 0,
          units: 0,
          billed: 0,
          due: 0,
        });
        const totals = blank(),
          days = new Map<string, ReturnType<typeof blank>>();
        const meals = new Map<string, number>(),
          orderDay = new Map<string, string>();
        for (const row of rows) {
          const people = entries.parse(row.entries);
          const d = days.get(row.day) ?? blank();
          days.set(row.day, d);
          if (people.length) d.occupied++;
          else d.vacant++;
          d.guests += people.length;
          for (const person of people) {
            if (person.decision) d[person.decision]++;
            if (person.decision === 'rejected') continue;
            d[person.status]++;
            if (person.status === 'served') {
              if (person.mode === 'restaurant') d.dineIn++;
              if (person.mode === 'delivery') d.delivered++;
              const name = person.meal || 'Unspecified';
              meals.set(name, (meals.get(name) ?? 0) + 1);
            }
            // Several guests can share one delivery bill.
            if (person.orderId) orderDay.set(person.orderId, row.day);
          }
        }
        const methods = new Map<string, { billed: number; due: number }>();
        const ids = rights.financial ? [...orderDay.keys()] : [];
        for (let n = 0; n < ids.length; n += 500) {
          const bills = await tx.order.findMany({
            where: { propertyId: p, id: { in: ids.slice(n, n + 500) } },
            select: {
              id: true,
              totalMinor: true,
              status: true,
              paymentMethod: true,
              ...billPayments,
            },
          });
          for (const bill of bills) {
            if (['voided', 'expired', 'cancelled'].includes(bill.status)) continue;
            const d = days.get(orderDay.get(bill.id)!)!,
              due = dueOnBill(bill);
            d.deliveries++;
            d.units += bill.totalMinor / deliveryMinor;
            d.billed += bill.totalMinor;
            d.due += due;
            const method = methods.get(bill.paymentMethod) ?? { billed: 0, due: 0 };
            method.billed += bill.totalMinor;
            method.due += due;
            methods.set(bill.paymentMethod, method);
          }
        }
        for (const day of days.values())
          for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += day[k];
        return {
          from,
          through,
          propertyName: property.name,
          zone: property.timeZone,
          paper: property.receiptPrintPaper,
          reportOutlet,
          financial: rights.financial,
          calendarDays: 1 + (Date.parse(through) - Date.parse(from)) / 86400000,
          totals,
          days: Array.from(days, ([day, counts]) => ({ day, ...counts })),
          meals: Array.from(meals, ([name, count]) => ({ name, count })).sort(
            (a, b) => b.count - a.count || a.name.localeCompare(b.name),
          ),
          methods: Array.from(methods, ([method, amounts]) => ({ method, ...amounts })),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 20000 },
    );
  }
  @AllowTask('breakfast.record', 'breakfast.supervise')
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('day') date?: string,
    @Query('summary') summary?: string,
  ) {
    const {
      property,
      today,
      methods,
      rights,
      outlet,
      reportOutlet,
      paymentOutlet,
      dated,
      lead,
      settings,
      policyRevision,
      approveLimit,
      inHours,
    } = await access(this.db, p, actor, date);
    const day = date || today;
    if (!z.iso.date().safeParse(day).success || (day > today && !dated))
      throw new BadRequestException('Choose today or an earlier day.');
    if (day !== today && !dated && !rights.reports)
      throw new ForbiddenException('Breakfast reports access required.');
    dateWindow(day, day, property.timeZone);
    const rooms = await this.db.room.findMany({
      where: { propertyId: p },
      select: {
        id: true,
        number: true,
        floor: true,
        stays: { where: { checkedOutAt: null }, select: { id: true } },
      },
      orderBy: { number: 'asc' },
    });
    const records = await this.db.$queryRaw<
      Row[]
    >`SELECT * FROM breakfast_register WHERE "propertyId"=${p} AND "serviceDate"=${day}::date`;
    const byRoom = new Map(
      records.map((row) => [row.roomId, { ...row, people: entries.parse(row.entries) }]),
    );
    const ids = Array.from(byRoom.values()).flatMap((r) =>
      r.people.flatMap((person) => (person.orderId ? [person.orderId] : [])),
    );
    const bills = ids.length
      ? await this.db.order.findMany({
          where: { id: { in: ids }, propertyId: p },
          include: {
            ...billPayments,
            payments: {
              ...billPayments.payments,
              select: { ...billPayments.payments.select, method: true },
            },
            attribution: true,
            events: firstOperator,
          },
        })
      : [];
    const staff = await this.db.user.findMany({
      where: {
        id: {
          in: [
            ...new Set([
              ...records.map((r) => r.updatedBy),
              ...bills
                .flatMap((b) => [b.attribution?.staffId, b.events[0]?.actorId])
                .filter((id): id is string => !!id),
            ]),
          ],
        },
      },
      select: { id: true, name: true },
    });
    return {
      policy: {
        extras: settings.extras,
        freeExtras: settings.freeExtras,
        start: settings.start,
        end: settings.end,
        inHours,
        delivery: settings.delivery,
        multiUnit: settings.multiUnit,
        independentPayment: settings.independentPayment,
        corrections: settings.corrections,
        requirePreparation: settings.requirePreparation,
        requireClaim: settings.requireClaim,
        alertMinutes: settings.alertMinutes,
        approveLimit,
        revision: policyRevision,
      },
      reportId: 'BF-' + day.replaceAll('-', '') + '-' + p.slice(0, 8).toUpperCase(),
      closedAt: await closure(this.db, p, day),
      day,
      today,
      zone: property.timeZone,
      reportOutlet,
      paymentOutlet,
      canRecord: dated,
      canAmendHistory: dated && day !== today,
      canCorrect: lead && rights.correct,
      propertyName: property.name,
      paper: property.receiptPrintPaper,
      ...(summary === '1' && rights.reports
        ? { design: property.receiptPrintDesign, ...(await summaryBranding(this.db, p)) }
        : {}),
      methods,
      rights,
      outlet,
      deliveryMinor,
      bills: (rights.financial || rights.payment || rights.delivery ? bills : []).map((b) => ({
        ownDelivery: b.createdByStaff === actor.id || b.attribution?.staffId === actor.id,
        staffName: staff.find((u) => u.id === (b.attribution?.staffId ?? b.events[0]?.actorId))
          ?.name,
        originalName:
          lead && b.attribution
            ? staff.find((u) => u.id === b.events[0]?.actorId)?.name
            : undefined,
        reassigned: !!b.attribution,
        financialRevision: b.financialRevision,
        currency: b.currency,
        assignmentVersion:
          b.events[0]?.actorId && transferable(b.status) ? (b.attribution?.version ?? 0) : null,
        id: b.id,
        number: b.number,
        outletId: b.outletId,
        dailyNumber: b.dailyNumber,
        total: b.totalMinor,
        quantity: b.totalMinor / deliveryMinor,
        due: dueOnBill(b),
        status: b.status,
        method: b.paymentMethod,
        ...(summary === '1' && rights.reports && rights.financial
          ? {
              paymentState: billPaymentState(b),
              // Use actual receipts, including corrected methods and partial refunds.
              collected: b.payments.reduce(
                (totals, payment) => {
                  const key =
                    payment.method === 'manual_pos'
                      ? 'pos'
                      : payment.method === 'manual_transfer'
                        ? 'transfer'
                        : 'online';
                  totals[key] += payment.amountMinor - (payment.refundedAmountMinor ?? 0);
                  return totals;
                },
                {
                  pos: 0,
                  transfer: 0,
                  online: 0,
                  cash:
                    b.cashCollections.reduce((sum, c) => sum + c.amountMinor, 0) -
                    b.cashPayouts.reduce((sum, c) => sum + c.amountMinor, 0),
                  room: b.pmsPostings.reduce((sum, c) => sum + c.amountMinor, 0),
                  credits: b.managerActions.reduce((sum, c) => sum + c.amountMinor, 0),
                },
              ),
            }
          : {}),
      })),
      rooms: rooms.map((r) => {
        const row = byRoom.get(r.id);
        return {
          id: r.id,
          number: r.number,
          floor: r.floor,
          activeStay: day === today && r.stays.length > 0,
          changed: day === today && !!row?.people.some((e) => e.stay !== (r.stays[0]?.id ?? null)),
          revision: row?.revision ?? 0,
          updatedAt: row?.updatedAt,
          staff: staff.find((s) => s.id === row?.updatedBy)?.name,
          people:
            row?.people.map(
              (
                {
                  guest,
                  scheduled,
                  pending,
                  status,
                  mode,
                  meal,
                  orderId,
                  at,
                  decision,
                  stage,
                  runner,
                  instructions,
                  correction,
                  requestedBy,
                  by,
                },
                i,
              ) => ({
                scheduled,
                guest: rights.identity ? guest : 'Guest ' + (i + 1),
                decision,
                stage,
                instructions,
                assigned: runner === actor.id,
                own: (requestedBy ?? by) === actor.id,
                correction: correction
                  ? {
                      own: correction.by === actor.id,
                      reason: rights.correct ? correction.reason : undefined,
                    }
                  : undefined,
                pending,
                status,
                mode,
                meal,
                orderId,
                at,
              }),
            ) ?? null,
        };
      }),
    };
  }
  @AllowTask('breakfast.record', 'breakfast.supervise')
  @Post('past-rooms')
  async recordPastRooms(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(pastRoomsInput)) body: PastRooms,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const context = await access(tx, p, actor, body.day);
        const { rooms, ...common } = body;
        for (const room of rooms) {
          await this.applyChange(
            tx,
            p,
            actor,
            {
              ...common,
              ...room,
              ...(room.mode === 'restaurant' ? { method: undefined, quantity: undefined } : {}),
              action: 'recordPastService',
              amendHistory: true,
            },
            context,
          );
        }
        return { count: rooms.length };
      },
      { timeout: 45000 },
    );
  }
  @AllowTask('breakfast.record', 'breakfast.supervise')
  @Post()
  async change(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(breakfastInput)) body: Change,
  ) {
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      return this.applyChange(tx, p, actor, body, await access(tx, p, actor, body.day));
    });
  }
  private async applyChange(
    tx: Tx,
    p: string,
    actor: StaffUserData,
    body: Change,
    context: Awaited<ReturnType<typeof access>>,
  ) {
    const {
      property,
      today,
      methods,
      rights,
      outlet,
      settings,
      approveLimit,
      inHours,
      policyRevision,
      dated,
      lead,
    } = context;
    if ((body.day !== today || body.action === 'recordPastService') && !body.amendHistory)
      throw new ConflictException('The breakfast date changed. Reload the register.');
    const historical = body.day < today,
      future = body.day > today,
      otherDate = body.day !== today;
    const direct = body.action === 'recordPastService';
    if (body.amendHistory) {
      if (!dated || (!direct && (!lead || !rights.correct)))
        throw new ForbiddenException('A breakfast supervisor is required.');
      if ((!otherDate && !direct) || !historyActions.has(body.action) || !body.reason)
        throw new BadRequestException(
          'Choose a different service date, a correction, and a reason.',
        );
    }
    const day = body.day;
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM rooms WHERE "propertyId"=${p} AND id=${body.roomId} FOR UPDATE`;
    if (!locked.length) throw new ForbiddenException();
    const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const [repeat] = await tx.$queryRaw<
      { fingerprint: string; actorId: string; orderId: string | null }[]
    >`SELECT fingerprint,"actorId","orderId" FROM breakfast_actions WHERE "propertyId"=${p} AND "requestId"=${body.requestId}`;
    if (repeat) {
      if (repeat.actorId !== actor.id || repeat.fingerprint !== fingerprint)
        throw new ConflictException('That request has already been used.');
      return { orderId: repeat.orderId };
    }
    if (body.action === 'amendGuest' && (!otherDate || !lead))
      throw new ForbiddenException('A supervisor must correct past or future records.');
    if (!otherDate && !direct && (await closure(tx, p, day)))
      throw new ConflictException('Breakfast is closed. Ask the lead to reopen it.');
    const outsideHours =
      !otherDate && !inHours && ['add', 'register', 'request'].includes(body.action);
    if (outsideHours && (!rights.afterHours || !body.reason))
      throw new ConflictException(
        'Outside breakfast hours. An authorised override and reason are required.',
      );
    if (body.policyRevision !== undefined && body.policyRevision !== policyRevision)
      throw new ConflictException('Breakfast settings changed. Review and retry.');
    const [row] = await tx.$queryRaw<
      Row[]
    >`SELECT * FROM breakfast_register WHERE "propertyId"=${p} AND "roomId"=${body.roomId} AND "serviceDate"=${day}::date`;
    if ((row?.revision ?? 0) !== body.revision)
      throw new ConflictException(
        'Another employee updated this room. Refresh and check the latest status.',
      );
    const before = row ? entries.parse(row.entries) : undefined;
    // A past correction belongs to the stay recorded in that service day.
    // A guest currently occupying the room is unrelated to that record.
    const stays =
      otherDate || (before?.length && before.every((e) => e.scheduled) && direct)
        ? [...new Set((before ?? []).map((entry) => entry.stay))]
        : (
            await tx.roomStay.findMany({
              where: { roomId: body.roomId, checkedOutAt: null },
              select: { id: true },
            })
          ).map((stay) => stay.id);
    if (stays.length > 1)
      throw new ConflictException('Reconcile conflicting stays before service.');
    const now = new Date();
    const { people, delivery } = changeBreakfast(
      before,
      body,
      direct
        ? { ...rights, requests: true, occupancy: true, correct: true, delivery: settings.delivery }
        : rights,
      actor.id,
      otherDate && body.action === 'vacant' ? null : (stays[0] ?? null),
      now,
      settings,
      approveLimit,
      future,
    );
    let orderId: string | null = null;
    const serviceTime = otherDate
      ? new Date(dateWindow(day, day, property.timeZone).start.getTime() + 8 * 3600000)
      : now;
    const existing = before?.[body.slots?.[0] ?? -1]?.orderId;
    if (!future && existing && (direct || body.action === 'serve')) {
      const bill = await tx.order.findFirst({
        where: {
          id: existing,
          propertyId: p,
          roomId: body.roomId,
          idempotencyKey: { startsWith: 'breakfast:' + p + ':' },
          scheduledFor: { not: null },
        },
      });
      if (!bill || ['cancelled', 'expired', 'voided'].includes(bill.status))
        throw new ConflictException('Review the original breakfast bill.');
      if (bill.status !== 'completed') {
        await tx.order.update({
          where: { id: existing, revision: bill.revision },
          data: {
            status: 'completed',
            deliveredAt: serviceTime,
            revision: { increment: 1 },
            items: { updateMany: { where: {}, data: { status: 'delivered' } } },
            events: {
              create: {
                revision: bill.revision + 1,
                fromStatus: bill.status,
                toStatus: 'completed',
                actorId: actor.id,
                actorType: 'staff',
                note: 'Scheduled breakfast delivered.',
              },
            },
          },
        });
      }
      // The original action owns the unique bill link. Never insert a second charge.
    }
    if (delivery) {
      if (!outlet || !body.method || !methods.includes(body.method))
        throw new ConflictException(
          'Use a cashier with Rooms access and an enabled payment method.',
        );
      orderId = await this.bill(tx, p, outlet, property, actor, body, serviceTime, future);
      for (const index of body.slots ?? [0]) people[index].orderId = orderId;
    }
    const revision = body.revision + 1;
    await tx.$executeRaw`INSERT INTO breakfast_register ("propertyId","roomId","serviceDate",revision,entries,"updatedBy") VALUES (${p},${body.roomId},${day}::date,${revision},${JSON.stringify(people)}::jsonb,${actor.id}) ON CONFLICT ("propertyId","serviceDate","roomId") DO UPDATE SET revision=EXCLUDED.revision,entries=EXCLUDED.entries,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=now()`;
    await tx.$executeRaw`INSERT INTO breakfast_actions ("propertyId","requestId","serviceDate","roomId","actorId",fingerprint,"orderId") VALUES (${p},${body.requestId},${day}::date,${body.roomId},${actor.id},${fingerprint},${orderId})`;
    const states = (rows: Entry[]) =>
      rows.map((e) => ({
        status: e.status,
        mode: e.mode ?? null,
        decision: e.decision ?? null,
        stage: e.stage ?? null,
      }));
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: actor.id,
        actorType: 'staff',
        action:
          'breakfast.' +
          (body.attendance === 'declined' ? 'decline' : (body.attendance ?? body.action)),
        targetType: 'room',
        targetId: body.roomId,
        reason: body.reason,
        before: { revision: body.revision, states: states(before ?? []) },
        after: {
          day,
          ...(historical && { historicalCorrection: true }),
          ...(future && { scheduled: true }),
          revision,
          states: states(people),
          slots: body.slots ?? (body.action === 'add' ? [people.length - 1] : null),
          policyRevision,
          outsideHours,
          ...(delivery
            ? {
                quantity: body.quantity ?? 1,
                unitMinor: deliveryMinor,
                totalMinor: deliveryMinor * (body.quantity ?? 1),
                slots: body.slots ?? [0],
              }
            : {}),
          orderId: orderId ?? existing ?? null,
          requestId: body.requestId,
        },
      },
    });
    return { orderId };
  }
  private async bill(
    tx: Tx,
    p: string,
    outletId: string,
    property: Awaited<ReturnType<typeof access>>['property'],
    actor: StaffUserData,
    body: Change,
    now: Date,
    future: boolean,
  ) {
    const sku = 'HQR-BREAKFAST-DELIVERY';
    const name = 'Complimentary breakfast · room delivery';
    const product = await tx.menuItem.upsert({
      where: { propertyId_sku: { propertyId: p, sku } },
      update: {},
      create: {
        propertyId: p,
        sku,
        isActive: false,
        baseNameI18n: { en: name },
        baseDescI18n: {},
        allergenTags: [],
        dietaryTags: [],
      },
    });
    if (product.isActive || product.stockTracked)
      throw new ConflictException('Breakfast fee item requires configuration.');
    const line = await tx.outletMenuItem.upsert({
      where: { outletId_menuItemId: { outletId, menuItemId: product.id } },
      update: {},
      create: { outletId, menuItemId: product.id, priceMinor: deliveryMinor, isAvailable: false },
    });
    const vatRate = this.pricing.policyFrom(property, outletId).vatRate;
    const quantity = body.quantity ?? 1;
    const total = deliveryMinor * quantity;
    const tax = this.pricing.computeTotals([{ linePriceMinor: total }], {
      vatRate,
      serviceChargeRate: 0,
    });
    const day = body.day;
    const idempotencyKey = 'breakfast:' + p + ':' + body.requestId;
    const orderNumber = await nextOrderNumber(tx, outletId, day, idempotencyKey);

    const order = await tx.order.create({
      data: {
        propertyId: p,
        outletId,
        roomId: body.roomId,
        number: orderNumber,
        status: future ? 'placed' : 'completed',
        placedAt: now,
        scheduledFor: future ? now : null,
        releaseAt: future ? now : null,
        deliveredAt: future ? null : now,
        createdByStaff: actor.id,
        trackCashCollection: true,
        paymentMethod: body.method!,
        posCollection: body.method === 'manual_pos' ? property.posCollection : null,
        ...(body.method === 'manual_transfer' && property.transferAccount
          ? { transferAccount: property.transferAccount as Prisma.InputJsonValue }
          : {}),
        idempotencyKey,
        subtotalMinor: total,
        appliedVatRate: String(vatRate),
        serviceChargeMinor: 0,
        serviceChargeIsFixed: true,
        totalMinor: total,
        taxMinor: Number(tax.ofWhichVat),
        currency: 'NGN',
        items: {
          create: {
            outletMenuItemId: line.id,
            quantity,
            status: future ? 'pending' : 'delivered',
            unitPriceMinor: deliveryMinor,
            linePriceMinor: total,
            menuItemSnapshot: {
              name,
              menuSection: 'services',
              kitchenStation: 'general',
              price: deliveryMinor,
              modifiers: [],
              modifierDescriptions: [],
              allergenTags: [],
            },
          },
        },
        events: {
          create: {
            revision: 1,
            actorType: 'staff',
            actorId: actor.id,
            toStatus: future ? 'placed' : 'completed',
            note: future
              ? 'Scheduled breakfast. Payment must be verified separately.'
              : 'Breakfast delivered. Payment must be verified separately.',
          },
        },
      },
    });
    return order.id;
  }
}
