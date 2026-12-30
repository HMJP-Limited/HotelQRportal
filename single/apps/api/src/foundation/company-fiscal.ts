import { randomUUID } from 'node:crypto';
import { type Ctx, type Data, lookup, requireThat, save, amount } from './model.js';
import { rule } from './registration-gate.js';
import { money } from './pay-engine.js';
import type { Booking } from './booking-lifecycle.js';

// Allocate only the accepted lodging components. Cumulative rounding gives the
// last slice any residual kobo and avoids applying room tax again to outlet sales.
export function component(value: number, part: number, total: number) {
  if (!total) return 0;
  return Number((BigInt(value) * BigInt(part) + BigInt(Math.floor(total / 2))) / BigInt(total));
}
async function issue(
  c: Ctx,
  booking: string,
  source: string,
  n: number,
  tax: number,
  fee: number,
  snapshot: object,
  original?: string,
) {
  const { p, tx } = c,
    policy = rule(c, 'fiscal');
  requireThat(
    policy.evidence && policy.effective <= c.today,
    'Publish effective company invoice rules first.',
  );
  const series = policy.prefix + '-' + (original ? 'CN' : 'IN') + '-' + c.today.slice(0, 4);
  const [seq] = await tx.$queryRaw<
    { n: string }[]
  >`insert into reception_series(property_id,series,n) values(${p},${series},1) on conflict(property_id,series) do update set n=reception_series.n+1 returning n::text`;
  const number = series + '-' + seq.n.padStart(6, '0');
  requireThat(
    !lookup(c, 'TradeBill', number),
    'Invoice number already used. Choose a dedicated series.',
  );
  const details = {
    ...snapshot,
    policy,
    revision: lookup(c, 'GuestPolicy', 'fiscal')?.revision,
    issued: c.today,
    actor: c.who,
    currency: c.currency,
  };
  await tx.$executeRaw`insert into reception_fiscal(property_id,number,source,booking,original,amount,tax,fee,snapshot) values(${p},${number},${source},${booking},${original ?? null},${n},${tax},${fee},${JSON.stringify(details)}::jsonb)`;
  await save(
    c,
    'FiscalStatus',
    number,
    {
      status: policy.track ? 'Pending' : 'Review not requested',
      reference: original ?? number,
      amount: money(n),
      tax: money(tax),
      fee: money(fee),
    },
    randomUUID(),
  );
  return number;
}
export async function issueInvoice(
  c: Ctx,
  b: Booking,
  id: string,
  service: string,
  n: number,
  offset: number,
  details: object,
) {
  const lines = b.price?.lines ?? [];
  const share = (key: 'tax' | 'fee') => {
    if (service !== 'lodging') return 0;
    const value = lines.reduce((v, l) => v + l[key], 0);
    return component(value, offset + n, b.total) - component(value, offset, b.total);
  };
  return issue(c, b.id, id, n, share('tax'), share('fee'), {
    ...details,
    service,
    tariff: b.price,
    bookingRef: b.reference,
    offset,
  });
}
export async function issueCredit(c: Ctx, v: Data, id: string) {
  const [original] = await c.tx.$queryRaw<
    { booking: string; amount: number; tax: number; fee: number }[]
  >`select booking,amount,tax,fee from reception_fiscal where property_id=${c.p} and number=${v.invoice} and original is null`;
  if (!original) return;
  const n = amount(v.total);
  const [row] = await c.tx.$queryRaw<
    { used: number }[]
  >`select coalesce(sum(amount),0)::int used from reception_fiscal where property_id=${c.p} and original=${v.invoice}`;
  const share = (value: number) =>
    component(value, row.used + n, original.amount) - component(value, row.used, original.amount);
  requireThat(n > 0 && row.used + n <= original.amount, 'Credit exceeds the invoiced amount.');
  return issue(
    c,
    original.booking,
    id,
    n,
    share(original.tax),
    share(original.fee),
    { reference: v.reference },
    v.invoice,
  );
}
