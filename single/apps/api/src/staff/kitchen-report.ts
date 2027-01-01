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
  db: Pick<PrismaClient, '$queryRaw' | 'outlet' | 'brandAsset'>,
  site: string,
  locked: string | undefined,
  query: unknown,
) {
  const parsed = z
    .object({
      day: z.iso.date().optional(),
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
  const today = localToday(p.timeZone),
    day = parsed.data.day ?? today;
  if (day > today) throw new BadRequestException('Choose today or an earlier date.');
  const { start, end } = dateWindow(day, day, p.timeZone);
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
  const rows = await db.$queryRaw<Line[]>`
 select coalesce(t.id,o.id) ticket, coalesce(l->>'name',i."menuItemSnapshot"->>'name','Unnamed item') name,
 coalesce((l->>'qty')::int,i.quantity) qty,coalesce(m."kitchenStation"::text,i."menuItemSnapshot"->>'kitchenStation','general') station,
 coalesce(t.stage,o.status::text) stage,o."outletId"<>${site} incoming, o."paymentMethod"::text='owner_internal' executive,
 (t.id is null and i.status::text in ('done','delivered')) done,
 (o.status::text in ('cancelled','voided','rejected') or i.status::text in ('voided','cancelled') or coalesce(t.stage='cancelled',false)) removed,
 (t.archived_at is not null or (t.id is null and coalesce((select a.action='kitchen.queue_hidden' from audit_logs a where a."propertyId"=o."propertyId" and a."targetId"=o.id and a."targetType"='kds_ticket' and a.action in ('kitchen.queue_hidden','kitchen.queue_restored') order by a."createdAt" desc limit 1),false))) archived
 from active_orders o
 left join prep_tickets t on t.order_id=o.id
 left join lateral jsonb_array_elements(t.lines) l on true
 join order_items i on i."orderId"=o.id and (t.id is null or i.id=l->>'id')
 join outlet_menu_items m on m.id=i."outletMenuItemId"
 where o."propertyId"=${p.id} and coalesce(t.destination,o."outletId")=${site}
 and o."placedAt">=${start} and o."placedAt"<${end} and not o."isSynthetic"
 and coalesce(i."menuItemSnapshot"->>'serviceType','')=''
 and not exists(select from active_owner_orders r where r.order_id=o.id and r.snapshot ? 'draft' and r.state not in ('approved','personal'))`;
  const visible = rows.filter(
    (r) =>
      (!station || r.station === station) &&
      (!k ||
        (kitchens.find((x) => x.stations.some((s) => s === r.station))?.id ?? 'unassigned') === k),
  );
  const names = nameI18n as Record<string, string>;
  return {
    property: p.name,
    outlet: names.en ?? Object.values(names)[0] ?? 'Outlet',
    day,
    today,
    zone: p.timeZone,
    issued: new Date(),
    paper: p.receiptPrintPaper,
    design: p.receiptPrintDesign,
    ...(await summaryBranding(db, p.id)),
    station,
    kitchen: match?.name ?? (k ? 'Unassigned stations' : undefined),
    ...kitchenSummary(visible),
  };
}
