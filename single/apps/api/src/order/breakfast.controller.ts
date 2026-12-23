import { nextOrderNumber } from './order-number.js';
import { z } from 'zod';
import { breakfastAccess } from './breakfast-access.js';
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
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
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
async function access(db: Tx, p: string, actor: StaffUserData) {
  if (actor.lockedStation) throw new ForbiddenException();
  const { rights, roomOutlet, settings, approveLimit, policyRevision, superAdmin } =
    await breakfastAccess(db, p, actor.id, actor.roles);
  if (!rights.view) throw new ForbiddenException('Breakfast access required.');
  const property = await db.property.findFirstOrThrow({
    where: { id: p },
    select: {
      timeZone: true,
      name: true,
      receiptPrintPaper: true,
      baseCurrency: true,
      taxConfig: true,
      serviceChargePolicy: true,
      checkoutMethods: true,
      posCollection: true,
      transferAccount: true,
    },
  });
  const outlet =
    roomOutlet?.isAcceptingOrders && (rights.delivery || rights.payment) ? roomOutlet.id : null;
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
    approveLimit,
    policyRevision,
    inHours: clock >= settings.start && clock <= settings.end,
    outlet,
    property,
    reportOutlet: rights.reports ? roomOutlet?.id : undefined,
    paymentOutlet: rights.payment ? roomOutlet?.id : undefined,
    superAdmin,
    today: localToday(property.timeZone),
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
  @Get('access')
  @Header('Cache-Control', 'no-store')
  async available(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    if (actor.lockedStation || !actor.roles.some((r) => r.propertyId === p)) return { view: false };
    const { rights } = await breakfastAccess(this.db, p, actor.id, actor.roles);
    return { view: rights.view, receipts: rights.view && (rights.financial || rights.payment) };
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
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('day') date?: string,
  ) {
    const {
      property,
      today,
      methods,
      rights,
      outlet,
      reportOutlet,
      paymentOutlet,
      superAdmin,
      settings,
      policyRevision,
      approveLimit,
      inHours,
    } = await access(this.db, p, actor);
    const day = date || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today)
      throw new BadRequestException('Choose today or an earlier day.');
    if (day !== today && !rights.reports)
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
          include: billPayments,
        })
      : [];
    const staff = await this.db.user.findMany({
      where: { id: { in: [...new Set(records.map((r) => r.updatedBy))] } },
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
      closedAt: await closure(this.db, p, day),
      day,
      today,
      zone: property.timeZone,
      reportOutlet,
      paymentOutlet,
      canAmendHistory: superAdmin && day !== today,
      propertyName: property.name,
      paper: property.receiptPrintPaper,
      methods,
      rights,
      outlet,
      deliveryMinor,
      bills: (rights.financial || rights.payment || rights.delivery ? bills : []).map((b) => ({
        ownDelivery: b.createdByStaff === actor.id,
        id: b.id,
        number: b.number,
        outletId: b.outletId,
        dailyNumber: b.dailyNumber,
        total: b.totalMinor,
        quantity: b.totalMinor / deliveryMinor,
        due: dueOnBill(b),
        status: b.status,
        method: b.paymentMethod,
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
  @Post('past-rooms')
  async recordPastRooms(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(pastRoomsInput)) body: PastRooms,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const context = await access(tx, p, actor);
        const { rooms, ...common } = body;
        for (const room of rooms) {
          await this.applyChange(
            tx,
            p,
            actor,
            { ...common, ...room, action: 'recordPastService', amendHistory: true },
            context,
          );
        }
        return { count: rooms.length };
      },
      { timeout: 15000 },
    );
  }
  @Post()
  async change(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(breakfastInput)) body: Change,
  ) {
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      return this.applyChange(tx, p, actor, body, await access(tx, p, actor));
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
      superAdmin,
    } = context;
    if ((body.day !== today || body.action === 'recordPastService') && !body.amendHistory)
      throw new ConflictException('The breakfast date changed. Reload the register.');
    const historical = body.day < today;
    if (body.amendHistory) {
      if (!superAdmin)
        throw new ForbiddenException('Super Admin access required for past corrections.');
      if (!historical || !historyActions.has(body.action) || !body.reason)
        throw new BadRequestException('Choose a past service date, a correction, and a reason.');
    }
    const day = historical ? body.day : today;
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
    if (!historical && (await closure(tx, p, day)))
      throw new ConflictException('Breakfast is closed. Ask the lead to reopen it.');
    const outsideHours =
      !historical && !inHours && ['add', 'register', 'request'].includes(body.action);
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
    const stays = historical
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
      rights,
      actor.id,
      historical && body.action === 'vacant' ? null : (stays[0] ?? null),
      now,
      settings,
      approveLimit,
    );
    let orderId: string | null = null;
    if (delivery) {
      if (!outlet || !body.method || !methods.includes(body.method))
        throw new ConflictException(
          'Use a cashier with Rooms access and an enabled payment method.',
        );
      orderId = await this.bill(tx, p, outlet, property, actor, body, now);
      for (const index of body.slots!) people[index].orderId = orderId;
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
        action: 'breakfast.' + body.action,
        targetType: 'room',
        targetId: body.roomId,
        reason: body.reason,
        before: { revision: body.revision, states: states(before ?? []) },
        after: {
          day,
          ...(historical && { historicalCorrection: true }),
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
                slots: body.slots,
              }
            : {}),
          orderId,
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
        status: 'completed',
        placedAt: now,
        deliveredAt: now,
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
            status: 'delivered',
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
            toStatus: 'completed',
            note: 'Breakfast delivered. Payment must be verified separately.',
          },
        },
      },
    });
    return order.id;
  }
}
