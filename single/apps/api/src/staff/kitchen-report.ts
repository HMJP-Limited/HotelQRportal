import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { orderShifts } from '../finance/order-shift.js';
import type { orderClock } from '../finance/bill-balance.js';
import { breakfastFigures, empty, kitchenValues, sumValues } from './kitchen-values.js';
import { BadRequestException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { summaryBranding } from '../printer/profiles.js';
import { dateWindow, localToday } from '../reports/report-calendar.js';
import { z } from 'zod';

type Line = {
  ticket: string;
  name: string;
  qty: number;
  station: string;
  stage: string;
  incoming: boolean;
  executive: boolean;
  done: boolean;
  removed: boolean;
  archived: boolean;
};
export function kitchenSummary(lines: Line[]) {
  const tickets = new Map<string, string>(),
    incoming = new Set<string>(),
    executive = new Set<string>();
  const items = new Map<
    string,
    {
      name: string;
      station: string;
      units: number;
      ready: number;
      incoming: number;
      executive: number;
      removed: number;
      archived: number;
    }
  >();
  for (const l of lines) {
    const key = JSON.stringify([l.name, l.station]);
    const entry = items.get(key) ?? {
      name: l.name,
      station: l.station,
      units: 0,
      ready: 0,
      incoming: 0,
      executive: 0,
      removed: 0,
      archived: 0,
    };
    items.set(key, entry);
    if (l.removed) {
      entry.removed += l.qty;
      continue;
    }
    entry.units += l.qty;
    if (l.incoming) {
      incoming.add(l.ticket);
      entry.incoming += l.qty;
    }
    if (l.executive) {
      executive.add(l.ticket);
      entry.executive += l.qty;
    }
    const finished = [
      'ready',
      'out_for_delivery',
      'completed',
      'delivered',
      'done',
      'served',
    ].includes(l.stage);
    if (finished || l.done) entry.ready += l.qty;
    else if (l.archived) entry.archived += l.qty;
    tickets.set(
      l.ticket,
      finished
        ? 'Ready / delivered'
        : l.archived
          ? 'Archived'
          : l.stage === 'accepted'
            ? 'Accepted'
            : ['preparing', 'in_progress'].includes(l.stage)
              ? 'Preparing'
              : ['waiting', 'placed', 'queued', 'pending'].includes(l.stage)
                ? 'New'
                : l.stage === 'issue'
                  ? 'Issue'
                  : 'Other',
    );
  }
  const stages: Record<string, number> = {};
  for (const t of tickets.values()) stages[t] = (stages[t] ?? 0) + 1;
  return {
    tickets: tickets.size,
    incoming: incoming.size,
    executive: executive.size,
    stages,
    items: [...items.values()].sort(
      (a, b) =>
        b.units - a.units || a.name.localeCompare(b.name) || a.station.localeCompare(b.station),
    ),
  };
}

export async function dailyKitchen(
  db: PrismaClient,
  site: string,
  locked: string | undefined,
  query: unknown,
  actor?: StaffUserData,
) {
  const parsed = z
    .object({
      day: z.iso.date().optional(),
      through: z.iso.date().optional(),
      periods: z.literal('1').optional(),
      period: z.enum(['shift', 'staff', 'last_shift']).optional(),
      shiftId: z.string().uuid().optional(),
      station: z.enum(['general', 'hot', 'cold', 'bar', 'pastry']).optional(),
      kitchen: z.string().max(120).optional(),
    })
    .safeParse(query);
  if (!parsed.success) throw new BadRequestException('Check report date and station.');
  const {
    property: p,
    printRoutes,
    nameI18n,
  } = await db.outlet.findUniqueOrThrow({
    where: { id: site },
    select: {
      printRoutes: true,
      nameI18n: true,
      property: {
        select: {
          id: true,
          name: true,
          timeZone: true,
          receiptPrintPaper: true,
          receiptPrintDesign: true,
        },
      },
    },
  });
  const now = new Date(),
    today = localToday(p.timeZone, now);
  const { period, shiftId, periods } = parsed.data;
  let day = parsed.data.day ?? today,
    through = parsed.data.through ?? day;
  if (through > today || day > today)
    throw new BadRequestException('Choose today or an earlier date.');
  let { start, end } = dateWindow(day, through, p.timeZone);
  const staffShifts =
    actor && (periods || period === 'staff')
      ? await db.staffShift.findMany({
          where: {
            propertyId: p.id,
            status: { not: 'cancelled' },
            startsAt: { lte: now },
            endsAt: { gte: new Date(+now - 31 * 86400000) },
            OR: [
              { outletId: site },
              {
                outletId: null,
                user: {
                  roleAssignments: {
                    some: { propertyId: p.id, OR: [{ outletId: site }, { outletId: null }] },
                  },
                },
              },
            ],
            role: { in: ['cashier', 'waiter', 'server', 'restaurant', 'bar', 'service'] },
          },
          orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
          select: {
            id: true,
            user: { select: { name: true } },
            startsAt: true,
            endsAt: true,
            role: true,
          },
        })
      : [];
  let shiftLabel: string | undefined;
  if (period) {
    if (!actor || parsed.data.day || parsed.data.through)
      throw new BadRequestException('Choose one shift or calendar period.');
    if (period === 'staff') {
      const shift = staffShifts.find((s) => s.id === shiftId);
      if (!shift) throw new BadRequestException('Select an available outlet staff shift.');
      start = shift.startsAt;
      end = shift.endsAt;
      shiftLabel = shift.user.name + ' · ' + shift.role;
    } else {
      const [shift] = await orderShifts(db, actor, p.id, [site], now, period === 'last_shift');
      if (!shift || shift.kind !== (period === 'shift' ? 'current' : 'previous'))
        throw new BadRequestException(
          period === 'shift'
            ? 'No current shift. Choose an outlet staff shift or a calendar period.'
            : 'No previous shift recorded for you.',
        );
      start = shift.start;
      end = shift.end;
      shiftLabel = period === 'shift' ? 'My shift' : 'My last shift';
    }
    day = localToday(p.timeZone, start);
    through = localToday(p.timeZone, new Date(+end - 1));
    dateWindow(day, through, p.timeZone);
  }
  const { readRoutes } = await import('../printer/routes.js');
  const kitchens = readRoutes(printRoutes).kitchens ?? [],
    k = parsed.data.kitchen;
  const station = locked ?? parsed.data.station;
  const match = kitchens.find(
    (x) => x.id === k && (!locked || x.stations.some((s) => s === locked)),
  );
  if (k && k !== 'unassigned' && !match)
    throw new BadRequestException('Choose an available kitchen.');
  // Routed lines belong only to the receiving outlet. Never also count their parent as a local ticket.
  const rows = await db.$queryRaw<
    (Line & {
      orderId: string;
      lineId: string;
      number: string;
      dailyNumber: string | null;
      currency: string;
      placed: Date;
      split: boolean;
      origin: string;
    })[]
  >`
 select o.id "orderId",i.id "lineId",o.number,o."dailyNumber",o.currency,coalesce(req.created,o."placedAt") placed,t.id is not null split,src."nameI18n"->>'en' origin,coalesce(t.id,o.id) ticket, coalesce(l->>'name',i."menuItemSnapshot"->>'name','Unnamed item') name,
 coalesce((l->>'qty')::int,i.quantity) qty,case when t.section='drinks' then 'bar' else coalesce(m."kitchenStation"::text,i."menuItemSnapshot"->>'kitchenStation','general') end station,
 coalesce(t.stage,o.status::text) stage,o."outletId"<>${site} incoming, o."paymentMethod"::text='owner_internal' executive,
 (t.id is null and i.status::text in ('done','delivered')) done,
 (o.status::text in ('cancelled','voided','rejected','expired','refunded','cart_pending') or i.status::text in ('voided','cancelled','refunded','rejected','expired') or coalesce(t.stage='cancelled',false)) removed,
 (t.archived_at is not null or (t.id is null and coalesce((select a.action='kitchen.queue_hidden' from audit_logs a where a."propertyId"=o."propertyId" and a."targetId"=o.id and a."targetType"='kds_ticket' and a.action in ('kitchen.queue_hidden','kitchen.queue_restored') order by a."createdAt" desc limit 1),false))) archived
 from active_orders o
 left join lateral (select min(r.created) created from active_owner_orders r where r.property_id=o."propertyId" and r.order_id=o.id and r.snapshot ? 'draft') req on true
 join outlets src on src.id=o."outletId"
 left join prep_tickets t on t.order_id=o.id
 left join lateral jsonb_array_elements(t.lines) l on true
 join order_items i on i."orderId"=o.id and (t.id is null or i.id=l->>'id')
 join outlet_menu_items m on m.id=i."outletMenuItemId"
 where o."propertyId"=${p.id} and coalesce(t.destination,o."outletId")=${site}
 and coalesce(req.created,o."placedAt")>=${start} and coalesce(req.created,o."placedAt")<${end} and not o."isSynthetic"
 and coalesce(i."menuItemSnapshot"->>'serviceType','')=''
 and not exists(select from active_owner_orders r where r.order_id=o.id and r.snapshot ? 'draft' and r.state not in ('approved','personal')) order by coalesce(req.created,o."placedAt"),o.number,t.id,i.id`;
  const visible = rows.filter(
    (r) =>
      (!station || r.station === station) &&
      (!k ||
        (kitchens.find((x) => x.stations.some((s) => s === r.station))?.id ?? 'unassigned') === k),
  );
  const clocks = new Map<string, ReturnType<typeof orderClock>>();
  const values = await kitchenValues(db, [...new Set(visible.map((i) => i.orderId))], clocks);
  const groups = new Map<string, typeof visible>();
  for (const line of visible) {
    const group = groups.get(line.ticket) ?? [];
    group.push(line);
    groups.set(line.ticket, group);
  }
  const transactions = [...groups].map(([ticket, lines]) => {
    const first = lines[0]!;
    const items = lines.map((l) => ({
      name: l.name,
      qty: l.qty,
      removed: l.removed,
      ...(l.removed ? empty() : (values.get(l.lineId) ?? empty())),
    }));
    return {
      ticket,
      number: first.number,
      dailyNumber: first.dailyNumber,
      currency: first.currency,
      ...clocks.get(first.orderId),
      placed: first.placed,
      stage: first.stage,
      origin: first.origin,
      incoming: first.incoming,
      split: first.split,
      executive: first.executive,
      lines: items,
      ...sumValues(items),
    };
  });
  const breakfast =
    station || k
      ? null
      : await breakfastFigures(db, p.id, site, day, through, period ? { start, end } : undefined);
  // Undispatched requests are visible by request time, never as prepared food or sales.
  const review =
    station || k
      ? []
      : await db.$queryRaw<{ state: string; count: number; amount: number }[]>`
    select state,count(*)::int as count,sum(amount)::int as amount from active_owner_orders
    where property_id=${p.id} and outlet_id=${site} and order_id is null and snapshot ? 'draft'
    and created>=${start} and created<${end} group by state order by state`;
  const names = nameI18n as Record<string, string>;
  return {
    review,
    property: p.name,
    outlet: names.en ?? Object.values(names)[0] ?? 'Outlet',
    day,
    today,
    through,
    from: start,
    to: end,
    shiftLabel,
    ...(periods && {
      staffShifts: staffShifts.map((s) => ({
        id: s.id,
        name: s.user.name,
        role: s.role,
        from: s.startsAt,
        to: s.endsAt,
      })),
    }),
    zone: p.timeZone,
    issued: new Date(),
    paper: p.receiptPrintPaper,
    design: p.receiptPrintDesign,
    ...(await summaryBranding(db, p.id)),
    station,
    kitchen: match?.name ?? (k ? 'Unassigned stations' : undefined),
    transactions,
    breakfast,
    ...kitchenSummary(visible),
  };
}
