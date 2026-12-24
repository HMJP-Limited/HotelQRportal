import type { Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { countsAsItem, summary } from '../finance/pos-summary.js';

const dayMs = 86400000;
const local = (d: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(+d).toZonedDateTimeISO(zone);
type Site = Parameters<typeof summary>[1][number];
type Summary = Awaited<ReturnType<typeof summary>>;
type Point = {
  sales: number;
  orders: number;
  units: number;
  executive: number;
  executiveUnits: number;
  net: number;
  due: number;
};
const empty = (): Point => ({
  sales: 0,
  orders: 0,
  units: 0,
  executive: 0,
  executiveUnits: 0,
  net: 0,
  due: 0,
});

export function comparisonWindow(start: Date, until: Date, now: Date, zone: string, year: boolean) {
  const end = new Date(Math.min(+until, +now));
  const a = local(start, zone),
    b = local(until, zone);
  const months = (b.year - a.year) * 12 + b.month - a.month;
  const calendar =
    months > 0 && a.day === 1 && b.day === 1 && a.toPlainTime().equals(b.toPlainTime());
  const days = a.toPlainDate().until(b.toPlainDate()).days;
  const prior = year
    ? a.subtract({ years: 1 })
    : calendar
      ? a.subtract({ months })
      : days > 0 && a.toPlainTime().equals(b.toPlainTime())
        ? a.subtract({ days })
        : a.subtract({ milliseconds: +until - +start });
  const previousStart = new Date(prior.epochMilliseconds);
  // A window ending on leap day can otherwise collapse to zero in a non-leap year.
  const limit = year ? b.subtract({ years: 1 }).epochMilliseconds : +start;
  const priorLimit = limit <= +previousStart ? +previousStart + (+until - +start) : limit;
  const previousEnd = new Date(
    +end === +until ? priorLimit : Math.min(priorLimit, +previousStart + (+end - +start)),
  );
  return { start, end, previousStart, previousEnd };
}

function summarise(report: Summary, finance: boolean, bucket: (d: Date) => string) {
  const t = report.totals;
  const series = new Map<string, Point>();
  function point(at: Date) {
    const key = bucket(at);
    if (!series.has(key)) series.set(key, empty());
    return series.get(key)!;
  }
  const coverage = new Map<
    string,
    {
      name: string;
      units: number;
      missing: number;
      regularCost: number;
      executiveCost: number;
      lowest: number | null;
      highest: number | null;
    }
  >();
  const products = new Map<
    string,
    { name: string; units: number; executiveUnits: number; sales: number; executive: number }
  >();
  let orders = 0,
    units = 0,
    executiveOrders = 0,
    executiveUnits = 0,
    executive = 0,
    cancelled = 0,
    pending = 0,
    cogs = 0,
    missing = 0,
    execCost = 0,
    execMissing = 0;
  for (const b of report.bills) {
    if (!b.lines) continue; // Exclude requests which have never become orders.
    const internal = b.method === 'owner_internal';
    const state = internal ? b.status.split(' · ')[1] : b.status;
    if (['cancelled', 'expired', 'voided'].includes(state)) {
      if (!internal) cancelled++;
      continue;
    }
    const bin = point(b.at);
    if (internal) {
      executiveOrders++;
      executive += b.amount;
      bin.executive += b.amount;
    } else {
      orders++;
      bin.orders++;
      bin.sales += b.amount;
      bin.due += b.due;
      if (b.due > 0) pending++;
    }
    for (const l of b.lines) {
      if (!countsAsItem(l.status)) continue;
      const row = products.get(l.product) ?? {
        name: l.product,
        units: 0,
        executiveUnits: 0,
        sales: 0,
        executive: 0,
      };
      const cost = l.unitCost;
      if (finance) {
        const line = coverage.get(l.product) ?? {
          name: l.product,
          units: 0,
          missing: 0,
          regularCost: 0,
          executiveCost: 0,
          lowest: null,
          highest: null,
        };
        line.units += l.qty;
        if (cost == null) line.missing += l.qty;
        else {
          line.lowest = Math.min(line.lowest ?? cost, cost);
          line.highest = Math.max(line.highest ?? cost, cost);
          if (internal) line.executiveCost += cost * l.qty;
          else line.regularCost += cost * l.qty;
        }
        coverage.set(l.product, line);
      }
      if (internal) {
        executiveUnits += l.qty;
        bin.executiveUnits += l.qty;
        row.executiveUnits += l.qty;
        row.executive += l.amount;
        if (cost == null) execMissing += l.qty;
        else execCost += cost * l.qty;
      } else {
        units += l.qty;
        bin.units += l.qty;
        row.units += l.qty;
        row.sales += l.amount;
        if (cost == null) missing += l.qty;
        else cogs += cost * l.qty;
      }
      products.set(l.product, row);
    }
  }
  for (const receipt of report.receipts)
    if (receipt.method !== 'Room') point(receipt.at).net += receipt.amount;
  return {
    sales: t.sales,
    orders,
    units,
    executiveOrders,
    executiveUnits,
    executive,
    net: t.net,
    due: t.outstanding,
    pending,
    cancelled,
    credits: t.credits,
    vat: t.vat,
    service: t.service,
    average: orders ? Math.round(t.sales / orders) : null,
    finance: finance
      ? {
          coverage: [...coverage.values()].sort(
            (a, b) => b.missing - a.missing || a.name.localeCompare(b.name),
          ),
          gross: missing ? null : t.sales - t.vat - cogs,
          missing,
          cogs: missing ? null : cogs,
          execCost: execMissing ? null : execCost,
          execMissing,
        }
      : null,
    tender: {
      cash: t.cash,
      terminal: t.terminal,
      transfer: t.transfer,
      online: t.online,
      refunded: t.refunded,
      payout: t.payout,
      room: t.room,
    },
    products: [...products.values()].sort(
      (a, b) => b.units + b.executiveUnits - a.units - a.executiveUnits,
    ),
    points: Object.fromEntries(series),
  };
}

export async function outletComparison(
  tx: Prisma.TransactionClient,
  sites: Site[],
  start: Date,
  until: Date,
  year: boolean,
  finance: boolean,
  now = new Date(),
) {
  const { property, propertyId } = sites[0]!;
  const { timeZone: zone, baseCurrency: currency } = property;
  const window = comparisonWindow(start, until, now, zone, year);
  const { end, previousStart, previousEnd } = window;
  const duration = +end - +start;
  const interval = duration <= 2 * dayMs ? 'hour' : duration <= 93 * dayMs ? 'day' : 'month';
  const bucket = (d: Date) =>
    local(d, zone)
      .toPlainDateTime()
      .toString()
      .slice(0, interval === 'hour' ? 13 : interval === 'day' ? 10 : 7);
  let tick = local(start, zone).with({ minute: 0, second: 0, millisecond: 0 });
  if (interval !== 'hour') tick = tick.startOfDay();
  if (interval === 'month') tick = tick.with({ day: 1 });
  const ticks = new Set<string>();
  while (tick.epochMilliseconds < +end) {
    ticks.add(bucket(new Date(tick.epochMilliseconds)));
    tick = tick.add(
      interval === 'hour' ? { hours: 1 } : interval === 'day' ? { days: 1 } : { months: 1 },
    );
  }
  const outlets = [];
  // Scope each summary to one settlement destination. A consolidated order's
  // first outlet is not necessarily the outlet entitled to each line.
  for (const site of sites) {
    const options = { scope: 'outlet', oversight: true, withCosts: finance };
    const current = await summary(tx, [site], { ...options, start, end });
    const previous = await summary(tx, [site], {
      ...options,
      start: previousStart,
      end: previousEnd,
    });
    const { products, points, tender, ...prior } = summarise(previous, finance, bucket);
    outlets.push({
      id: site.id,
      name: current.outlet,
      current: summarise(current, finance, bucket),
      prior,
    });
  }
  return {
    ...window,
    asOf: now,
    zone,
    currency,
    interval,
    ticks: [...ticks],
    outlets: outlets.sort((a, b) => a.name.localeCompare(b.name)),
  };
}
