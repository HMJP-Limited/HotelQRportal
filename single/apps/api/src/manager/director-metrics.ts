import { Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { countsAsItem, outletSelect, summary } from '../finance/pos-summary.js';
import type { DirectorPolicy } from './director-policy.js';
type Tx = Prisma.TransactionClient;
type Site = Prisma.OutletGetPayload<{ select: typeof outletSelect }>;
type Bill = Awaited<ReturnType<typeof summary>>['bills'][number];
const local = (d: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(+d).toZonedDateTimeISO(zone);
const day = (d: Date, zone: string) => local(d, zone).toPlainDate();
const cost = (price: number | null, units: number) =>
  units === 0 ? 0 : price === null ? null : price * units;
export function flags(b: Bill) {
  if (b.method === 'owner_internal') return [];
  const reasons: string[] = [];
  if (['cancelled', 'voided'].includes(b.status)) reasons.push('Cancelled or voided');
  if (b.status === 'refunded') reasons.push('Refunded');
  if (b.credit && b.credit * 5 >= b.credit + b.amount) reasons.push('Credit of 20% or more');
  if (b.lines?.some((l) => ['cancelled', 'voided'].includes(l.status)))
    reasons.push('Reversed item');
  if (b.due && +b.at < Date.now() - 86400000) reasons.push('Outstanding for over 24 hours');
  return reasons;
}
export function targetForRange(
  first: Temporal.PlainDate,
  last: Temporal.PlainDate,
  monthly: number,
) {
  let value = 0;
  for (let d = first; Temporal.PlainDate.compare(d, last) <= 0; d = d.add({ days: 1 }))
    value += monthly / d.daysInMonth;
  return Math.round(value);
}
export async function roomMetrics(
  tx: Tx,
  p: string,
  zone: string,
  currency: string,
  first: Temporal.PlainDate,
  last: Temporal.PlainDate,
  now: Date,
) {
  const nights = (a: Temporal.PlainDate, b: Temporal.PlainDate) => a.until(b).days;
  const today = day(now, zone);
  const rooms = await tx.room.findMany({
    where: { propertyId: p },
    select: { id: true, createdAt: true },
  });
  const stays = await tx.roomStay.findMany({
    where: {
      room: { propertyId: p },
      checkedInAt: {
        lt: new Date(Math.min(+now, last.add({ days: 1 }).toZonedDateTime(zone).epochMilliseconds)),
      },
      OR: [
        { checkedOutAt: null },
        { checkedOutAt: { gt: new Date(first.toZonedDateTime(zone).epochMilliseconds) } },
      ],
    },
    select: {
      roomId: true,
      checkedInAt: true,
      checkedOutAt: true,
      stayCharges: true,
      folioGroupId: true,
    },
  });
  const occupied = new Set<string>();
  let available = 0,
    revenue = 0,
    missing = 0;
  for (const room of rooms)
    available += Math.max(
      0,
      nights(
        Temporal.PlainDate.compare(day(room.createdAt, zone), first) > 0
          ? day(room.createdAt, zone)
          : first,
        last,
      ) + 1,
    );
  for (const stay of stays) {
    const checkin = day(stay.checkedInAt, zone);
    const end = stay.checkedOutAt ? day(stay.checkedOutAt, zone) : today.add({ days: 1 });
    const duration = Math.max(1, nights(checkin, end));
    const startIndex = Math.max(0, nights(checkin, first)),
      endIndex = Math.min(duration, nights(checkin, last) + 1);
    if (endIndex <= startIndex) continue;
    for (let i = startIndex; i < endIndex; i++)
      occupied.add(stay.roomId + '/' + checkin.add({ days: i }).toString());
    const charges = stay.stayCharges as { accommodation?: number; currency?: string } | null;
    if (
      stay.folioGroupId ||
      charges?.currency !== currency ||
      !Number.isSafeInteger(charges.accommodation) ||
      !stay.checkedOutAt
    ) {
      missing++;
      continue;
    }
    const amount = charges.accommodation!;
    revenue +=
      Math.round((amount * endIndex) / duration) - Math.round((amount * startIndex) / duration);
  }
  return roomRates(occupied.size, available, revenue, missing);
}
export function roomRates(sold: number, available: number, revenue: number, missing: number) {
  return {
    available,
    sold,
    missing,
    occupancy: available && sold <= available ? sold / available : null,
    revenue,
    adr: !missing && sold ? Math.round(revenue / sold) : null,
    revpar: !missing && available ? Math.round(revenue / available) : null,
  };
}
export async function metrics(
  tx: Tx,
  sites: Site[],
  scope: boolean,
  u: string,
  config: DirectorPolicy,
  start: Date,
  until: Date,
  filter: boolean,
  now = new Date(),
) {
  const {
    propertyId: p,
    property: { timeZone: zone, baseCurrency: currency },
  } = sites[0]!;
  const ids = sites.map((s) => s.id),
    has = (right: DirectorPolicy['grants'][number]) => config.grants.includes(right);
  const first = day(start, zone),
    last = day(new Date(Math.min(+now, +until - 1)), zone),
    end = new Date(Math.min(+until, +now));
  const q = { scope: 'hotel', timed: true, start, end, oversight: true, withCosts: has('finance') };
  const report = await summary(tx, sites, q);
  const priorStart = new Date(local(start, zone).subtract({ years: 1 }).epochMilliseconds),
    priorEnd = new Date(local(end, zone).subtract({ years: 1 }).epochMilliseconds);
  const prior =
    +priorEnd > +priorStart
      ? await summary(tx, sites, { ...q, start: priorStart, end: priorEnd })
      : null;
  const t = report.totals;
  const from = new Date(first.toString()),
    to = new Date(last.toString());
  const expenses = has('finance')
    ? await tx.expense.groupBy({
        by: ['categoryId'],
        where: {
          propertyId: p,
          status: 'approved',
          currency,
          incurredOn: { gte: from, lte: to },
          ...(!scope && { outletId: { in: ids } }),
        },
        _sum: { amountMinor: true },
      })
    : [];
  const categories = expenses.length
    ? await tx.expenseCategory.findMany({
        where: { propertyId: p, id: { in: expenses.map((e) => e.categoryId) } },
        select: { id: true, name: true },
      })
    : [];
  const spent = expenses.reduce((n, row) => n + (row._sum.amountMinor ?? 0), 0);
  const testOrders = new Set(
    has('ranking')
      ? (
          await tx.$queryRaw<
            { order_id: string }[]
          >`SELECT order_id FROM live_test_orders WHERE property_id=${p}`
        ).map((row) => row.order_id)
      : [],
  );
  const ranks = new Map<
    string,
    { id: string; name: string; orders: number; sales: number; due: number }
  >();
  const trend = new Map<string, number>();
  const group = first.until(last).days > 62 ? 'month' : first.equals(last) ? 'hour' : 'day';
  const bucket = (d: Date) =>
    local(d, zone)
      .toPlainDateTime()
      .toString()
      .slice(0, group === 'month' ? 7 : group === 'hour' ? 13 : 10);
  const startTime =
    group === 'month'
      ? first.with({ day: 1 }).toZonedDateTime(zone)
      : group === 'hour'
        ? local(start, zone).with({ minute: 0, second: 0, millisecond: 0 })
        : first.toZonedDateTime(zone);
  for (
    let date = startTime;
    date.epochMilliseconds < +end;
    date = date.add(
      group === 'month' ? { months: 1 } : group === 'hour' ? { hours: 1 } : { days: 1 },
    )
  )
    trend.set(bucket(new Date(date.epochMilliseconds)), 0);
  let cogs = 0,
    missing = 0,
    consumption = 0,
    consumptionMissing = 0;
  for (const b of report.bills) {
    if (
      ['voided', 'cancelled', 'expired'].includes(b.status.split(' · ')[1] ?? b.status) ||
      !b.lines
    )
      continue;
    const internal = b.method === 'owner_internal';
    for (const l of b.lines) {
      if (!countsAsItem(l.status)) continue;
      const price = l.unitCost;
      if (price == null) {
        if (internal) consumptionMissing += l.qty;
        else missing += l.qty;
      } else if (internal) consumption += price * l.qty;
      else cogs += price * l.qty;
    }
    if (internal) continue;
    const key = bucket(b.at);
    trend.set(key, (trend.get(key) ?? 0) + b.amount);
    if (b.ref && testOrders.has(b.ref)) continue;
    const counted = new Set<string>();
    for (const part of b.parts ?? [{ staffId: b.staff, staff: null, net: b.amount, due: b.due }]) {
      const id = part.staffId ?? '';
      const row = ranks.get(id) ?? {
        id,
        name: part.staff ?? 'Unassigned',
        orders: 0,
        sales: 0,
        due: 0,
      };
      if (!counted.has(id)) row.orders++;
      counted.add(id);
      row.sales += part.net;
      row.due += part.due;
      ranks.set(id, row);
    }
  }
  if (has('ranking')) {
    // Retain historical/unassigned sales even if the original identity has since gone.
    const people = await tx.user.findMany({
      where: { id: { in: [...ranks.keys()].filter(Boolean) } },
      select: {
        id: true,
        name: true,
        isTestAccount: true,
        roleAssignments: { where: { role: 'group_admin' }, select: { id: true }, take: 1 },
      },
    });
    for (const person of people) {
      if (person.isTestAccount || person.roleAssignments.length) ranks.delete(person.id);
      else ranks.get(person.id)!.name = person.name;
    }
  }
  const balances = has('inventory')
    ? await tx.stockBalance.findMany({
        where: { propertyId: p, ...(!scope && { locationKey: { in: ids } }) },
        select: {
          locationKey: true,
          onHand: true,
          menuItem: { select: { baseNameI18n: true, costPriceMinor: true, stockUnit: true } },
          movements: {
            where: { kind: 'waste', createdAt: { gte: start, lt: end } },
            select: { quantity: true },
          },
        },
      })
    : [];
  const stock = balances.map((b) => {
    const waste = b.movements.reduce((n, m) => n + Math.abs(m.quantity), 0);
    return {
      name: (b.menuItem.baseNameI18n as { en?: string }).en ?? 'Item',
      location:
        (sites.find((o) => o.id === b.locationKey)?.nameI18n as { en?: string } | undefined)?.en ??
        b.locationKey,
      units: b.onHand,
      unit: b.menuItem.stockUnit,
      value: cost(b.menuItem.costPriceMinor, b.onHand),
      waste,
      wasteCost: cost(b.menuItem.costPriceMinor, waste),
    };
  });
  const flagged = has('exceptions')
    ? report.bills.flatMap((b) => {
        const reasons = flags(b);
        return b.ref && reasons.length
          ? [{ id: b.ref, number: b.number, outlet: b.outlet, amount: b.amount, reasons }]
          : [];
      })
    : [];
  const reviews = flagged.length
    ? await tx.$queryRaw<
        { id: string; revision: number; result: string; note: string; reviewed: Date; by: string }[]
      >`select distinct on (r.order_id) r.order_id as id,r.revision,r.result,r.note,r.reviewed,a.name as by from director_reviews r join users a on a.id=r.actor where property_id=${p} and order_id=any(${flagged.map((f) => f.id)}::text[]) order by r.order_id,r.revision desc`
    : [];
  const cases = new Map(reviews.map((r) => [r.id, r]));
  const statement = has('statement')
    ? await tx.$queryRaw<
        {
          id: string;
          revision: number;
          amount: number;
          created: Date;
          state: string;
          purpose: string;
          outlet: string;
          creator: string;
          lines: { name: string; qty: number }[];
          number: string | null;
          decision: boolean;
          within: boolean;
        }[]
      >`
 select r.id,r.revision,r.amount,r.created,case when o.status in ('cancelled','voided','expired') then 'cancelled' else r.state end as state,r.snapshot->>'purpose' purpose,r.snapshot->>'outlet' outlet,r.snapshot->>'creatorName' creator,r.snapshot->'lines' as lines,o.number,
 (not exists(select 1 from owner_order_policy op where op.property_id=${p} and (${u}=any(op.disabled_accounts) or ${u}=any(op.removed_accounts))) and r.creator<>${u} and r.state in ('requested','released') and coalesce(o.status,'') not in ('cancelled','voided','expired','refunded')) decision,(r.created>=${start} and r.created<${end}) as within
 from active_owner_orders r left join active_orders o on o.id=r.order_id and o."propertyId"=${p} where r.property_id=${p} and r.outlet_id=any(${ids}::text[]) and r.beneficiary=${u} and ((r.created>=${start} and r.created<${end}) or r.state in ('requested','released')) order by r.created desc`
    : [];
  return {
    grants: config.grants,
    group,
    trend: [...trend].map(([date, sales]) => ({ date, sales })),
    sales: t.sales,
    previous: prior?.totals ?? null,
    priorStart,
    priorEnd,
    target:
      !filter && config.target
        ? targetForRange(first, day(new Date(+until - 1), zone), config.target)
        : null,
    finance: has('finance')
      ? {
          spent,
          cogs,
          missing,
          consumption,
          consumptionMissing,
          vat: t.vat,
          revenue: t.sales - t.vat,
          profit: missing ? null : t.sales - t.vat - spent - cogs,
          expenses: expenses.map((e) => ({
            name: categories.find((c) => c.id === e.categoryId)?.name ?? 'Other',
            value: e._sum.amountMinor ?? 0,
          })),
        }
      : null,
    ranks: has('ranking') ? [...ranks.values()].sort((a, b) => b.sales - a.sales) : [],
    rooms:
      scope && has('rooms') ? await roomMetrics(tx, p, zone, currency, first, last, now) : null,
    stock,
    exceptions: flagged.map((f) => ({ ...f, review: cases.get(f.id) ?? null })),
    statement,
    totals: t,
  };
}
