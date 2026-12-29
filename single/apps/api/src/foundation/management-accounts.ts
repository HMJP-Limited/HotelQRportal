import {
  type Control,
  type Ctx,
  type Data,
  type Tx,
  amount,
  requireThat,
  lookup,
  save,
  dayOffset,
} from './model.js';
import { money } from './pay-engine.js';

type Book = { tx: Tx; p: string; zone: string; controls: Control[] };
type Account = { account: string; category: string };
const normal = (v: number) => (v < 0 ? '-' + money(-v) : money(v));
export const monthEnds = (year: string) =>
  Array.from({ length: 12 }, (_, n) =>
    new Date(Date.UTC(+year, n + 1, 0)).toISOString().slice(0, 10),
  );
export function invoices(controls: Control[], day: string) {
  return controls
    .filter((x) => x.kind === 'TradeBill' && x.data.issued <= day)
    .map(({ data: v, code }) => {
      const paid = controls
        .filter((t) => t.kind === 'ApplyBill' && t.data.invoice === code && t.data.applied <= day)
        .reduce((s, t) => s + amount(t.data.total), 0);
      const outstanding = amount(v.total) - paid;
      return {
        code,
        party: v.party,
        side: v.side,
        due: v.day,
        face: v.total,
        paid: money(paid),
        outstanding: money(outstanding),
        status: !outstanding ? 'Settled' : v.day < day ? 'Overdue' : 'Scheduled',
      };
    });
}
export async function managementBook(c: Book, day: string, names: Account[]) {
  const { tx, p, zone } = c;
  const bills = invoices(c.controls, day);
  const data = await tx.$queryRaw<
    { location: string; debit: string; credit: string; n: string }[]
  >`select location,debit,credit,round(sum(amount))::text n from store_effective24 where property_id=${p} and (created at time zone ${zone})::date between date_trunc('month',${day}::date)::date and ${day}::date and amount is not null group by location,debit,credit`;
  const [cash] = await tx.$queryRaw<
    { total: string }[]
  >`select round(coalesce(sum((case when debit in ('Bank','Cash','Petty cash') then amount else 0 end)-(case when credit in ('Bank','Cash','Petty cash') then amount else 0 end)),0))::text total from store_effective24 where property_id=${p} and (created at time zone ${zone})::date<=${day}::date`;
  const future = c.controls.filter((x) => x.kind === 'CashPlan' && x.data.day > day);
  const plan = [7, 30, 90].map((n) => {
    const end = dayOffset(day, n);
    const net = bills
      .filter((b) => b.due <= end)
      .reduce((s, b) => s + (b.side === 'Payable' ? -1 : 1) * amount(b.outstanding), 0);
    const extra = future
      .filter((x) => x.data.day <= end)
      .reduce((s, x) => s + (x.data.side === 'Payable' ? -1 : 1) * amount(x.data.total), 0);
    return {
      through: end,
      opening: normal(+cash.total),
      invoices: normal(net),
      other: normal(extra),
      projected: normal(+cash.total + net + extra),
    };
  });
  const types = new Map(names.map((n) => [n.account, n.category]));
  const units = new Set([
    ...data.map((d) => d.location),
    ...c.controls.filter((x) => x.kind === 'OperatingBudget').map((x) => x.data.location),
  ]);
  const locations = await tx.outlet.findMany({
    where: { propertyId: p },
    select: { id: true, nameI18n: true },
  });
  const profit = [...units].map((location) => {
    let income = 0,
      cost = 0;
    for (const row of data.filter((x) => x.location === location)) {
      for (const [key, n] of [
        [row.debit, +row.n],
        [row.credit, -row.n],
      ] as const) {
        if (types.get(key) === 'Income') income -= n;
        if (types.get(key) === 'Expense') cost += n;
      }
    }
    const budget = lookup(c, 'OperatingBudget', location + '/' + day.slice(0, 7))?.data.total;
    return {
      department: (locations.find((l) => l.id === location)?.nameI18n as Data)?.en ?? location,
      revenue: normal(income),
      expenses: normal(cost),
      result: normal(income - cost),
      budget: budget ?? '—',
      remaining: budget ? normal(amount(budget) - cost) : '—',
    };
  });
  return { bills, plan, profit };
}

export async function manage(c: Ctx, k: string, v: Data, id: string, names: Account[]) {
  const { p, tx, today } = c;
  if (v.location)
    requireThat(
      v.location === 'shared' ||
        (await tx.outlet.findFirst({ where: { id: v.location, propertyId: p } })),
      'Unknown location',
    );
  if (v.total) requireThat(amount(v.total) > 0, 'Enter a positive amount');
  if (k === 'OperatingBudget') return save(c, k, v.location + '/' + v.day.slice(0, 7), v, id);
  if (k === 'CashPlan') {
    requireThat(v.day > today && !lookup(c, k, v.code), 'Choose a future day and unused code');
    return save(c, k, v.code, v, id);
  }
  if (k === 'TradeBill') {
    requireThat(
      !lookup(c, k, v.code) &&
        v.day >= today &&
        !c.controls.some(
          (t) => t.kind === k && t.data.party === v.party && t.data.reference === v.reference,
        ),
      'Verify due date and duplicate invoice',
    );
    const payable = v.side === 'Payable';
    requireThat(
      names.some((n) => n.account === v.ledger && n.category === (payable ? 'Expense' : 'Income')),
      'Use an expense for purchases or an income account for sales',
    );
    await post(
      tx,
      p,
      id,
      v.location,
      v.reference,
      payable ? v.ledger : 'Company receivables',
      payable ? 'Trade payables' : v.ledger,
      amount(v.total),
    );
    return save(c, k, v.code, { ...v, issued: today }, id);
  }
  if (k === 'ApplyBill') {
    const bill = invoices(c.controls, today).find((b) => b.code === v.invoice);
    requireThat(
      bill &&
        amount(bill.outstanding) >= amount(v.total) &&
        !c.controls.some((t) => t.kind === k && t.data.reference === v.reference),
      'Check remaining balance and receipt reference',
    );
    const payable = bill.side === 'Payable';
    await post(
      tx,
      p,
      id,
      lookup(c, 'TradeBill', v.invoice)!.data.location,
      v.reference,
      payable ? 'Trade payables' : v.tender,
      payable ? v.tender : 'Company receivables',
      amount(v.total),
    );
    return save(c, k, id, { ...v, applied: today }, id);
  }
  if (k === 'AccrualPlan') {
    requireThat(
      v.start >= today &&
        v.start.endsWith('-01') &&
        v.end >= v.start &&
        v.end <= dayOffset(v.start, 730) &&
        !lookup(c, k, v.code),
      'Use a unique code and up to 24 months starting on the first',
    );
    requireThat(
      names.some((n) => n.account === v.ledger && n.category === 'Expense'),
      'Select an expense',
    );
    return save(c, k, v.code, v, id);
  }
  if (k === 'StopAccrual') {
    requireThat(
      lookup(c, 'AccrualPlan', v.code) && !lookup(c, k, v.code),
      'Select an active schedule',
    );
    return save(c, k, v.code, v, id);
  }
  throw Error('Unknown journal action');
}
async function post(
  tx: Tx,
  p: string,
  id: string,
  location: string,
  reference: string,
  debit: string,
  credit: string,
  n: number,
) {
  const closed = await tx.$queryRaw<
    unknown[]
  >`select from store_periods22 s join properties p on p.id=s.property_id where p.id=${p} and s.opened_by is null and through_day >=(now() at time zone p."timeZone")::date`;
  requireThat(!closed.length, 'Posting period closed');
  await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${location},${'management/' + id},${reference},${debit},${credit},${n})`;
}
export async function accrue(tx: Tx) {
  const plans = await tx.$queryRaw<
    { property_id: string; id: string; data: Data; period: string }[]
  >`select h.property_id,h.id,h.data,to_char(now() at time zone p."timeZone",'YYYY-MM') period from hotel_controls h join properties p on p.id=h.property_id where p.status='active' and h.kind='AccrualPlan' and (now() at time zone p."timeZone")::date::text between h.data->>'start' and h.data->>'end' and not exists(select from store_periods22 z where z.property_id=h.property_id and z.opened_by is null and z.through_day>=(now() at time zone p."timeZone")::date) and not exists(select from hotel_controls x where x.property_id=h.property_id and x.kind='StopAccrual' and x.code=h.code) and not exists(select from store_postings e where e.property_id=h.property_id and e.event='management/'||h.id||'/'||to_char(now() at time zone p."timeZone",'YYYY-MM')) order by h.property_id,h.id limit 10`;
  for (const r of plans) {
    const p = r.property_id;
    await tx.$queryRaw`select 1 from pg_advisory_xact_lock(hashtextextended(${'hotel-controls/' + p},0))`;
    const check = await tx.$queryRaw<
      unknown[]
    >`select from hotel_controls where property_id=${p} and kind='StopAccrual' and code=${r.data.code} union all select from store_postings where property_id=${p} and event=${'management/' + r.id + '/' + r.period}`;
    if (!check.length)
      await post(
        tx,
        p,
        r.id + '/' + r.period,
        r.data.location,
        r.data.reference,
        r.data.ledger,
        'Accrued expenses',
        amount(r.data.total),
      );
  }
}
