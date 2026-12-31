import { days, dayOffset, requireThat, current, type Ctx } from './model.js';
import { rule } from './registration-gate.js';
import type { Booking } from './booking-lifecycle.js';

type Kind =
  | 'advance'
  | 'import'
  | 'refund'
  | 'allocate'
  | 'release'
  | 'lodging'
  | 'reverse'
  | 'settle'
  | 'extra';
type Entry = {
  id: string;
  parent: string | null;
  kind: Kind;
  day: string;
  amount: number;
  source: string;
  currency: string;
};
export async function entries(c: Ctx, b: string) {
  const rows = await c.tx.$queryRaw<
    Entry[]
  >`select id::text,parent::text,kind,service_day::text as "day",amount::int,source,currency from folio_entries where property_id=${c.p} and booking=${b} order by id`;
  requireThat(
    rows.every((e) => e.currency === c.currency),
    'Reconcile the folio currency before continuing.',
  );
  return rows;
}
export async function append(
  c: Pick<Ctx, 'p' | 'tx' | 'today' | 'currency' | 'who'>,
  b: string,
  kind: Kind,
  n: number,
  source: string,
  day = c.today,
  parent?: string,
) {
  const stay = ['advance', 'import', 'refund'].includes(kind) ? null : b;
  requireThat(
    Number.isSafeInteger(n) && n !== 0 && Math.abs(n) <= 2147483647,
    'Check the folio amount.',
  );
  const [row] = await c.tx.$queryRaw<
    { id: string }[]
  >`insert into folio_entries(property_id,booking,kind,amount,currency,source,actor,service_day,parent,stay)
 values(${c.p},${b},${kind},${n},${c.currency},${source},${c.who},${day}::date,${parent ?? null}::bigint,${stay}) on conflict do nothing returning id::text`;
  current(row);
  return row.id;
}
export function advances(rows: Entry[]) {
  const credits = rows
    .filter((e) => e.kind === 'advance' || e.kind === 'import')
    .map((e) => {
      const available =
        e.amount +
        rows
          .filter((a) => a.kind === 'refund' && a.parent === e.id)
          .reduce((n, a) => n + a.amount, 0);
      return {
        ...e,
        available,
        allocated: rows.some((a) => a.kind === 'allocate' && a.parent === e.id),
      };
    });
  const verified = credits.reduce((n, e) => n + e.available, 0);
  const applied = rows
    .filter((e) => e.kind === 'allocate' || e.kind === 'release')
    .reduce((n, e) => n + e.amount, 0);
  return { credits, verified, applied };
}
export async function allocate(c: Ctx, b: string, paid: number, matching = false) {
  const { credits, verified, applied } = advances(await entries(c, b));
  requireThat(
    verified <= paid && (matching || !rule(c, 'advances').enabled || verified === paid),
    'Match the carried advance before proceeding.',
  );
  let total = applied;
  for (const e of credits)
    if (!e.allocated && e.available) {
      await append(c, b, 'allocate', e.available, 'apply/' + e.id, c.today, e.id);
      total += e.available;
    }
  current(total === verified);
}
export async function recordAdvance(c: Ctx, b: Booking, event: string, n: number, refund: boolean) {
  const { credits, verified } = advances(await entries(c, b.id));
  requireThat(
    verified <= Number(b.deposit) &&
      (!rule(c, 'advances').enabled || verified === Number(b.deposit)),
    'Match the carried advance before recording a new receipt or refund.',
  );
  if (!refund) await append(c, b.id, 'advance', n, event);
  else {
    let left = n;
    for (const e of credits) {
      const part = Math.min(left, e.available);
      if (!part) continue;
      const id = await append(c, b.id, 'refund', -part, event + '/' + e.id, c.today, e.id);
      if (e.allocated) await append(c, b.id, 'release', -part, 'release/' + id, c.today, id);
      left -= part;
    }
    // Pre-ledger balances never create a second cash posting.
    if (left) {
      const id = await append(c, b.id, 'import', left, 'opening/' + event);
      await append(c, b.id, 'refund', -left, event + '/' + id, c.today, id);
    }
  }
  if (b.state === 'In house') await allocate(c, b.id, Number(b.deposit) + (refund ? -n : n));
}
export function schedule(b: Booking) {
  const lines =
    b.price?.lines ??
    Array.from({ length: days(b.arrival, b.departure) }, (_, i) => ({
      date: dayOffset(b.arrival, i),
      total: b.nightly,
    }));
  requireThat(
    lines.length === days(b.arrival, b.departure) &&
      lines.every(
        (l, i) =>
          l.date === dayOffset(b.arrival, i) && Number.isSafeInteger(l.total) && l.total >= 0,
      ) &&
      lines.reduce((n, l) => n + l.total, 0) === b.total,
    'Reconcile the accepted nightly price first.',
  );
  return lines;
}
// Charge the agreed service dates, never the number of room segments.
// Only completed dates are eligible before settlement. Repricing corrects only posted days.
export async function lodging(
  c: Ctx,
  b: Booking,
  mode: 'run' | 'settle' | 'revise',
  through = c.today,
) {
  const rows = await entries(c, b.id);
  const reversed = new Set(rows.filter((e) => e.kind === 'reverse').map((e) => e.parent));
  const active = rows.filter((e) => e.kind === 'lodging' && !reversed.has(e.id));
  const lines = schedule(b);
  const desired = new Map(lines.map((a) => [a.date, a.total]));
  for (const a of active)
    if (desired.get(a.day) !== a.amount)
      await append(c, b.id, 'reverse', -a.amount, 'reverse/' + a.id, a.day, a.id);
  for (const { date, total } of lines) {
    const old = active.find((e) => e.day === date);
    if (
      !total ||
      old?.amount === total ||
      (!old && (mode === 'revise' || (mode === 'run' && (date >= c.today || date > through))))
    )
      continue;
    await append(c, b.id, 'lodging', total, 'night/' + b.id + '/' + date + '/' + b.revision, date);
  }
}
