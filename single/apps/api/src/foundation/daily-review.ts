import { closeBlocks } from './close-blocks.js';
import { deliveryHealth, recoveryHint } from './delivery-health.js';
import { serviceExceptions } from './service-exceptions.js';
import { stockIntegrity } from './stock-integrity.js';
import { postings, tills } from './reconciliation.js';
import { periodLedger } from './statements.js';
import { balances } from '../manager/settlement.js';
import { directorScope } from '../manager/director-policy.js';
import { inventoryPlan } from './inventory-onboarding.js';
import { siteProgress } from './activation.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { serviceQueue, type CloseReview, type CloseItem, type CloseCase } from '@hotelqr/contracts';
import { current, dayOffset, days, permit, requireThat, type Tx } from './model.js';
import { rolloutAccess } from './rollout-access.js';
import { tradingCalendar } from './trading-calendar.js';
import { settlements } from './settlement-review.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import { counterOnly } from '../catalog/stores.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { permits, reportingRoles } from '../manager/oversight-access.js';

export const closeCommand = z.strictObject({
  from: z.iso.date(),
  through: z.iso.date(),
  id: z.string().max(200),
  version: z.string().max(100),
  revision: z.number().int().min(0),
  decision: z.enum(['Acknowledge', 'Assign', 'Submit', 'Return', 'Approve', 'Resolve', 'Policy']),
  due: z.iso.date(),
  owner: z.string().uuid(),
  note: z.string().trim().min(6).max(400),
  recount: z.number().int().min(0).max(100000000).optional(),
  movement: z.string().uuid().optional(),
  cutoff: z.number().int().min(0).max(23).optional(),
  quick: z.boolean().optional(),
  priorService: z.boolean().optional(),
  serviceMinutes: z.number().int().min(5).max(1440).optional(),
});
export async function reviewRights(tx: Tx, p: string, user: StaffUserData) {
  const dir = user.roles.some((r) => r.role === 'director');
  const access = await rolloutAccess(tx, p, user);
  if (dir) {
    if (
      !(user.familyId || user.mcpGrantId) ||
      user.lockedStation ||
      !user.roles.some((r) => r.propertyId === p && r.role === 'director' && !r.outletId) ||
      (await counterOnly(tx, p, user.id))
    )
      return null;
    const [r] = await tx.$queryRaw<
      { ok: boolean }[]
    >`select true ok from role_assignments a join users u on a."userId"=u.id where u.id=${user.id} and u.status='active' and not u."isTestAccount" and a."propertyId"=${p} and a."outletId" is null and a.role='director' and coalesce(a.scope,'')<>'unassigned'`;
    if (r) await directorScope(tx, p, user.id);
    return r ? { manage: false, accounts: false, owner: false, export: true } : null;
  }
  if (!access?.financial) return null;
  const { roles, config } = await reportingRoles(tx, user, p);
  return {
    manage: access.manage,
    accounts: access.accounts,
    owner: access.owner,
    export: roles.some((r) => !r.outletId && permits(r.role, config, 'export')),
  };
}
type Bill = {
  id: string;
  outlet: string;
  number: string;
  status: string;
  at: string;
  total: number;
  due: number;
  issues: string[];
  revision: number;
  info: string;
  eligible: boolean;
  age: number;
  original: number;
  originalVat: number;
  blocked: boolean;
  split: boolean;
  bar: boolean;
  name: string;
  staff: string;
  vat: number;
  token: string;
};
const stamp = (s: unknown) => createHash('sha256').update(JSON.stringify(s)).digest('hex');
export async function dailyReview(
  tx: Tx,
  p: string,
  user: StaffUserData,
  start?: string,
  end?: string,
  command?: z.infer<typeof closeCommand>,
): Promise<CloseReview> {
  const rights = await reviewRights(tx, p, user);
  permit(rights);
  const [hotel] = await tx.$queryRaw<
    (CloseReview['hotel'] & { hour: number })[]
  >`select name,"baseCurrency" currency,"timeZone" zone,(now() at time zone "timeZone")::date::text today,extract(hour from now() at time zone "timeZone")::int as hour from properties where id=${p} and status='active'`;
  permit(hotel);
  const { currency, zone, today } = hotel;
  const through = end ?? dayOffset(today, -1),
    from = start ?? dayOffset(through, -6);
  requireThat(
    z.iso.date().safeParse(from).success &&
      z.iso.date().safeParse(through).success &&
      from >= '2000-01-01' &&
      through <= today &&
      days(from, through) >= 0 &&
      days(from, through) < 31,
    'Choose 1–31 hotel days through today.',
  );
  const items: CloseItem[] = [];
  const add = (
    id: string,
    category: string,
    at: string,
    outlet: string,
    reference: string,
    status: string,
    value: number,
    due: number,
    info: string,
    extra: Partial<CloseItem> = {},
    token = '',
  ) => {
    const row = { id, category, at, outlet, reference, status, value, due, info, ...extra };
    items.push({
      ...row,
      version: stamp([{ ...row, at: category === 'Stock readiness' ? 'current' : at }, token]),
    });
  };
  const [policy] = await tx.$queryRaw<
    {
      data: { cutoff: number; quick: boolean; serviceMinutes?: number; priorService?: boolean };
      revision: number;
    }[]
  >`select data,revision from hotel_controls where property_id=${p} and kind='ClosePolicy' and code='policy'`;
  const { cutoff, quick } = policy?.data ?? { cutoff: 12, quick: false };
  const serviceMinutes = policy?.data.serviceMinutes ?? 60;
  const priorService = policy?.data.priorService ?? true;
  const bills = await tx.$queryRaw<Bill[]>`
 select o.id,o."totalMinor" original,o."taxMinor" "originalVat",greatest(0,floor(extract(epoch from (now() - (o."placedAt" at time zone 'UTC')))/60))::float8 age,
 (exists(select from staff_support_requests s where s.order_id=o.id and s.state='open') or
 exists(select from transaction_reviews tr where tr."orderId"=o.id and tr.status='pending')) blocked,
 coalesce(a.name,'Unassigned') name,coalesce(a.id,'') staff,coalesce(c.net_tax,0)::float8 vat,coalesce(u."nameI18n"->>'en',u.id) outlet,o.number,o.status,
 to_char(o."placedAt" at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI') as at,
 coalesce(c.net_total,0)::float8 total,coalesce(c.due,0)::float8 due,coalesce(c.issues,'{}') issues,o.revision,
 concat_ws(' · ',o."paymentMethod",coalesce(a.name,'Unassigned'),case when o."roomId" is not null then 'Room delivery' when o."tableId" is not null then 'Table' else 'Pickup' end,
 (select string_agg(coalesce(s.section,'')||' / '||coalesce(d."nameI18n"->>'en','')||' / '||coalesce(v.name,'Unassigned'),', ' order by s.id) from split_sales s left join outlets d on d.id=s.destination left join users v on v.id=s.staff_id where s.order_id=o.id),
 (select string_agg(t.section||' '||t.stage,', ' order by t.id) from prep_tickets t where t.order_id=o.id),
 (select string_agg(i.quantity||' × '||coalesce(i."menuItemSnapshot"->>'name','item'),', ' order by i.id) from order_items i where i."orderId"=o.id and i.status<>'voided')) info,
 exists(select from split_sales s where s.order_id=o.id) split,lower(u.type::text) like '%bar' bar,o."financialRevision"::text token,
 (o.status in ('placed','accepted','preparing','ready') and o."paymentMethod" in ('manual_pos','manual_transfer','cash_on_delivery') and o."roomId" is null and exists(select from guest_sessions g where g.id=o."guestSessionId" and g."orderChannel"='staff' and g."notifyPhoneEnc" is null) and o."loyaltyAccountId" is null and o."claimedByStaff" is null and o."scheduledFor" is null and o."diningCheckId" is null and c.due=0 and c.net_total>0 and cardinality(c.issues)=0
 and exists(select from order_items i where i."orderId"=o.id and i.status<>'voided')
 and not exists(select from breakfast_actions b where b."orderId"=o.id)
 and not exists(select from delivery_exceptions x where x."orderId"=o.id)
 and not exists(select from prep_tickets t where t.order_id=o.id and t.stage not in ('ready','completed','cancelled'))
 and not exists(select from manager_action_requests m where m."orderId"=o.id and m.status not in ('completed','rejected','superseded','cancelled'))
 and not exists(select from payments t where t."orderId"=o.id and t.status not in ('captured','failed','cancelled'))
 and not exists(select from store_periods22 z where z.property_id=${p} and z.opened_by is null and z.through_day>=(o."placedAt" at time zone 'UTC' at time zone ${zone})::date)) eligible
 from active_orders o join outlets u on u.id=o."outletId" left join order_financial_checks c on c.id=o.id
 left join order_attributions r on r."orderId"=o.id left join users a on a.id=coalesce(r."staffId",(select e."actorId" from order_events e where e."orderId"=o.id and e."actorType"='staff' and e.revision=1 and e."fromStatus" is null limit 1),o."createdByStaff")
 where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and o.currency=${currency} and (c.id is not null or o.status in ('cancelled','voided','expired')) and (o."placedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date order by o."placedAt",o.id`;
  const entries = await postings(tx, p, zone, from, through);
  const sums = new Map<string, { ledger: number; ledgerVat: number }>();
  for (const t of entries) {
    const a = sums.get(t.bill) ?? { ledger: 0, ledgerVat: 0 };
    a.ledger += t.gross - t.adjustment;
    a.ledgerVat += t.tax;
    sums.set(t.bill, a);
  }
  for (const b of bills) {
    const done = serviceQueue(b.status, b.due, b.at, today);
    const pending = done.endsWith('pending');
    const allow =
      pending &&
      b.eligible &&
      !b.blocked &&
      (b.at.slice(0, 10) < today ? priorService : quick && b.bar && !b.split);
    const hold = allow
      ? 'Evidence and independent approval required'
      : b.due
        ? 'Payment outstanding'
        : b.blocked
          ? 'Open request or transaction review'
          : b.issues.length
            ? 'Financial exception'
            : !b.eligible
              ? 'Use original service workflow. Check preparation, delivery, adjustments and period locks.'
              : 'Outside approved counter-service policy';
    add(
      'order/' + b.id,
      'Orders',
      b.at,
      b.outlet,
      b.number,
      b.status,
      b.total,
      b.due,
      [done, b.info, ...b.issues].join(' · '),
      {
        vat: b.vat,
        original: b.original,
        originalVat: b.originalVat,
        exceptions: b.issues,
        pending,
        ...(pending && { serviceHold: hold }),
        ...(allow && { action: 'Service' }),
      },
      b.revision + '/' + b.token + (allow ? '/' + (policy?.revision ?? 0) : ''),
    );
    // Age is informational. It must never invalidate submitted evidence on its own.
    Object.assign(items.at(-1)!, sums.get(b.id) ?? { ledger: 0, ledgerVat: 0 });
    if (pending)
      Object.assign(items.at(-1)!, { ageMinutes: b.age, overdue: b.age >= serviceMinutes });
  }
  const money = (n: number | null) =>
    n === null ? 'Unrecorded' : currency + ' ' + (n / 100).toFixed(2);
  const placed = new Set(bills.map((b) => b.id));
  for (const t of entries)
    add(
      'posting/' + stamp([t.bill, t.outlet, t.reference]),
      'Sales journal',
      t.first,
      t.outlet,
      t.reference,
      placed.has(t.bill) ? 'Placed in period' : 'Outside placements',
      t.gross - t.adjustment,
      0,
      [
        'Through ' + t.last,
        'Gross ' + money(t.gross),
        'Adjustments ' + money(t.adjustment),
        'Posted VAT ' + money(t.tax),
      ].join(' · '),
      { vat: t.tax, original: t.gross },
    );
  for (const t of await tills(tx, p, from, through)) {
    const missing = t.expected === null || t.counted === null;
    const diff = missing ? 0 : t.counted! - t.expected!;
    add(
      'till/' + t.id,
      'Till controls',
      t.day,
      t.outlet,
      t.register,
      !t.closed
        ? t.siteClosed
          ? 'Open after close'
          : 'Open'
        : missing
          ? 'Missing count'
          : diff
            ? 'Variance'
            : 'Balanced',
      t.counted ?? 0,
      diff,
      [
        t.cashier,
        'Float ' + money(t.opening),
        'Expected ' + money(t.expected),
        'Counted ' + money(t.counted),
        'Count less expected ' + money(diff),
      ].join(' · '),
    );
  }
  const bank = await tx.$queryRaw<
    {
      id: string;
      at: string;
      source: string;
      outlet: string;
      number: string;
      method: string;
      status: string;
      net: number;
      balance: number;
      reference: string;
      person: string;
      staff: string;
    }[]
  >`${settlements(p, zone, currency, from, through)}
 select t.id,to_char(t.local_at,'YYYY-MM-DD HH24:MI') as at,u.id source,coalesce(u."nameI18n"->>'en',u.id) outlet,t.number,t.method,t.status,t.net::float8 net,t.balance::float8 balance,t.reference,coalesce(v.name,'Unattributed') person,coalesce(v.id,'') staff from payments_due t join outlets u on u.id=t.outlet
 left join lateral (select a."actorId" from audit_logs a where a."propertyId"=${p} and a."targetId"=t.order_id and a.action='manual.payment.confirmed' and a.after->>'paymentId'=t.id order by a."createdAt" desc limit 1) collector on true left join users v on v.id=collector."actorId" order by t.local_at,t.id`;
  for (const b of bank)
    add(
      'payment/' + b.id,
      'Collections',
      b.at,
      b.outlet,
      b.number,
      b.status.startsWith('refund_')
        ? 'Refund review'
        : b.balance === 0
          ? 'Matched'
          : b.balance === b.net
            ? 'Unmatched'
            : 'Partial',
      b.net,
      b.balance,
      b.method + ' · ' + b.reference + ' · ' + b.person,
      {
        providerRef: b.reference,
        person: b.person,
        staff: b.staff,
        payment: b.id,
        source: b.source,
      },
    );
  let ledger: CloseReview['ledger'];
  if (!command) {
    const { book, pairs } = await periodLedger(tx, p, zone, from, through);
    ledger = {
      income: book.income,
      expense: book.expense,
      result: book.result,
      cost: book.cost,
      balanced: book.balanced,
      missing: pairs.reduce((n, r) => n + r.missing, 0),
      unclassified: book.trial.filter((r) => r.category === 'Unclassified').length,
    };
    const byOrder = new Map(bills.map((b) => [b.id, b]));
    for (const b of bills)
      if (!b.split && b.total > 0)
        add(
          'credit/' + b.id,
          'Credited sales',
          b.at,
          b.outlet,
          b.number,
          'Whole order',
          b.total,
          b.due,
          b.name,
          { person: b.name, staff: b.staff },
        );
    for (const x of await balances(
      tx,
      bills.filter((b) => b.split && b.total > 0).map((b) => b.id),
    )) {
      const b = byOrder.get(x.order_id)!;
      if (x.active && x.net > 0 && !x.voided)
        add(
          'portion/' + x.id,
          'Credited sales',
          b.at,
          x.outlet || x.destination,
          b.number,
          x.section,
          x.net,
          x.due,
          (x.name ?? 'Unassigned') + ' · ' + x.code,
          { person: x.name ?? 'Unassigned', staff: x.staff_id ?? '' },
        );
    }
    const cash = await tx.$queryRaw<
      {
        id: string;
        at: string;
        outlet: string;
        number: string;
        amount: number;
        person: string;
        staff: string;
      }[]
    >`
   with movements as (
   select 'cash/'||id id,"orderId" bill,"collectedAt" as moment,"collectorId" staff,"amountMinor" amount from cash_collections
   union all select 'payout/'||id,"orderId","createdAt","paidBy",-"amountMinor" from cash_payouts)
   select m.id,to_char(m.moment at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI') as at,coalesce(u."nameI18n"->>'en',u.id) outlet,o.number,m.amount::float8 amount,coalesce(v.name,'Unattributed') person,coalesce(v.id,'') staff
   from movements m join active_orders o on o.id=m.bill join outlets u on u.id=o."outletId" left join users v on v.id=m.staff
   where o."propertyId"=${p} and o.currency=${currency} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and (m.moment at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date order by m.moment,m.id`;
    for (const x of cash)
      add(
        x.id,
        'Cash movements',
        x.at,
        x.outlet,
        x.number,
        x.amount < 0 ? 'Payout' : 'Cash in',
        x.amount,
        0,
        x.person,
        { person: x.person, staff: x.staff },
      );
    const merged = await tx.$queryRaw<
      {
        id: string;
        at: string;
        outlet: string;
        ref: string;
        method: string;
        amount: number;
        info: string;
      }[]
    >`
   select a."targetId" id,to_char(a."createdAt" at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI') as at,coalesce(u."nameI18n"->>'en','Property') outlet,
   coalesce(a.after->'receipt'->>'reference',a."targetId") ref,a.after->'receipt'->>'method' method,(a.after->'receipt'->>'totalMinor')::float8 amount,
   (select string_agg(l->>'number',', ' order by l->>'number') from jsonb_array_elements(a.after->'receipt'->'lines') l) info
   from audit_logs a left join outlets u on u.id=a.after->'receipt'->>'outletId' where a."propertyId"=${p} and a.action='payment.merged' and (a."createdAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date
   and not exists(select from jsonb_array_elements(a.after->'receipt'->'lines') line where not exists(select from active_orders o where o."propertyId"=${p} and o.currency=${currency} and not o."isSynthetic" and o.number=line->>'number')) order by a."createdAt",a.id`;
    for (const x of merged)
      add(
        'merged/' + x.id,
        'Combined receipts',
        x.at,
        x.outlet,
        x.ref,
        x.method,
        x.amount,
        0,
        'Reference only · ' + x.info,
      );
  }
  const calendar = await tradingCalendar(tx, p, zone, from, through);
  const holds = await closeBlocks(tx, p, zone, from, through);
  for (const d of calendar) {
    const reasons = holds
      .filter((h) => h.day === d.day && h.outlet === d.outlet)
      .map((h) => h.reason + ' · ' + h.ref);
    const unsettled = bank.filter(
      (b) =>
        b.source === d.outlet &&
        b.at.startsWith(d.day) &&
        (b.balance || b.status.startsWith('refund_')),
    );
    if (unsettled.length) reasons.push(unsettled.length + ' unmatched or pending payments');
    const can =
      !reasons.length && d.status === 'missing' && !d.activity && !d.verified && d.day < today;
    const late =
      d.day < dayOffset(today, -1) || (d.day === dayOffset(today, -1) && hotel.hour >= cutoff);
    add(
      'day/' + d.outlet + '/' + d.day,
      'Closing calendar',
      d.day,
      d.name,
      d.day,
      reasons.length
        ? 'On hold'
        : d.verified
          ? 'No trading'
          : d.status === 'closed'
            ? d.variance
              ? 'Variance'
              : 'Closed'
            : d.status === 'missing'
              ? 'Missing'
              : late
                ? 'Overdue'
                : 'Open',
      0,
      d.variance,
      (reasons.length ? reasons.join(' · ') + ' · ' : '') +
        (d.activity ? 'Activity recorded' : 'No detected activity') +
        (late && d.status !== 'closed' && !d.verified ? ' · Review overdue' : ''),
      can ? { action: 'NoTrade' } : {},
      d.revision,
    );
  }
  const more = await tx.$queryRaw<
    {
      id: string;
      area: string;
      at: string;
      site: string;
      ref: string;
      status: string;
      amount: number;
      info: string;
    }[]
  >`
 select 'executive/'||x.id id,'Executive orders' area,(x.created at time zone ${zone})::date::text as at,x.outlet_id site,coalesce(o.number,left(x.id,8)) ref,x.state status,x.amount::float8 amount,'Internal use' info from active_owner_orders x left join orders o on x.order_id=o.id where x.property_id=${p} and (x.created at time zone ${zone})::date between ${from}::date and ${through}::date
 union all select 'expense/'||id,'Expenses',"incurredOn"::text,"outletId",coalesce(reference,left(id,8)),status,"amountMinor"::float8,'Expense' from expenses where "propertyId"=${p} and currency=${currency} and "incurredOn" between ${from}::date and ${through}::date
 union all select 'loss/'||id,'Stock losses',(recorded_at at time zone ${zone})::date::text,outlet_id,sku,'Recorded',0,quantity||' '||unit||' · '||name from duty_stock_losses where property_id=${p} and (recorded_at at time zone ${zone})::date between ${from}::date and ${through}::date
 union all select 'action/'||m.id,'Adjustments',(m."requestedAt" at time zone 'UTC' at time zone ${zone})::date::text,o."outletId",o.number,m.status,coalesce(m."amountMinor",0)::float8,m.action from manager_action_requests m join active_orders o on o.id=m."orderId" where m."propertyId"=${p} and not o."isSynthetic" and (m."requestedAt" at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date
 union all select 'breakfast/'||"serviceDate"::text||'/'||(e->>'status'),'Breakfast',"serviceDate"::text,null,'Room service',e->>'status',0,count(*)||' meals' from breakfast_register, lateral jsonb_array_elements(entries) e where "propertyId"=${p} and "serviceDate" between ${from}::date and ${through}::date group by "serviceDate",e->>'status'
 order by 3,1`;
  const sites = new Map(calendar.map((d) => [d.outlet, d.name]));
  for (const task of await serviceExceptions(tx, p, zone, from, through, serviceMinutes)) {
    add(
      task.id,
      'Service queue',
      task.at,
      task.site ? (sites.get(task.site) ?? 'Outlet') : 'Property',
      task.ref,
      task.status,
      0,
      0,
      task.info,
      {},
      task.token,
    );
    Object.assign(items.at(-1)!, { pending: true, ageMinutes: task.age, overdue: task.late });
  }
  for (const job of await deliveryHealth(tx, p, zone, from, through)) {
    add(
      job.id,
      'Dispatch alerts',
      job.at,
      job.site ? (sites.get(job.site) ?? 'Outlet') : 'Property',
      job.ref + ' · ' + job.id.split('/')[1]?.slice(0, 8),
      job.status,
      0,
      0,
      job.attempts + ' attempts · ' + recoveryHint(job.status),
      { overdue: true },
      job.token,
    );
  }
  for (const x of more)
    add(x.id, x.area, x.at, sites.get(x.site) ?? 'Property', x.ref, x.status, x.amount, 0, x.info);
  const deductions = await stockIntegrity(tx, p, zone, from, through);
  for (const r of deductions) {
    add(
      'deduction/' + r.line,
      'Shift deductions',
      r.date,
      r.outlet,
      r.ticket,
      r.status,
      r.cost === null ? 0 : r.cost * r.actual,
      0,
      [
        r.sku + ' · ' + r.name,
        r.source + ' → ' + r.outlet,
        r.person,
        'Shift ' + (r.duty ?? 'unassigned'),
        'Ordered ' + r.expected + ' · deducted ' + r.actual + ' · movements ' + r.movements,
        r.covered ? 'Counted at opening' : 'Quantity gap ' + r.gap,
        r.cost === null ? 'Missing unit cost' : 'Current cost per unit ' + money(r.cost),
        ...(r.evidence ? ['Linked ' + r.linked + ' · ' + r.evidence] : []),
        ...r.issues,
      ].join(' · '),
      {
        links: r.links,
        exceptions: r.issues,
        ...(r.issues.length && { action: 'StockReview' as const }),
      },
      stamp(r),
    );
  }
  const plan = await inventoryPlan(tx, p);
  for (const a of siteProgress(plan)) {
    const label = sites.get(a.id) ?? a.id;
    add(
      'site/' + a.id,
      'Stock readiness',
      today,
      label,
      label,
      a.ready === a.total && a.total > 0 ? 'Verified lines' : 'Needs review',
      0,
      0,
      [a.ready + ' / ' + a.total + ' ready', a.missing + ' unsigned openings', ...a.issues].join(
        ' · ',
      ),
      {},
      stamp(plan.requirements.filter((x) => x.site === a.id)),
    );
  }
  for (const i of plan.products.filter((i) => i.active && i.issues.length))
    add(
      'catalogue/' + i.id,
      'Stock readiness',
      today,
      'Property',
      i.sku,
      'Product check',
      0,
      0,
      [i.name, ...i.issues].join(' · '),
    );
  if (!plan.setup.keepers || !plan.setup.suppliers)
    add(
      'stock/setup',
      'Stock readiness',
      today,
      'Property',
      'Supplier and stock keeper',
      'Needs review',
      0,
      0,
      plan.setup.keepers + ' storekeepers · ' + plan.setup.suppliers + ' suppliers',
    );
  const people =
    rights.manage || rights.accounts
      ? await tx.$queryRaw<
          CloseReview['people']
        >`select distinct u.id,u.name from users u join role_assignments r on r."userId"=u.id where r."propertyId"=${p} and r."outletId" is null and coalesce(r.scope,'')<>'unassigned' and r.role in ('group_admin','property_admin','manager','accountant') and u.status='active' and not u."isTestAccount" and coalesce(u."jobTitle",'')!~*'supervisor' and not exists(select from role_assignments z where z."userId"=u.id and z.role='director') order by u.name`
      : [];
  const records = await tx.$queryRaw<
    { code: string; revision: number; data: CloseCase }[]
  >`select code,revision,data from hotel_controls where property_id=${p} and kind='CloseCase' and code=any(${items.map((r) => r.id)}::text[])`;
  const cases = records.map((r) => ({ ...r.data, revision: r.revision }));
  if (command) {
    permit(rights.manage || rights.accounts);
    const { decision, note, owner, id, due } = command;
    if (decision === 'Policy') {
      permit(rights.owner);
      current(command.revision === (policy?.revision ?? 0));
      requireThat(command.cutoff !== undefined && command.quick !== undefined, 'Check policy');
      await write(
        tx,
        p,
        user,
        'ClosePolicy',
        'policy',
        {
          cutoff: command.cutoff,
          quick: command.quick,
          serviceMinutes: command.serviceMinutes ?? serviceMinutes,
          priorService: command.priorService ?? priorService,
        },
        policy?.data,
        decision,
        note,
      );
    } else {
      const row = items.find((i) => i.id === id),
        old = cases.find((c) => c.id === id);
      current(row && row.version === command.version && command.revision === (old?.revision ?? 0));
      requireThat(
        row && people.some((a) => a.id === owner) && people.some((a) => a.id === user.id),
        'Choose an eligible reviewer.',
      );
      const stock = row.action === 'StockReview';
      if (stock && decision === 'Submit') {
        requireThat(command.recount !== undefined, 'Record a physical recount, including zero.');
        requireThat(
          !command.movement || row.links?.some((l) => l.id === command.movement),
          'Select a current adjustment for this stock line.',
        );
      } else
        requireThat(
          command.recount === undefined && !command.movement,
          'Use the stock evidence form.',
        );
      const waiting = old?.state === 'Submitted' && old.version === row.version;
      if (decision === 'Acknowledge') {
        requireThat(
          ['Dispatch alerts', 'Service queue'].includes(row.category) &&
            !waiting &&
            owner === user.id &&
            due === today &&
            (!old ||
              old.version !== row.version ||
              (old.owner === user.id && old.state === 'Assigned')),
          'Only the responsible reviewer can acknowledge this current alert.',
        );
      } else if (decision === 'Submit' || decision === 'Assign') {
        requireThat(
          !waiting && due >= today,
          'Use a current deadline. Review any pending decision first.',
        );
      } else if (decision === 'Approve' || decision === 'Return') {
        requireThat(waiting && old, 'The original evidence is no longer current.');
        permit(rights.manage && old.author !== user.id && people.some((a) => a.id === old.author));
        if (decision === 'Approve' && stock) {
          requireThat(old.recount !== undefined, 'Return for a fresh recount.');
          if (old.movement) {
            const link = row.links?.find((l) => l.id === old.movement),
              d = deductions.find((d) => 'deduction/' + d.line === id);
            requireThat(link && d && !d.evidence, 'Recheck the available opening quantity.');
            await write(
              tx,
              p,
              user,
              'StockLink',
              d.line,
              {
                movement: link.id,
                units: link.units,
                product: d.product,
                site: d.destination,
                recount: old.recount,
                submittedBy: old.author,
              },
              undefined,
              decision,
              note,
            );
          }
        } else if (decision === 'Approve' && row.action === 'Service') {
          const key = id.slice(6);
          const found = await tx.order.findFirstOrThrow({ where: { id: key, propertyId: p } });
          current(
            (
              await tx.order.updateMany({
                where: { id: key, revision: found.revision, status: found.status },
                data: { status: 'completed', revision: { increment: 1 }, deliveredAt: new Date() },
              })
            ).count === 1,
          );
          await tx.orderItem.updateMany({
            where: { orderId: key, status: { in: ['pending', 'preparing', 'done', 'ready'] } },
            data: { status: 'delivered' },
          });
          await settleOrderStock(tx, key, 'fulfill', user.id);
          await tx.orderEvent.create({
            data: {
              orderId: key,
              actorType: 'staff',
              actorId: user.id,
              fromStatus: found.status,
              toStatus: 'completed',
              revision: found.revision + 1,
              note: 'Verified service · ' + note,
            },
          });
        } else if (decision === 'Approve' && row.action === 'NoTrade') {
          await write(
            tx,
            p,
            user,
            'NoTrade',
            id.slice(4),
            { checkedBy: user.id, submittedBy: old.author, note },
            undefined,
            decision,
            note,
          );
        }
      } else {
        requireThat(!row.action && !waiting, 'Use the evidence review for this record.');
      }
      const state = {
        Acknowledge: 'Acknowledged',
        Assign: 'Assigned',
        Submit: 'Submitted',
        Approve: 'Approved',
        Return: 'Returned',
        Resolve: 'Resolved',
      }[decision];
      const updated = new Date().toISOString(),
        who = people.find((a) => a.id === user.id)!.name;
      const entry = {
        id,
        state,
        version: row.version,
        owner: waiting ? old!.owner : owner,
        due: waiting ? old!.due : due,
        who,
        author: user.id,
        note,
        updated,
        ...(stock && {
          recount: waiting ? old?.recount : command.recount,
          movement: waiting ? old?.movement : command.movement,
        }),
        history: [
          ...(old?.history ?? []),
          updated +
            ' · ' +
            who +
            ' · ' +
            state +
            ' · ' +
            note +
            (command.recount === undefined
              ? ''
              : ' · Count ' + command.recount + ' · ' + (command.movement ?? 'No link')),
        ],
      };
      await write(tx, p, user, 'CloseCase', id, entry, old, decision, note);
    }
  }
  return {
    hotel,
    ledger,
    from,
    through,
    items,
    cases,
    people,
    rights,
    cutoff,
    quick,
    priorService,
    serviceMinutes,
    policyRevision: policy?.revision ?? 0,
  };
}
async function write(
  tx: Tx,
  p: string,
  user: StaffUserData,
  kind: string,
  code: string,
  data: object,
  before: object | undefined,
  decision: string,
  note: string,
) {
  await tx.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author)values(${p},${randomUUID()},${kind},${code},${JSON.stringify(data)}::jsonb,${user.id}) on conflict(property_id,kind,code) do update set data=excluded.data,revision=hotel_controls.revision+1,author=excluded.author,updated=now()`;
  await tx.auditLog.create({
    data: {
      actorId: user.id,
      actorType: 'staff',
      propertyId: p,
      action: 'daily.' + decision,
      targetType: kind,
      targetId: code,
      reason: note,
      before: JSON.parse(JSON.stringify(before ?? {})),
      after: JSON.parse(JSON.stringify(data)),
    },
  });
}
