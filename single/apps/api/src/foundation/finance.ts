import { drawerCorrection } from './drawers.js';
import { manage, managementBook, monthEnds } from './management-accounts.js';
import { closedPeriodChanges } from './closed-period-changes.js';
import { closeBlocks } from './close-blocks.js';
import { tradingCalendar } from './trading-calendar.js';
import { createHash } from 'node:crypto';
import { builtins } from './accounts.js';
import {
  type Ctx,
  type Data,
  type Tx,
  type Control,
  amount,
  requireThat,
  save,
  lookup,
  dayOffset,
} from './model.js';

type Scope = { tx: Tx; p: string; zone: string; controls: Control[] };
type Row = {
  day: string;
  outlet: string;
  name: string;
  status: string;
  pending: number;
  unmatched: number;
  cash: string;
  terminal: string;
  transfer: string;
  other: string;
  variance: number;
  issues: number;
  fingerprint: string;
};
type Account = { account: string; balance: string; fingerprint: string };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function lock(tx: Tx, p: string) {
  await tx.$queryRaw`select 1 from pg_advisory_xact_lock(hashtextextended(${'hotel-controls/' + p},0))`;
}
// Calendar dates are property-local throughout, just like the combined journal.
// Orders store UTC without an offset. Interpret as UTC before converting to the hotel clock.
// Join the tender by event id. Never infer a payment from a fulfilled order.
export async function activity(c: Scope, end: string) {
  const { tx, p, zone } = c;
  const rows = await tx.$queryRaw<Row[]>`
 with dates as (select ${end}::date-i d from generate_series(0,6) i),
 ledger as (
 select e.*,(e.created at time zone ${zone})::date d,t.method,t.status,
 case when starts_with(e.event,'refund/') then -e.amount else e.amount end n,
 case when t.id is null then false else not (
 exists(select from store_reconciled23 r where r.property_id=${p} and r.payment=t.id)
 or exists(select from settlement_lines l where l."paymentId"=t.id and l."outletId"=e.location and l."amountMinor"=t."amountMinor"-coalesce(t."refundedAmountMinor",0) and l.currency=t.currency)
 or (select sum(amount) from store_settlements24 s where s.payment=t.id and s.property_id=${p}) is not distinct from (t."amountMinor"-coalesce(t."refundedAmountMinor",0))::bigint) end unmatched
 from store_effective24 e left join payments t on t.id=split_part(e.event,'/',2) and split_part(e.event,'/',1) in ('payment','refund')
 where e.property_id=${p} and (e.created at time zone ${zone})::date between ${end}::date-6 and ${end}::date
 ), totals as (
 select location,d, count(*) filter(where unmatched)::int unmatched,
 count(*) filter(where amount is null or status like 'refund_%')::int issues,
 coalesce(sum(case when starts_with(event,'cash/') then amount when starts_with(event,'payout/') then -amount else 0 end),0)::text cash,
 coalesce(sum(n) filter(where method='manual_pos'),0)::text terminal,
 coalesce(sum(n) filter(where method='manual_transfer'),0)::text transfer,
 coalesce(sum(n) filter(where method not in ('manual_pos','manual_transfer')),0)::text other,
 encode(sha256(convert_to(string_agg(to_jsonb(ledger)::text,',' order by event),'UTF8')),'hex') fingerprint
 from ledger group by location,d),
 open_orders as (
 select "outletId" outlet,("placedAt" at time zone 'UTC' at time zone ${zone})::date d,count(*)::int n
 from active_orders where "propertyId"=${p} and not "isSynthetic" and "paymentMethod"<>'owner_internal' and status not in ('completed','delivered','completed_with_comp','cancelled','voided','cart_pending')
 group by 1,2)
 select d.d::text as day,o.id outlet,coalesce(o."nameI18n"->>'en',o.id) name,coalesce(b.status,'Missing') status,
 coalesce(r.n,0) pending,coalesce(t.unmatched,0) unmatched,coalesce(t.issues,0) issues,
 coalesce(t.cash,'0') cash,coalesce(t.terminal,'0') terminal,coalesce(t.transfer,'0') transfer,coalesce(t.other,'0') other,
 (abs(coalesce(b."varianceMinor",0)::bigint)+coalesce((select sum(case when s."closedAt" is null or s."countedMinor" is null or s."expectedMinor" is null then 1 else abs(s."countedMinor"-s."expectedMinor") end) from till_shifts s where s."businessDayId"=b.id),0))::float8 variance,coalesce(t.fingerprint,'') fingerprint
 from dates d cross join outlets o
 left join business_days b on b."outletId"=o.id and b."businessDate"=d.d and b."propertyId"=${p}
 left join totals t on t.location=o.id and t.d=d.d
 left join open_orders r on r.outlet=o.id and r.d=d.d
 where o."propertyId"=${p} and (o.status='active' or b.id is not null or t.location is not null or r.n>0)
 order by d.d,o.id`;
  // A no-trade decision is valid only while the outlet still has no activity.
  if (rows.some((r) => r.status === 'Missing')) {
    const verified = new Set(
      (await tradingCalendar(tx, p, zone, dayOffset(end, -6), end))
        .filter((d) => d.verified)
        .map((d) => d.outlet + '/' + d.day),
    );
    for (const row of rows)
      if (row.status === 'Missing' && verified.has(row.outlet + '/' + row.day)) {
        row.status = 'No trading';
        row.fingerprint = 'verified-no-trading';
      }
  }
  const holds = await closeBlocks(tx, p, zone, dayOffset(end, -6), end);
  for (const row of rows)
    row.issues += holds.filter((h) => h.day === row.day && h.outlet === row.outlet).length;
  return Array.from({ length: 7 }, (_, i) => {
    const day = dayOffset(end, i - 6),
      outlets = rows.filter((r) => r.day === day);
    const clear =
      outlets.length > 0 &&
      !holds.some((h) => h.day === day) &&
      !c.controls.some(
        (x) => x.kind === 'CloseIssue' && x.data.day === day && x.data.state === 'Open',
      ) &&
      outlets.every(
        (r) =>
          ['closed', 'No trading'].includes(r.status) &&
          !r.unmatched &&
          !r.pending &&
          !r.variance &&
          !r.issues,
      );
    const key = digest(outlets);
    return {
      day,
      outlets,
      clear,
      key,
      signed:
        clear && c.controls.some((x) => x.kind === 'Daily' && x.code === day && x.data.key === key),
    };
  });
}
async function balances(c: Scope, end: string) {
  const { tx, p, zone } = c;
  return tx.$queryRaw<Account[]>`select side.account,trim_scale(sum(side.n))::text balance,
 encode(sha256(convert_to(string_agg(to_jsonb(e)::text,',' order by e.event),'UTF8')),'hex') fingerprint
 from store_effective24 e cross join lateral (values (debit,amount),(credit,-amount)) side(account,n)
 where e.property_id=${p} and e.created<(${end}::date+1)::timestamp at time zone ${zone} group by 1 order by 1`;
}
export async function periods(tx: Tx, p: string) {
  return tx.$queryRaw<
    { document: string; day: string; fingerprint: string }[]
  >`select s.document,s.through_day::text as day,
 encode(sha256(convert_to(string_agg(jsonb_build_array(f.event,f.reference,f.location,f.debit,f.credit,f.amount,extract(epoch from f.created))::text,',' order by f.event),'UTF8')),'hex') fingerprint
 from store_periods22 s join store_closed24 f using(document,property_id)
 where s.property_id=${p} and s.opened_by is null group by 1,2 order by 2 desc`;
}
export async function ledgerNames(tx: Tx, p: string) {
  const custom = await tx.$queryRaw<
    { account: string; category: string }[]
  >`select account,category from store_accounts22 where property_id=${p}`;
  return [
    ...Object.entries(builtins).flatMap(([category, names]) =>
      names.map((account) => ({ account, category })),
    ),
    ...custom,
  ];
}
export async function overview(c: Scope, day: string) {
  const { tx, p, zone } = c;
  const days = await activity(c, day);
  const accounts = await balances(c, day);
  const [checks] = await tx.$queryRaw<{ missing: number; currency: number; unposted: number }[]>`
  select
  (select count(*)::int from store_effective24 e where e.property_id=${p} and (e.created at time zone ${zone})::date<=${day}::date and e.amount is null) missing,
  (select count(*)::int from active_orders o join properties h on h.id=o."propertyId" where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and o.currency<>h."baseCurrency" and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date<=${day}::date) currency,
  (select count(*)::int from expenses e where e."propertyId"=${p} and e."incurredOn"<=${day}::date and
    (e.status='submitted' or (e.status='approved' and not exists(select from store_finance f where f.expense=e.id)
    and not exists(select from store_effective24 s where s.property_id=${p} and s.event='expense/'||e.id)))) unposted`;
  const names = await ledgerNames(tx, p);
  const ledger = await tx.$queryRaw<
    { event: string; reference: string; amount: string; debit: string; credit: string }[]
  >`select event,reference,trim_scale(amount)::text amount,debit,credit from store_effective24 where property_id=${p} and (created at time zone ${zone})::date=${day}::date order by created,event`;
  const drift = await tx.$queryRaw<
    { event: string; previous: unknown; current_entry: unknown }[]
  >`${closedPeriodChanges(p)}`;
  const exceptions = await tx.$queryRaw<
    { number: string; outlet: string; total: number; paid: string }[]
  >`select o.number,o."outletId" outlet,o."totalMinor" total,coalesce(sum(t."amountMinor"-coalesce(t."refundedAmountMinor",0)),0)::text paid from active_orders o left join payments t on t."orderId"=o.id and t.status='captured' where o."propertyId"=${p} and o.status not in ('completed','delivered','completed_with_comp','cancelled','voided','cart_pending') and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date<=${day}::date group by o.id,o.number,o."outletId",o."totalMinor" order by paid desc,o.id`;
  const statement = accounts.map((a) => ({
    ...a,
    category: names.find((x) => x.account === a.account)?.category ?? 'Unclassified',
    mapping: lookup(c, 'Mapping', a.account)?.data,
    verified: lookup(c, 'Balance', day + '/' + a.account)?.data.key === a.fingerprint,
  }));
  return {
    management: await managementBook(c, day, names),
    days,
    names,
    ledger,
    drift,
    exceptions,
    statement,
    checks,
    ready:
      !checks.missing &&
      !checks.currency &&
      !checks.unposted &&
      days.every((d) => d.signed) &&
      statement.length > 0 &&
      statement.every((a) => a.verified && a.mapping && a.category !== 'Unclassified') &&
      !exceptions.length &&
      !drift.length,
  };
}

async function closing(c: Scope, kind: string, day: string) {
  const { tx, p } = c;
  const [last] = await periods(tx, p);
  if (kind === 'Reopen') {
    requireThat(last?.day === day, 'Select the latest closed period');
    return digest(last);
  }
  const state = await overview(c, day);
  requireThat(
    state.ready,
    'Resolve outstanding orders, ledger differences and missing account or daily sign-offs',
  );
  const [gap] = await tx.$queryRaw<
    unknown[]
  >`select 1 from store_effective24 where property_id=${p} and created<(${day}::date+1)::timestamp at time zone ${c.zone} and amount is null limit 1`;
  requireThat(!gap, 'Resolve all missing costs');
  return digest([state.days, state.statement, last]);
}
export async function periodGuard(tx: Tx, p: string, k: string, day: string, zone: string) {
  await lock(tx, p);
  const controls = await tx.$queryRaw<
    Control[]
  >`select kind,id,data,revision,code from hotel_controls where property_id=${p}`;
  const activation = controls.find((x) => x.kind === 'Enforce');
  if (!activation) return;
  if (day < activation.data.start) {
    requireThat(k === 'ReopenPeriod', 'Choose a cutoff on or after the verified close start date');
    return;
  }
  const kind = k === 'ClosePeriod' ? 'Close' : 'Reopen';
  const signed = controls.find((x) => x.kind === kind && x.code === day);
  requireThat(
    signed && signed.data.key === (await closing({ tx, p, controls, zone }, kind, day)),
    'Obtain current period authorisation in Hotel controls',
  );
  // Single-use permission, consumed atomically with the Store document.
  await tx.$executeRaw`delete from hotel_controls where property_id=${p} and id=${signed.id}`;
}
export async function finance(c: Ctx, k: string, v: Data, id: string) {
  const { tx, p } = c;
  if (
    [
      'OperatingBudget',
      'TradeBill',
      'Prepay',
      'RecognisePrepay',
      'ApplyBill',
      'CreditBill',
      'CashPlan',
      'AccrualPlan',
      'StopAccrual',
    ].includes(k)
  )
    return manage(c, k, v, id, await ledgerNames(tx, p));
  if (k === 'FiscalDecision') {
    const original = lookup(c, 'FiscalStatus', v.code);
    requireThat(
      original && original.data.status !== 'Acknowledged',
      'Choose a pending or failed company document.',
    );
    return save(
      c,
      'FiscalStatus',
      v.code,
      { ...original.data, status: v.outcomeFiscal, evidence: v.reference },
      id,
    );
  }
  if (k === 'YearEnd') {
    requireThat(v.day.endsWith('-12-31') && v.day < c.today, 'Choose a completed calendar year');
    const closed = await periods(tx, p);
    const certs = monthEnds(v.day.slice(0, 4)).map((day) => {
      const cert = lookup(c, 'CertifyMonth', day);
      requireThat(
        cert &&
          closed.some(
            (x) =>
              x.day === day && x.document === cert.data.document && x.fingerprint === cert.data.key,
          ),
        'Certify every month against the current closed ledger',
      );
      return cert.data.key;
    });
    const key = digest(certs);
    requireThat(lookup(c, k, v.day)?.data.key !== key, 'Year already certified');
    const [drift] = await tx.$queryRaw<
      unknown[]
    >`select from store_periods22 where property_id=${p} and through_day<=${v.day}::date and opened_by is not null and not exists(select from store_periods22 s where s.property_id=${p} and s.through_day=store_periods22.through_day and s.opened_by is null)`;
    requireThat(!drift, 'Resolve reopened periods');
    return save(
      c,
      k,
      v.day,
      {
        ...v,
        key,
        rollForward: dayOffset(v.day, 1),
        basis: 'Opening balances use the certified cumulative ledger',
      },
      id,
    );
  }

  if (k === 'CloseIssue') {
    const code = v.reference.trim().toLowerCase();
    const owner = c.staff.find((s) => s.id === v.caseOwner);
    requireThat(
      owner &&
        code &&
        !lookup(c, k, code) &&
        v.day <= c.today &&
        v.deadline >= c.today &&
        v.evidence.trim().length >= 5,
      'Check owner, unique reference, date and supporting details',
    );
    requireThat(
      !lookup(c, 'Daily', v.day),
      'Date already signed. Log the issue against an open day.',
    );
    return save(c, k, code, { ...v, owner: owner.name, state: 'Open' }, id);
  }
  if (k === 'ResolveIssue') {
    const record = lookup(c, 'CloseIssue', v.caseCode);
    requireThat(
      record?.data.state === 'Open' && v.evidence.trim().length >= 5,
      'Select an open issue and include resolution evidence',
    );
    return save(
      c,
      'CloseIssue',
      record.code,
      { ...record.data, state: 'Closed', resolution: v.evidence, resolved: c.today },
      id,
    );
  }
  if (k === 'BankIssue' || k === 'ClearBank') {
    const code = v.reference.trim().toLowerCase(),
      old = lookup(c, 'BankIssue', code);
    if (k === 'ClearBank') {
      requireThat(old?.data.state === 'Open', 'Select an open bank exception.');
      return save(
        c,
        'BankIssue',
        code,
        { ...old.data, state: 'Closed', resolution: v.evidence },
        id,
      );
    }
    requireThat(
      !old &&
        code &&
        amount(v.total) > 0 &&
        v.day <= c.today &&
        (await tx.outlet.findFirst({ where: { id: v.location, propertyId: p } })),
      'Use a unique reference, positive amount, valid date and outlet.',
    );
    return save(c, k, code, { ...v, state: 'Open' }, id);
  }
  if (k === 'Enforce') {
    requireThat(
      !lookup(c, k, k) && v.start <= c.today,
      'Approval is already mandatory or the date is in the future',
    );
    return save(c, k, k, v, id);
  }
  if (k === 'Recovery') {
    const period = (await periods(tx, p)).find((x) => x.document === v.period);
    requireThat(
      period && period.fingerprint === v.digest,
      'Restored period does not match the closed ledger',
    );
    return save(c, k, id, v, id);
  }
  if (k === 'Mapping') {
    requireThat(
      (await ledgerNames(tx, p)).some((a) => a.account === v.ledger) &&
        c.controls.some(
          (x) => x.kind === 'Centre' && x.data.code === v.centre && x.data.start <= c.today,
        ),
      'Choose a ledger account and current centre',
    );
    requireThat(
      !c.controls.some((x) => x.kind === k && x.code !== v.ledger && x.data.code === v.code),
      'Account code already assigned',
    );
    return save(c, k, v.ledger, v, id);
  }
  if (k === 'Correction') {
    const [original] = await tx.$queryRaw<
      { location: string; debit: string; credit: string; available: string }[]
    >`select e.location,e.debit,e.credit,trim_scale(e.amount-coalesce((select sum(t.amount) from store_postings t where t.property_id=e.property_id and starts_with(t.event,${'correction/' + digest(v.event) + '/'})),0))::text available from store_effective24 e where e.property_id=${p} and e.event=${v.event}`;
    const n = amount(v.total);
    requireThat(
      original && n > 0 && n <= Number(original.available) && !v.event.startsWith('correction/'),
      'Select a valid entry and remaining amount',
    );
    const event = 'correction/' + digest(v.event) + '/' + id;
    const [duplicate] = await tx.$queryRaw<
      unknown[]
    >`select 1 from store_postings where property_id=${p} and starts_with(event,'correction/') and reference=${v.reference}`;
    requireThat(!duplicate, 'Correction reference already posted');
    await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${original.location},${event},${v.reference},${original.credit},${original.debit},${n})`;
    await drawerCorrection(c, v.event, event, n, v.reference);
    return {
      original: v.event,
      before: original,
      after: { event, amount: n, debit: original.credit, credit: original.debit },
    };
  }
  requireThat(v.day < c.today, 'Choose a completed local date');
  if (k === 'Daily') {
    const d = (await activity(c, v.day))[6];
    requireThat(
      d.clear,
      'Resolve missing closes, open orders, unmatched payments and till variances',
    );
    let counts: unknown;
    try {
      counts = JSON.parse(v.counts);
    } catch {
      throw new Error('Invalid counts');
    }
    requireThat(
      Array.isArray(counts) && counts.length === d.outlets.length,
      'Provide a separate count for each outlet',
    );
    for (const r of d.outlets) {
      const row = counts.find((n: Data) => n?.outlet === r.outlet);
      for (const key of ['cash', 'terminal', 'transfer', 'other'] as const)
        requireThat(
          typeof row?.[key] === 'string' && amount(row[key], true) === Number(r[key]),
          'Check ' + r.name + ' ' + key + ' total',
        );
    }
    return save(c, k, v.day, { ...v, key: d.key }, id);
  }
  if (k === 'Balance') {
    const a = (await balances(c, v.day)).find((x) => x.account === v.ledger);
    requireThat(
      a && Math.round(+a.balance) === amount(v.actual, true),
      'The supporting schedule differs from the account',
    );
    return save(c, k, v.day + '/' + v.ledger, { ...v, key: a.fingerprint }, id);
  }
  if (k === 'CertifyMonth') {
    const day = v.day,
      first = day.slice(0, 7) + '-01';
    requireThat(day < c.today && dayOffset(day, 1).endsWith('-01'), 'Choose a completed month end');
    const closed = (await periods(tx, p)).find((x) => x.day === day);
    requireThat(closed, 'Close this month and resolve pending changes first');
    const old = lookup(c, k, day);
    requireThat(
      old?.data.document !== closed.document,
      'This closing snapshot is already certified',
    );
    const [request] = await tx.$queryRaw<
      { author: string }[]
    >`select author from hotel_requests where property_id=${p} and id=${id} and kind='CertifyMonth'`;
    requireThat(
      request &&
        (c.authorization ||
          (request.author !== c.who &&
            c.staff.some(
              (s) => s.role === 'accountant' && !s.outlet && [request.author, c.who].includes(s.id),
            ))),
      'An assigned property accountant must submit or approve independently',
    );
    const state = await overview(c, day);
    requireThat(
      !state.checks.missing &&
        !state.checks.currency &&
        !state.checks.unposted &&
        !state.drift.length &&
        !state.exceptions.length &&
        state.statement.length &&
        state.statement.every((a) => a.verified && a.mapping && a.category !== 'Unclassified'),
      'Resolve account sign-offs, costs and ledger differences before certification',
    );
    for (let cutoff = day; cutoff >= first; cutoff = dayOffset(cutoff, -7)) {
      const days = await activity(c, cutoff);
      requireThat(
        days.every((d) => d.day < first || d.signed),
        'Verify every trading day in the month',
      );
    }
    const [gap] = await tx.$queryRaw<
      unknown[]
    >`select 1 from active_orders o join order_items i on i."orderId"=o.id left join store_fulfilled_cost f on f.line_id=i.id and f.property_id=o."propertyId"
    where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and o.status in ('delivered','completed','completed_with_comp') and i.status not in ('voided','cancelled')
    and (o."deliveredAt" at time zone 'UTC' at time zone ${c.zone})::date between ${first}::date and ${day}::date
    and f.cost is null and exists(select from stock_reservations r where r."orderItemId"=i.id or starts_with(r."orderItemId",i.id||'#ingredient#')) limit 1`;
    requireThat(!gap, 'Resolve missing fulfillment costs');
    return save(
      c,
      k,
      day,
      {
        ...v,
        document: closed.document,
        key: closed.fingerprint,
        preparedBy: request.author,
        approvedBy: c.who,
        certifiedAt: new Date().toISOString(),
      },
      id,
    );
  }
  requireThat(['Close', 'Reopen'].includes(k), 'Check operation');
  return save(c, k, v.day, { ...v, key: await closing(c, k, v.day) }, id);
}
