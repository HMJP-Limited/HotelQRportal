import { crossShift } from './cross-shift.js';
import { executive } from '../auth/business-policy.js';
import { related, repeatSelection } from '../order/repeat-orders.js';
import { lead, recordEvidence, evidence, splitReview } from './supervision.js';
import { dutyBoard } from './duty-board.js';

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
import { Prisma, PrismaClient } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { staffAssignment } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { myTasks } from '../staff/tasks.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
import { dailyReporting, dutyWindow, offset, startsOn } from './shift-plan.js';
import { dateWindow } from '../reports/report-calendar.js';
import { salesLedger } from '../prisma/tenant-prisma-client.js';
type Tx = Prisma.TransactionClient;
const areas = ['rooms', 'breakfast', 'sales', 'stock', 'service', 'coordinate', 'decide'];
const category = z.enum(['Service', 'Stock', 'Rooms', 'Equipment', 'Handover', 'Settlement']);
const note = z.string().trim().min(4).max(600);
const assignment = { assignee: z.uuid(), backup: z.uuid().nullable(), due: z.iso.datetime() };
const update = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('Open'),
    id: z.uuid(),
    source: z.string().min(1).max(180),
    subject: z.string().trim().min(3).max(200),
    category,
    note,
    amount: z.int().positive().max(2000000000).nullable(),
    ...assignment,
  }),
  z.strictObject({
    action: z.literal('Assign'),
    id: z.uuid(),
    revision: z.int().positive(),
    note,
    ...assignment,
  }),
  z.strictObject({
    action: z.enum([
      'Accept',
      'Escalate',
      'Complete',
      'Verify',
      'Return',
      'Approve',
      'Reject',
      'Note',
    ]),
    id: z.uuid(),
    revision: z.int().positive(),
    note,
  }),
  z.strictObject({
    action: z.literal('Limit'),
    category,
    maximum: z.int().min(0).max(2000000000),
    note,
  }),
]);
type Issue = {
  id: string;
  subject: string;
  category: string;
  source: string;
  author: string;
  assignee: string;
  backup: string | null;
  revision: number;
  state: string;
  amount: number | null;
  due: Date;
};
function allow(ok: unknown): asserts ok {
  if (!ok) throw new ForbiddenException();
}
async function access(tx: Tx, p: string, a: Actor) {
  allow(
    !a.lockedStation &&
      !a.mcpGrantId &&
      !a.id.startsWith('assist_') &&
      (!a.roles.some((r) => r.role === 'director') || executive(a, p)),
  );
  const active = await tx.roleAssignment.findMany({
    where: {
      propertyId: p,
      userId: a.id,
      user: { status: 'active' },
      OR: [{ scope: null }, { scope: { not: 'unassigned' } }],
    },
  });
  const roles = a.roles.filter(
    (r) =>
      r.propertyId === p &&
      active.some((x) => staffAssignment(x).role === r.role && x.outletId === (r.outletId ?? null)),
  );
  allow(roles.length);
  const owner = executive(a, p) || roles.some((r) => !r.outletId && r.role === 'group_admin');
  const tasks = await myTasks(tx, { ...a, roles });
  const blind = !!(
    await tx.$queryRaw<
      { blocked: boolean }[]
    >`select exists(select from store_delegations where property_id=${p} and staff=${a.id} and duty='Counter') blocked`
  )[0]?.blocked;
  const rights = areas.filter(
    (k) =>
      owner ||
      tasks.some((g) => g.propertyId === p && !g.outletId && g.tasks.some((t) => t === 'ops.' + k)),
  );
  if (blind && rights.includes('stock')) rights.splice(rights.indexOf('stock'), 1);
  return { roles, tasks, blind, owner, rights, can: (k: string) => rights.includes(k) };
}
async function people(tx: Tx, p: string) {
  return tx.$queryRaw<
    { id: string; name: string }[]
  >`select distinct u.id,u.name from users u join role_assignments a on a."userId"=u.id where a."propertyId"=${p} and u.status='active' and coalesce(a.scope,'')<>'unassigned' and not u."isTestAccount" and not exists(select from role_assignments x where x."userId"=u.id and x.role='director') order by u.name`;
}
async function windowFor(
  tx: Tx,
  p: string,
  user: string,
  zone: string,
  day: string,
  period: string,
  now: Date,
) {
  if (period === 'shift') {
    const actual = await tx.staffShift.findFirst({
      where: {
        propertyId: p,
        userId: user,
        status: { not: 'cancelled' },
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      orderBy: { startsAt: 'desc' },
    });
    if (actual) return { start: actual.startsAt, end: actual.endsAt, label: 'Current duty' };
    for (let i = 0; i < 4; i++) {
      const d = offset(day, -i),
        plan = await dailyReporting(tx, p, user, d);
      if (plan && (!plan.anchor || startsOn(d, plan.anchor, plan))) {
        const w = dutyWindow(d, plan, zone);
        if (w.startsAt <= now && w.endsAt > now)
          return { start: w.startsAt, end: w.endsAt, label: 'Operating shift' };
      }
    }
  }
  const { start, end } = dateWindow(day, day, zone);
  return {
    start,
    end,
    label: period === 'shift' ? 'Calendar day · no current shift' : 'Calendar day',
  };
}
async function rooms(tx: Tx, p: string, day: string) {
  return tx.$queryRaw`select r.number, coalesce(w.state,'Unverified') as readiness,w.updated as inspection,
 coalesce(c.data->>'condition'='Maintenance',false) as blocked,
 exists(select from room_stays s where s."roomId"=r.id and s."checkedOutAt" is null) occupied,
 exists(select from hotel_bookings b where b.property_id=${p} and b.room=r.id and b.arrival=${day}::date and b.state='Confirmed') arrival,
 exists(select from hotel_bookings b where b.property_id=${p} and b.room=r.id and b.departure=${day}::date and b.state='Confirmed') departure,
 (select max(s."updatedAt") from room_stays s where s."roomId"=r.id) as latest
 from rooms r left join hotel_room_work w on w.property_id=r."propertyId" and w.room=r.id
 left join hotel_controls c on c.property_id=r."propertyId" and c.code=r.id and c.kind='RoomBlock'
 where r."propertyId"=${p} order by r.number`;
}
async function breakfast(tx: Tx, p: string, day: string) {
  return tx.$queryRaw`select r.number,b."updatedAt" updated,
 (select jsonb_agg(jsonb_build_object('status',e->>'status','mode',e->>'mode','extras',jsonb_array_length(coalesce(e->'extraOrderIds','[]'::jsonb)),'pending',e->>'pending')) from jsonb_array_elements(b.entries) e) entries
 from breakfast_register b join rooms r on r.id=b."roomId" and r."propertyId"=b."propertyId" where b."propertyId"=${p} and b."serviceDate"=${day}::date order by r.number`;
}
async function sales(tx: Tx, p: string, start: Date, end: Date) {
  const sites = await tx.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: outletSelect,
  });
  if (!sites.length) return null;
  const report = await summary(tx, sites, {
    start,
    end,
    scope: 'hotel',
    timed: true,
    oversight: true,
  });
  const tills = await tx.tillShift.findMany({
    where: {
      businessDay: { propertyId: p },
      openedAt: { lt: end },
      OR: [{ closedAt: null }, { closedAt: { gte: start } }],
    },
    select: { registerName: true, expectedMinor: true, countedMinor: true, closedAt: true },
  });
  const ids = Array.from(
    new Set(report.receipts.map((r) => r.collector).filter((x): x is string => !!x)),
  );
  const names = await tx.user.findMany({
    where: { id: { in: ids }, roleAssignments: { some: { propertyId: p } } },
    select: { id: true, name: true },
  });
  return {
    matching:
      await tx.$queryRaw`select x.method,count(*)::int as payments,count(*) filter(where l.id is null)::int as unmatched,coalesce(sum(x."amountMinor"-coalesce(x."refundedAmountMinor",0)) filter(where l.id is not null),0)::float8 as expected,coalesce(sum(l."amountMinor"),0)::float8 as matched from payments x join active_orders o on o.id=x."orderId" left join settlement_lines l on l."paymentId"=x.id and l."outletId"=o."outletId" and l.currency=x.currency where o."propertyId"=${p} and not o."isSynthetic" and x.status in ('captured','refund_pending','refund_unknown','refunded','refund_initiating') and coalesce(x."paidAt",x."capturedAt")>=${start} and coalesce(x."paidAt",x."capturedAt")<${end} and o."paymentMethod"<>'owner_internal' group by x.method order by 1`,
    totals: report.totals,
    tills,
    bills: report.bills
      .filter((b) => b.counted && b.method !== 'owner_internal')
      .map((b) => ({
        number: b.number,
        at: b.at,
        origin: b.originName ?? b.outlet,
        orderedBy: b.orderedBy,
        parts: b.parts,
        amount: b.amount,
        due: b.due,
        split: b.split,
        lines: b.lines?.map((l) => l.qty + ' × ' + l.product),
      })),
    receipts: report.receipts.map((r) => ({
      number: r.number,
      at: r.at,
      method: r.method,
      amount: r.amount,
      collector: names.find((n) => n.id === r.collector)?.name ?? 'Unconfirmed',
    })),
  };
}
async function service(tx: Tx, p: string, start: Date, end: Date) {
  const tickets =
    await tx.$queryRaw`select t.id,o.number,a."nameI18n"->>'en' as origin,b."nameI18n"->>'en' as destination,t.stage,t.waiting_since as waiting,t.accepted_at as accepted,t.print_state as print
 from prep_tickets t join active_orders o on t.order_id=o.id join outlets a on a.id=o."outletId" join outlets b on b.id=t.destination
 where o."propertyId"=${p} and not o."isSynthetic" and t.archived_at is null and t.stage<>'cancelled' and o.status not in ('cancelled','voided','expired','refunded') and t.destination<>o."outletId" and (t.stage not in ('ready','completed') or (o."placedAt">=${start} and o."placedAt"<${end})) order by t.waiting_since`;
  const requests =
    await tx.$queryRaw`select id,type,status,"createdAt","escalatedAt","serviceTeam" from service_requests where "propertyId"=${p} and status in ('open','claimed') order by "createdAt"`;
  const rota = await tx.staffShift.findMany({
    where: {
      propertyId: p,
      status: { not: 'cancelled' },
      startsAt: { lt: end },
      endsAt: { gt: start },
      user: { isTestAccount: false },
    },
    select: {
      id: true,
      userId: true,
      role: true,
      origin: true,
      user: { select: { name: true } },
      outlet: { select: { nameI18n: true } },
      startsAt: true,
      endsAt: true,
      extensions: { where: { status: 'pending' }, select: { id: true } },
    },
    orderBy: { startsAt: 'asc' },
  });
  return { tickets, requests, rota };
}
@Controller('api/v1/staff/hotel-operations/:propertyId')
@UseGuards(JwtAuthGuard)
export class HotelOperations {
  constructor(private db: PrismaClient) {}
  @Get('review-matches')
  @Header('Cache-Control', 'private, no-store')
  reviewMatches(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('order') order: unknown,
  ) {
    if (typeof order !== 'string' || order.length > 72 || !order.trim())
      throw new BadRequestException('Enter one order number of up to 72 characters.');
    const number = order.trim();
    return this.db.$transaction(async (tx) => {
      allow(lead(await access(tx, p, a)));
      const source = await tx.order.findFirst({
        where: { propertyId: p, number, isSynthetic: false, retiredBatchId: null },
        select: repeatSelection,
      });
      if (!source) return null;
      return {
        number: source.number,
        items: source.items.map(
          (x) =>
            x.quantity + ' × ' + String((x.menuItemSnapshot as { name?: string })?.name ?? 'Item'),
        ),
        matches: await related(tx, source),
      };
    });
  }
  @Get('rounds')
  @Header('Cache-Control', 'private, no-store')
  rounds(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: Actor) {
    return this.db.$transaction(async (tx) => evidence(tx, p, a.id, await access(tx, p, a)));
  }
  @Post('rounds')
  record(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body() raw: unknown,
  ) {
    return this.db.$transaction(async (tx) =>
      recordEvidence(tx, p, a.id, await access(tx, p, a), raw),
    );
  }
  @Get('split-review')
  @Header('Cache-Control', 'private, no-store')
  splits(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('search') search = '',
    @Query('day') day = '',
  ) {
    if (typeof search !== 'string' || typeof day !== 'string') throw new BadRequestException();
    return salesLedger(false, () =>
      this.db.$transaction(
        async (tx) => splitReview(tx, p, await access(tx, p, a), search.trim(), day),
        { isolationLevel: 'RepeatableRead', timeout: 20000 },
      ),
    );
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Query('period') period = 'shift',
    @Query('day') requested?: string,
  ) {
    if (requested && !z.iso.date().safeParse(requested).success) throw new BadRequestException();
    return salesLedger(false, () =>
      this.db.$transaction(
        async (tx) => {
          const { roles, tasks, blind, owner, can, rights } = await access(tx, p, a);
          const hotel = await tx.property.findUniqueOrThrow({
            where: { id: p },
            select: { name: true, timeZone: true, baseCurrency: true },
          });
          const now = new Date(),
            today = Temporal.Now.plainDateISO(hotel.timeZone).toString(),
            day = period === 'day' && requested ? requested : today;
          const { start, end, label } = await windowFor(
            tx,
            p,
            a.id,
            hotel.timeZone,
            day,
            period,
            now,
          );
          const queue =
            await tx.$queryRaw`select c.*,u.name as handler,v.name as relief,author.name as creator,
 (select jsonb_agg(jsonb_build_object('by',w.name,'action',h.action,'at',h.at,'note',h.note,'assigned',z.name,'due',h.due) order by h.revision) from operations_history h join users w on w.id=h.actor left join users z on z.id=h.assigned where h.issue=c.id) history
 from operations_cases c join users u on u.id=c.assignee join users author on author.id=c.author left join users v on v.id=c.backup where c.property=${p}
 and (${can('coordinate')} or (${can('decide')} and c.amount is not null) or c.assignee=${a.id} or c.backup=${a.id} or c.author=${a.id})
 and (c.state not in ('Verified','Rejected') or c.updated>=${start} and c.updated<${end}) order by c.due`;
          return {
            hotel,
            checks: await crossShift(tx, p, rights, owner, now),
            duty: await dutyBoard(tx, p, roles, tasks, blind, start, end, now, today),
            owner,
            rights,
            now,
            today,
            day,
            start,
            end,
            label,
            queue,
            people: can('coordinate') ? await people(tx, p) : [],
            limits:
              can('decide') || can('coordinate')
                ? await tx.$queryRaw`select category,maximum from operations_limits where property=${p}`
                : [],
            rooms: can('rooms') ? await rooms(tx, p, today) : undefined,
            breakfast: can('breakfast') ? await breakfast(tx, p, day) : undefined,
            sales: can('sales') ? await sales(tx, p, start, end) : undefined,
            service: can('service') ? await service(tx, p, start, end) : undefined,
            stock: can('stock')
              ? await tx.$queryRaw`select id,location,coalesce(product,sku) product,"onHand"-reserved as available,minimum,"updatedAt" as updated from operational_balances where "propertyId"=${p} and location is not null order by available,location,product`
              : undefined,
            movement: can('stock')
              ? await tx.$queryRaw`select m."createdAt" as at,b.location,coalesce(b.product,b.sku) product,m.kind,abs(m.quantity) units from stock_movements m join operational_balances b on b.id=m."balanceId" and b."propertyId"=m."propertyId" where m."propertyId"=${p} and m."createdAt">=${start} and m."createdAt"<${end} and m.kind in ('transfer_in','transfer','receive') order by 1 desc`
              : undefined,
            variances: can('stock')
              ? await tx.$queryRaw`select c.shift_id,c.phase,c.recorded_at as at,o."nameI18n"->>'en' as location,l->>'sku' as sku,l->>'name' product,l->>'variance' difference from duty_stock_counts c join outlets o on o.id=c.outlet_id and o."propertyId"=c.property_id cross join lateral jsonb_array_elements(c.details->'lines') l where c.property_id=${p} and c.recorded_at>=${start} and c.recorded_at<${end} and (l->>'variance')::numeric<>0 order by c.recorded_at desc`
              : undefined,
            trend: can('coordinate')
              ? await tx.$queryRaw`select category,count(*) filter(where h.action='Open')::int opened,count(*) filter(where h.action='Return')::int returned,count(*) filter(where h.action='Verify')::int verified from operations_cases c join operations_history h on c.id=h.issue where c.property=${p} and h.at>=${now}::timestamptz-interval '7 days' group by category order by category`
              : undefined,
            terminals: can('stock')
              ? await tx.$queryRaw`select d.id,coalesce(d.terminal->>'name',right(d.id,6)) as name,u.version,u."seenAt" as seen,u.status from staff_devices d left join pos_updates u on u."deviceId"=d.id where d."propertyId"=${p} and d.platform='windows' and d.status='approved'`
              : undefined,
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 25000 },
      ),
    );
  }
  @Post()
  async act(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: Actor,
    @Body() raw: unknown,
  ) {
    const parsed = update.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Check the fields and include a reason.');
    const b = parsed.data;
    return this.db.$transaction(async (tx) => {
      const { can, owner } = await access(tx, p, a);
      if (b.action === 'Limit') {
        allow(owner);
        await tx.$executeRaw`insert into operations_limits(property,category,maximum) values(${p},${b.category},${b.maximum}) on conflict(property,category) do update set maximum=excluded.maximum`;
        await tx.auditLog.create({
          data: {
            actorId: a.id,
            actorType: 'staff',
            propertyId: p,
            action: 'operations.limit',
            targetId: p,
            targetType: 'hotel',
            after: b,
          },
        });
        return { saved: true };
      }
      if (b.action === 'Open' || b.action === 'Assign') {
        allow(can('coordinate'));
        const team = await people(tx, p);
        if (
          !team.some((s) => s.id === b.assignee) ||
          (b.backup && (!team.some((s) => s.id === b.backup) || b.backup === b.assignee)) ||
          Date.parse(b.due) <= Date.now()
        )
          throw new BadRequestException(
            'Choose active staff, a different relief and a future deadline.',
          );
      }
      const id = b.id;
      if (b.action === 'Open') {
        const made =
          await tx.$executeRaw`insert into operations_cases(id,property,subject,source,category,author,assignee,backup,due,amount) values(${id},${p},${b.subject},${b.source},${b.category},${a.id},${b.assignee},${b.backup},${new Date(b.due)},${b.amount}) on conflict do nothing`;
        if (!made) throw new ConflictException('Already assigned. Refresh the queue.');
      } else {
        const [c] = await tx.$queryRaw<
          Issue[]
        >`select * from operations_cases where id=${id} and property=${p} for update`;
        allow(c);
        const coordinate = can('coordinate'),
          handler =
            a.id === c.assignee ||
            (a.id === c.backup && (c.state === 'Escalated' || c.due.getTime() <= Date.now()));
        allow(coordinate || handler || (can('decide') && c.amount != null));
        if (c.revision !== b.revision || ['Verified', 'Rejected'].includes(c.state))
          throw new ConflictException('Item changed. Refresh first.');
        let state = c.state,
          assignee = c.assignee,
          backup = c.backup,
          due = c.due;
        const pending =
          c.amount != null &&
          !(
            (await tx.$queryRaw`select 1 from operations_history where issue=${id} and action='Approve'`) as unknown[]
          ).length;
        switch (b.action) {
          case 'Assign':
            allow(coordinate);
            if (c.amount != null && !pending)
              allow(
                !(
                  await tx.$queryRaw<
                    unknown[]
                  >`select 1 from operations_history where issue=${id} and action='Approve' and actor in (${b.assignee},${b.backup})`
                ).length,
              );
            assignee = b.assignee;
            backup = b.backup;
            due = new Date(b.due);
            state = 'Open';
            break;
          case 'Accept':
            allow(handler && ['Open', 'Escalated'].includes(state));
            if (assignee !== a.id) {
              backup = assignee;
              assignee = a.id;
            }
            state = 'Accepted';
            break;
          case 'Escalate':
            allow(handler || coordinate);
            state = 'Escalated';
            break;
          case 'Note':
            allow(handler || coordinate);
            break;
          case 'Complete':
            allow(handler && !pending && state === 'Accepted');
            state = 'Completed';
            break;
          case 'Verify':
            allow(coordinate && state === 'Completed' && a.id !== assignee);
            state = 'Verified';
            break;
          case 'Return':
            allow(coordinate && state === 'Completed');
            state = 'Open';
            break;
          case 'Approve':
          case 'Reject': {
            allow(
              pending &&
                can('decide') &&
                a.id !== c.author &&
                a.id !== c.assignee &&
                a.id !== c.backup,
            );
            const [limit] = await tx.$queryRaw<
              { maximum: number }[]
            >`select maximum from operations_limits where property=${p} and category=${c.category} for share`;
            allow(owner || (limit && c.amount! <= limit.maximum));
            state = b.action === 'Approve' ? 'Open' : 'Rejected';
            break;
          }
        }
        await tx.$executeRaw`update operations_cases set revision=revision+1,updated=now(),state=${state},assignee=${assignee},backup=${backup},due=${due} where id=${id}`;
      }
      await tx.$executeRaw`insert into operations_history(issue,revision,actor,action,note,assigned,due) select id,revision,${a.id},${b.action},${b.note},assignee,due from operations_cases where id=${id} and property=${p}`;
      return { id };
    });
  }
}
