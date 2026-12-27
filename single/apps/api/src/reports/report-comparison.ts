import { Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import type { ReportSnapshot, ReportColumn } from '@hotelqr/contracts';
import { dateWindow } from './report-calendar.js';
import type { SnapshotInput } from './report-snapshot.js';
export function previousReportPeriod(from: string, to: string) {
  const first = Temporal.PlainDate.from(from),
    end = Temporal.PlainDate.from(to).add({ days: 1 });
  const months = first.until(end, { largestUnit: 'months' });
  const previous =
    first.day === 1 && end.day === 1 && months.days === 0
      ? first.subtract({ months: months.months })
      : first.subtract({ days: first.until(end).days });
  return { from: previous.toString(), to: first.subtract({ days: 1 }).toString() };
}
export async function withReportComparison(
  db: Prisma.TransactionClient,
  input: SnapshotInput,
  snapshot: ReportSnapshot,
) {
  if (!['management', 'operations', 'finance', 'payments', 'products'].includes(input.pack))
    return snapshot;
  const previous = previousReportPeriod(input.localFrom, input.localTo);
  const current = dateWindow(input.localFrom, input.localTo, input.timeZone),
    prior = dateWindow(previous.from, previous.to, input.timeZone);
  const scope = Prisma.sql`o."propertyId"=${input.propertyId} AND o."isSynthetic"=false AND o."paymentMethod"<>'owner_internal' ${input.outletIds.length ? Prisma.sql`AND o."outletId" IN (${Prisma.join(input.outletIds)})` : Prisma.empty}`;
  type Row = { metric: string; currency: string; value: string };
  const collect = async (window: typeof current): Promise<Row[]> => {
    if (input.pack === 'products')
      return db.$queryRaw<Row[]>(
        Prisma.sql`SELECT 'Completed product value' AS metric,o.currency,sum(i."linePriceMinor")::text AS value FROM order_items i JOIN active_orders o ON o.id=i."orderId" WHERE ${scope} AND o.status IN ('delivered','closed','partial_void') AND i.status NOT IN ('voided','cancelled','rejected','unavailable') AND o."deliveredAt">=${window.start} AND o."deliveredAt"<${window.end} GROUP BY o.currency`,
      );
    const rows = await db.$queryRaw<Row[]>(
      Prisma.sql`SELECT 'Orders placed' AS metric,'' AS currency,count(*)::text AS value FROM active_orders o WHERE ${scope} AND o."placedAt">=${window.start} AND o."placedAt"<${window.end} UNION ALL SELECT 'Orders completed','',count(*)::text FROM active_orders o WHERE ${scope} AND o.status IN ('delivered','closed','partial_void') AND o."deliveredAt">=${window.start} AND o."deliveredAt"<${window.end}`,
    );
    if (input.pack === 'operations') return rows;
    const money = await db.$queryRaw<Row[]>(
      Prisma.sql`SELECT 'Completed service value' AS metric,o.currency,sum(o.net_total)::text AS value FROM financial_orders o WHERE ${scope} AND o.status IN ('delivered','closed','partial_void') AND o."deliveredAt">=${window.start} AND o."deliveredAt"<${window.end} GROUP BY o.currency UNION ALL SELECT 'Captured payments',p.currency,sum(p."amountMinor")::text FROM payments p JOIN financial_orders o ON o.id=p."orderId" WHERE ${scope} AND p.status IN ('captured','refunded','partially_refunded','refund_initiating','refund_pending','refund_unknown') AND p."capturedAt">=${window.start} AND p."capturedAt"<${window.end} GROUP BY p.currency`,
    );
    return [...rows, ...money];
  };
  const [currentRows, previousRows] = await Promise.all([collect(current), collect(prior)]);
  const keys = new Set([...currentRows, ...previousRows].map((r) => `${r.metric}\0${r.currency}`));
  const rows = [...keys].map((key) => {
    const [metric, currency] = key.split('\0'),
      find = (records: Row[]) =>
        BigInt(records.find((r) => r.metric === metric && r.currency === currency)?.value ?? '0');
    const value = find(currentRows),
      before = find(previousRows),
      delta = value - before;
    const percent = before === 0n ? null : ((delta * 10000n) / before).toString();
    return {
      metric: metric + (currency ? ' (minor units)' : ''),
      currency: currency || null,
      current: value.toString(),
      previous: before.toString(),
      delta: delta.toString(),
      changePercent:
        percent === null
          ? null
          : `${BigInt(percent) < 0n ? '-' : ''}${(BigInt(percent) < 0n ? -BigInt(percent) : BigInt(percent)) / 100n}.${String((BigInt(percent) < 0n ? -BigInt(percent) : BigInt(percent)) % 100n).padStart(2, '0')}%`,
    };
  });
  const columns: ReportColumn[] = [
    { key: 'metric', label: 'Metric', type: 'text' },
    { key: 'currency', label: 'Currency', type: 'text' },
    { key: 'current', label: 'Current period', type: 'text' },
    { key: 'previous', label: 'Previous period', type: 'text' },
    { key: 'delta', label: 'Change', type: 'text' },
    { key: 'changePercent', label: 'Change percent', type: 'text' },
  ];
  snapshot.tables.push({
    id: 'period_comparison',
    title: 'Period comparison',
    columns,
    rows,
    note: `Current: ${input.localFrom} to ${input.localTo}. Previous: ${previous.from} to ${previous.to}. Both periods use recorded events and current states at this snapshot cutoff; this is not a comparison with a previously frozen report. A zero prior amount has no defined percentage change.`,
  });
  snapshot.definitions.push(
    'Comparisons use the previous calendar month/quarter/half/year for complete month-aligned periods; other ranges use the preceding equal number of local calendar days. Currency totals remain separate.',
  );
  return snapshot;
}
