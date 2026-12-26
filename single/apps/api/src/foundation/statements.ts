import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { type Tx, permit, requireThat, current, days, dayOffset } from './model.js';
import { ledgerNames } from './finance.js';
import { rolloutAccess } from './rollout-access.js';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const statementAction = z.strictObject({
  from: z.iso.date(),
  through: z.iso.date(),
  action: z.enum(['submit', 'approve', 'return']),
  version: z.string().regex(/^[0-9a-f]{64}$/),
  note: z.string().trim().min(5).max(300),
});
type Command = z.infer<typeof statementAction>;
type Pair = {
  debit: string;
  credit: string;
  opening: string;
  prior: string;
  movement: string;
  events: number;
  missing: number;
  key: string;
};
const liquid = new Set(['Cash', 'Petty cash', 'Bank']);
// Postings retain six decimal places of a minor unit. Round only displayed totals.
const unit = 1000000n;
const asMoney = (v: bigint) => {
  const n = ((v < 0n ? -v : v) + unit / 2n) / unit;
  return (n && v < 0n ? '-' : '') + String(n / 100n) + '.' + String(n % 100n).padStart(2, '0');
};
export function statements(pairs: Pair[], names: { account: string; category: string }[]) {
  const classes = new Map(names.map((a) => [a.account, a.category]));
  const accounts = new Map<
    string,
    { opening: bigint; prior: bigint; debit: bigint; credit: bigint }
  >();
  const flows = new Map<string, bigint>();
  const journal = new Map<string, bigint>();
  for (const p of pairs) {
    for (const dr of [true, false]) {
      const name = dr ? p.debit : p.credit;
      const a = accounts.get(name) ?? { opening: 0n, prior: 0n, debit: 0n, credit: 0n };
      a.opening += BigInt(p.opening) * (dr ? 1n : -1n);
      a.prior += BigInt(p.prior) * (dr ? 1n : -1n);
      a[dr ? 'debit' : 'credit'] += BigInt(p.movement);
      accounts.set(name, a);
    }
    if (liquid.has(p.debit) !== liquid.has(p.credit)) {
      const inflow = liquid.has(p.debit),
        other = inflow ? p.credit : p.debit;
      flows.set(other, (flows.get(other) ?? 0n) + BigInt(p.movement) * (inflow ? 1n : -1n));
    }
    if (p.debit === 'Guest receivables' || p.credit === 'Guest receivables') {
      const sale = p.debit === 'Guest receivables',
        other = sale ? p.credit : p.debit;
      journal.set(other, (journal.get(other) ?? 0n) + BigInt(p.movement) * (sale ? 1n : -1n));
    }
  }
  let debit = 0n,
    credit = 0n,
    assets = 0n,
    liabilities = 0n,
    equity = 0n,
    retained = 0n,
    openingCash = 0n,
    closingCash = 0n;
  let income = 0n,
    expense = 0n,
    priorIncome = 0n,
    priorExpense = 0n,
    cost = 0n;
  const trial = [...accounts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([account, a]) => {
      const category = classes.get(account) ?? 'Unclassified',
        change = a.debit - a.credit,
        close = a.opening + change;
      debit += a.debit;
      credit += a.credit;
      if (liquid.has(account)) {
        openingCash += a.opening;
        closingCash += close;
      }
      if (category === 'Asset') assets += close;
      if (category === 'Liability') liabilities -= close;
      if (category === 'Equity') equity -= close;
      if (category === 'Income') {
        income -= change;
        priorIncome -= a.prior;
        retained -= a.opening;
      }
      if (category === 'Expense') {
        expense += change;
        priorExpense += a.prior;
        retained -= a.opening;
      }
      if (account === 'Cost of sales') cost += change;
      const sign = ['Liability', 'Equity', 'Income'].includes(category) ? -1n : 1n;
      return {
        account,
        category,
        opening: asMoney(a.opening),
        debit: asMoney(a.debit),
        credit: asMoney(a.credit),
        closing: asMoney(close),
        position: asMoney(close * sign),
        period: asMoney(change * sign),
        prior: asMoney(a.prior * sign),
      };
    });
  const result = income - expense,
    variance = assets - liabilities - equity - retained - result;
  const flow = [...flows.values()].reduce((s, n) => s + n, 0n);
  const lines = (map: Map<string, bigint>) =>
    [...map].filter(([, v]) => v !== 0n).map(([account, n]) => ({ account, value: asMoney(n) }));
  return {
    trial,
    flows: lines(flows),
    receivables: lines(journal),
    balanced: debit === credit && variance === 0n && closingCash === openingCash + flow,
    debit: asMoney(debit),
    credit: asMoney(credit),
    income: asMoney(income),
    expense: asMoney(expense),
    cost: asMoney(cost),
    gross: asMoney(income - cost),
    result: asMoney(result),
    previous: asMoney(priorIncome - priorExpense),
    assets: asMoney(assets),
    liabilities: asMoney(liabilities),
    equity: asMoney(equity),
    retained: asMoney(retained),
    netEquity: asMoney(equity + retained + result),
    variance: asMoney(variance),
    openingCash: asMoney(openingCash),
    flow: asMoney(flow),
    closingCash: asMoney(closingCash),
  };
}

export async function financialReview(
  tx: Tx,
  p: string,
  user: StaffUserData,
  start?: string,
  end?: string,
  command?: Command,
) {
  const access = await rolloutAccess(tx, p, user);
  permit(access?.financial);
  const [hotel] = await tx.$queryRaw<
    { today: string; zone: string; currency: string; name: string }[]
  >`select (now() at time zone "timeZone")::date::text today,"timeZone" zone,"baseCurrency" currency,name from properties where id=${p} and status='active'`;
  permit(hotel);
  const { zone, currency, today } = hotel;
  const through = end ?? today,
    from = start ?? through.slice(0, 7) + '-01';
  requireThat(
    z.iso.date().safeParse(through).success &&
      z.iso.date().safeParse(from).success &&
      from >= '2000-01-01' &&
      through <= today &&
      from <= through &&
      days(from, through) < 366,
    'Choose up to 366 days through today.',
  );
  const previous = dayOffset(from, -days(from, through) - 1);
  const pairs = await tx.$queryRaw<Pair[]>`
 with journal as (
 select e.*, (created at time zone ${zone})::date d from store_effective24 e
 where property_id=${p} and created<(${through}::date+1)::timestamp at time zone ${zone})
 select debit,credit,count(*) filter(where d>=${from}::date)::int events,count(*) filter(where amount is null)::int missing,
 coalesce(sum(amount*1000000) filter(where d<${from}::date),0)::numeric(50,0)::text opening,
 coalesce(sum(amount*1000000) filter(where d>=${previous}::date and d<${from}::date),0)::numeric(50,0)::text prior,
 coalesce(sum(amount*1000000) filter(where d>=${from}::date),0)::numeric(50,0)::text movement,
 encode(sha256(convert_to(string_agg(to_jsonb(journal)::text,',' order by event),'UTF8')),'hex') key
 from journal group by debit,credit order by debit,credit`;
  const book = statements(pairs, await ledgerNames(tx, p));
  // Placed orders are a separate cohort. Current due on those orders includes later settlements.
  const [billing] = await tx.$queryRaw<
    {
      orders: number;
      sales: string;
      due: string;
      vat: string;
      pending: string;
      open: number;
      issues: number;
      key: string;
      exceptions: { number: string; status: string; due: string; issues: string[] }[];
    }[]
  >`
 with bills as (select c.*,o.status,o.status not in ('delivered','completed','completed_with_comp') pending
 from order_financial_checks c join active_orders o on o.id=c.id
 where c."propertyId"=${p} and not c."isSynthetic" and c.currency=${currency}
 and (c."placedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date)
 select count(*)::int orders,coalesce(sum(net_total),0)::text sales,coalesce(sum(net_tax),0)::text vat,coalesce(sum(due),0)::text due,
 count(*) filter(where pending)::int open,coalesce(sum(net_total) filter(where pending),0)::text pending,
 count(*) filter(where cardinality(issues)>0)::int issues,
 encode(sha256(convert_to(string_agg(to_jsonb(bills)::text,',' order by id),'UTF8')),'hex') key,
 coalesce((select jsonb_agg(x) from (select number,status,due::text,issues from bills where due>0 or pending or cardinality(issues)>0 order by cardinality(issues) desc,due desc,number limit 100)x),'[]') exceptions from bills`;
  const [bank] = await tx.$queryRaw<
    {
      captures: number;
      net: string;
      unmatched: number;
      key: string;
      outstanding: string;
      exceptions: { number: string; method: string; reference: string; balance: string }[];
    }[]
  >`
 with payments_due as (
 select t.id,o.number,t.method,t.status,coalesce(t."providerTransactionId",t."providerRef",t.id) reference,
 t."amountMinor"-coalesce(t."refundedAmountMinor",0) net,
 case when exists(select from store_reconciled23 r where r.property_id=${p} and r.payment=t.id)
 or exists(select from settlement_lines l where l."paymentId"=t.id and l."outletId"=o."outletId" and l."amountMinor"=t."amountMinor"-coalesce(t."refundedAmountMinor",0) and l.currency=t.currency)
 then 0 else t."amountMinor"-coalesce(t."refundedAmountMinor",0)-coalesce((select sum(amount) from store_settlements24 s where s.payment=t.id and s.property_id=${p}),0) end balance
 from payments t join active_orders o on o.id=t."orderId" where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal'
 and t.currency=${currency} and t.status in ('captured','refunded','refund_pending','refund_unknown','refund_initiating')
 and (coalesce(t."capturedAt",t."createdAt") at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date),
 exceptions as (select * from payments_due where balance<>0 or status like 'refund_%')
 select count(*)::int captures,coalesce(sum(net),0)::text net,(select count(*)::int from exceptions) unmatched,
 encode(sha256(convert_to(string_agg(to_jsonb(payments_due)::text,',' order by id),'UTF8')),'hex') key,
 (select coalesce(sum(abs(balance)),0)::text from exceptions) outstanding,
 coalesce((select jsonb_agg(x) from (select number,method,reference,balance::text from exceptions order by abs(balance) desc,id limit 100)x),'[]') exceptions from payments_due`;
  const merged = await tx.$queryRaw<
    {
      id: string;
      reference: string;
      source: string;
      total: number;
      count: number;
      orders: string;
      available: boolean;
    }[]
  >`
    select a."targetId" id,a.r->>'reference' reference,a.r->>'outletId' source,
      (a.r->>'totalMinor')::bigint::float8 total,count(*)::int count,string_agg(l->>'number',', ' order by l->>'number') orders,
      bool_and(coalesce(t.status='captured' and coalesce(t."refundedAmountMinor",0)=0 and t.method=a.r->>'method'
        and not exists(select from store_reconciled23 where payment=t.id)
        and not exists(select from store_settlements24 where payment=t.id)
        and not exists(select from settlement_lines where "paymentId"=t.id),false)) available
    from (select "targetId",after->'receipt' r from audit_logs where "propertyId"=${p} and action='payment.merged'
      and ("createdAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date) a
    cross join lateral jsonb_array_elements(a.r->'lines') l left join payments t on t.id=l->>'allocation'
    where a.r->>'method'<>'cash_on_delivery'
    group by a."targetId",a.r order by 1`;
  const [checks] = await tx.$queryRaw<
    {
      opening: boolean;
      drift: number;
      foreign: number;
      costs: number;
      expense: number;
      tills: number;
      days: number;
      duplicates: number;
      proof: string;
    }[]
  >`
 select exists(select from store_effective24 where property_id=${p} and event like 'opening28/%' and amount>0 and (created at time zone ${zone})::date<=${through}::date) opening,
 (select count(*)::int from hotel_close_drift where property_id=${p}) drift,
 (select count(*)::int from active_orders o where o."propertyId"=${p} and not o."isSynthetic" and o.currency<>${currency} and o."paymentMethod"<>'owner_internal' and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date<=${through}::date) as foreign,
 (select count(*)::int from menu_items where "propertyId"=${p} and "isActive" and coalesce("costPriceMinor",0)<=0) costs,
 (select count(*)::int from expenses e where e."propertyId"=${p} and e."incurredOn"<=${through}::date and
 (e.status='submitted' or (e.status='approved' and not exists(select from store_finance f where f.expense=e.id)
 and not exists(select from store_effective24 s where s.property_id=${p} and s.event='expense/'||e.id)))) expense,
 (select count(*)::int from till_shifts t join business_days b on b.id=t."businessDayId" where b."propertyId"=${p} and b."businessDate" between ${from}::date and ${through}::date and (t."closedAt" is null or t."countedMinor" is distinct from t."expectedMinor" or t."countedMinor" is null)) tills,
 (select count(*)::int from business_days where "propertyId"=${p} and "businessDate" between ${from}::date and ${through}::date and (status<>'closed' or coalesce("varianceMinor",0)<>0)) days,
 (select count(*)::int from (select event from store_effective24 where property_id=${p} and (created at time zone ${zone})::date<=${through}::date group by event having count(*)>1)x) duplicates,
 (select encode(sha256(convert_to(string_agg(to_jsonb(b)::text,',' order by id),'UTF8')),'hex') from business_days b where "propertyId"=${p} and "businessDate" between ${from}::date and ${through}::date) proof`;
  const entries = pairs.reduce((s, x) => s + x.events, 0),
    missing = pairs.reduce((s, x) => s + x.missing, 0);
  const issues = [
    ['Journal has no activity', entries ? 0 : 1],
    ['Trial or statement difference', book.balanced ? 0 : 1],
    ['Duplicate journal events', checks.duplicates],
    ['Unclassified accounts', book.trial.filter((a) => a.category === 'Unclassified').length],
    ['Opening journal missing', checks.opening ? 0 : 1],
    ['Missing journal costs', missing],
    ['Products without a positive cost', checks.costs],
    ['Closed period changes', checks.drift],
    ['Foreign currency orders', checks.foreign],
    ['Expenses awaiting posting', checks.expense],
    ['Open or discrepant tills', checks.tills],
    ['Open or discrepant business days', checks.days],
    ['Order calculation issues', billing.issues],
    ['Orders awaiting fulfilment', billing.open],
    ['Unmatched or disputed payment allocations', bank.unmatched],
  ] as const;
  const blockers = issues.filter(([, n]) => n > 0);
  const key = hash([p, zone, currency, from, through, pairs, book, billing, bank, merged, checks]);
  const period = from + '/' + through;
  const history = await tx.$queryRaw<
    {
      name: string;
      author: string;
      at: Date;
      data: { key: string; action: string; note: string; preparer: string };
      valid: boolean;
    }[]
  >`
 select u.name,h.author,h.updated as at,h.data,exists(select from role_assignments a join users v on v.id=a."userId"
 left join oversight_access oa on oa.property_id=a."propertyId" and oa.user_id=v.id
 where a."propertyId"=${p} and a."outletId" is null and coalesce(a.scope,'')<>'unassigned'
 and v.status='active' and not v."isTestAccount" and v.id=h.author
 and (a.role in ('group_admin','property_admin') or (a.role='accountant' and h.data->>'action'='submit') or (a.role='manager' and h.data->>'action'='approve' and coalesce(v."jobTitle",'') not ilike '%supervisor%' and coalesce(oa.settings->>'profile','')<>'supervisor'))
 and not exists(select from role_assignments d where d."userId"=v.id and d.role='director')) valid
 from hotel_controls h join users u on u.id=h.author where h.property_id=${p} and h.kind='Statement' and h.data->>'period'=${period} order by h.updated desc,h.id desc`;
  const last = history[0],
    submitted = last?.data.action === 'approve' ? history[1] : last;
  const fresh =
    last?.data.key === key &&
    last.valid &&
    submitted?.valid &&
    submitted.data.key === key &&
    submitted.data.action === 'submit' &&
    (last.data.action !== 'approve' ||
      (last.author !== submitted.author && last.data.preparer === submitted.author));
  const status = !last
    ? 'Draft'
    : last.data.action === 'return'
      ? 'Returned'
      : !fresh
        ? 'Changed'
        : last.data.action === 'approve'
          ? 'Approved'
          : 'Submitted';
  const canSubmit =
    access.accounts && status !== 'Approved' && status !== 'Submitted' && entries > 0;
  const canReview = access.manage && status === 'Submitted' && last.author !== user.id;
  const version = hash([key, history, status]);
  if (command) {
    current(version === command.version && command.from === from && command.through === through);
    permit(command.action === 'submit' ? canSubmit : canReview);
    requireThat(
      command.action !== 'approve' || !blockers.length,
      'Resolve outstanding controls and resubmit before approval.',
    );
    const id = randomUUID(),
      data = {
        action: command.action,
        period,
        key,
        note: command.note,
        preparer: command.action === 'submit' ? user.id : last.author,
        blockers,
      };
    await tx.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author) values(${p},${id},'Statement',${id},${JSON.stringify(data)}::jsonb,${user.id})`;
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: user.id,
        actorType: 'staff',
        action: 'statement.' + command.action,
        targetType: 'statement',
        targetId: id,
        after: data,
      },
    });
  }
  return {
    hotel,
    from,
    through,
    previous,
    book,
    merged,
    billing,
    bank,
    entries,
    blockers,
    status,
    canSubmit,
    canReview,
    version,
    history: history.map((h) => ({
      name: h.name,
      at: h.at,
      action: h.data.action,
      note: h.data.note,
    })),
  };
}
