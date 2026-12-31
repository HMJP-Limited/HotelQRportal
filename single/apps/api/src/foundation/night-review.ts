import { type Ctx, type Data, amount, current, permit, requireThat } from './model.js';
import { rule, liveRegister } from './registration-gate.js';
import { bookings } from './booking-lifecycle.js';
import { entries, advances, schedule, lodging } from './folio-ledger.js';
import { calendar, nightRight } from './lodging-date.js';
import type { deskFolios } from './desk.js';

export async function claims(c: Ctx, day: string) {
  const policy = rule(c, 'night-audit-exceptions');
  const rows = await c.tx.$queryRaw<
    {
      id: string;
      method: string;
      reference: string;
      total: string;
      reviewer: string | null;
      due: string | null;
      overdue: boolean;
      previous: boolean;
      owner: string | null;
      ticket: string | null;
    }[]
  >`
 select q.id,q.method,b.reference,coalesce(a.request->>'total','') total,t.reviewer,t.author as owner,t.id ticket,
 t.deadline::text due,coalesce(t.deadline<=now(),false) overdue,coalesce(t.data->>'day'<>${day},false) previous
 from folio_pending q join folio_actions a using(property_id,booking,id)
 join hotel_bookings b on b.property_id=q.property_id and b.id=q.booking
 left join lodging_event_dates d on d.property_id=q.property_id and d.kind='folio_actions' and d.event=q.id
 left join lateral (select *,decided+(policy->>'resolutionHours')::int*interval '1 hour' deadline from hotel_requests
 where property_id=q.property_id and kind='NightCarry' and state='Approved' and data->>'claimId'=q.id order by decided limit 1)t on true
 where q.property_id=${c.p} and coalesce(d.business_day,(q.created at time zone 'Africa/Lagos')::date)<=${day}::date order by q.id`;
  return rows.map((q) => {
    const eligible =
      policy.allowTransfer &&
      q.method === 'transfer' &&
      /^\d{1,12}(\.\d\d?)?$/.test(q.total) &&
      amount(q.total) > 0 &&
      amount(q.total) <= policy.transferLimit * 100 &&
      !q.overdue &&
      !q.previous;
    return { ...q, eligible, carried: eligible && !!q.reviewer };
  });
}

export async function review(c: Ctx, day: string, folios: Awaited<ReturnType<typeof deskFolios>>) {
  const { tx, p } = c;
  const issues: string[] = [],
    missing: string[] = [],
    targets: string[] = [];
  const pending = await claims(c, day);
  const checks = await tx.$queryRaw<{ issue: string }[]>`
 select issue from (
 select 'Unresolved posting · '||b.reference issue from folio_incidents i join hotel_bookings b on b.id=i.booking and b.property_id=i.property_id where i.property_id=${p}
 union all select 'Unmatched payment · '||id from hotel_requests where property_id=${p} and kind='Deposit' and state in ('Pending','Endorsed')
 union all select 'Payment not matched to ledger · '||b.reference from folio_entries e join hotel_bookings b on b.property_id=e.property_id and b.id=e.booking
 left join store_effective24 j on j.property_id=e.property_id and j.event=case when e.kind='settle' then 'departure/'||substr(e.source,8)||'/payment' else e.source end
 where e.property_id=${p} and e.kind in ('settle','advance') and (j.amount is distinct from e.amount or j.credit<>case when e.kind='advance' then 'Guest advances' else 'Room receivables' end)
 union all select 'Transfer missing credit approval · '||j.reference from store_effective24 j left join reception_credit r on r.property_id=j.property_id and j.event='company/'||r.id
 where j.property_id=${p} and j.event like 'company/%' and r.id is null
 union all select 'Company transfer mismatch · '||r.id from reception_credit r left join store_effective24 j on j.property_id=r.property_id and j.event='company/'||r.id
 where r.property_id=${p} and ((r.state='issued' and (j.amount is distinct from r.amount or j.credit<>'Room receivables' or j.debit<>'Company receivables')) or (r.state<>'issued' and j.event is not null))
 union all select 'Unmatched outlet posting · '||j.event from store_effective24 j left join pms_postings t on 'folio/'||t.id=j.event and t.status='posted' left join orders o on o.id=t."orderId" and o."propertyId"=j.property_id
 where j.property_id=${p} and j.event like 'folio/%' and (o.id is null or j.amount<>t."amountMinor" or j.debit<>'Room receivables')
 union all select 'Outlet posting failed · '||o.number from orders o join pms_postings t on t."orderId"=o.id
 where o."propertyId"=${p} and (t.status='failed' or (t.status='posted' and not exists(select from store_effective24 j where j.property_id=o."propertyId" and j.event='folio/'||t.id)))
 union all select 'Duplicate outlet reference · '||o.number from orders o join pms_postings t on t."orderId"=o.id where o."propertyId"=${p} and t.status='posted' group by o.id,o.number,t."pmsFolioRef" having count(*)>1
 union all select 'Registration incomplete · '||b.reference from hotel_bookings b join desk_current_segments s on s.id=b.id and s."checkedOutAt" is null
 where b.property_id=${p} and b.arrival<=${day}::date and ${liveRegister(c)} and
 (not exists(select from guest_register g where g.property_id=b.property_id and g.booking=b.id and g.role='Lead' and g.arrived is not null)
 or exists(select from guest_register g where g.property_id=b.property_id and g.booking=b.id and g.role in ('Lead','Companion') and (g.arrived is null or cardinality(g.candidates)>0 or (${rule(c, 'guest-forms').strict} and not coalesce((select accepted from guest_papers f where f.property_id=g.property_id and f.entry=g.id and f.entry_version>=(select max(v.version) from guest_revisions v where v.property_id=g.property_id and v.entry=g.id) order by f.version desc limit 1),false)))))
 ) x order by issue`;
  issues.push(...checks.map((x) => x.issue));
  let applied = 0,
    balance = 0,
    charges = 0,
    tax = 0;
  const detail = [];
  const occupied = new Set<string>();
  const list = await bookings(c);
  // Include stays settled before review without charging them again.
  const departed = await tx.$queryRaw<
    {
      booking: string;
      reference: string;
      paid: number;
      company: number;
      total: number;
      room: number;
    }[]
  >`
 select x.booking,x.snapshot->>'reference' reference,(x.snapshot#>>'{base,paid}')::int paid,
 (x.snapshot->>'company')::int company,(x.snapshot->>'total')::int total,(x.snapshot#>>'{base,accommodation}')::int room
 from checkout_events x join lodging_event_dates d on d.property_id=x.property_id and d.event=x.segment and d.kind='checkout_events'
 where x.property_id=${p} and d.business_day=${day}::date order by x.booking`;
  for (const x of departed) {
    const b = list.find((b) => b.id === x.booking);
    const rows = await entries(c, x.booking);
    const sum = (kinds: string[]) =>
      rows.reduce((n, e) => n + (kinds.includes(e.kind) ? e.amount : 0), 0);
    if (
      !b ||
      b.state !== 'Departed' ||
      sum(['lodging', 'reverse']) !== x.room ||
      sum(['allocate', 'release']) !== x.paid ||
      x.paid + x.company + sum(['settle']) !== x.total
    )
      issues.push('Checkout mismatch · ' + x.reference);
    const l = b?.price?.lines.find((l) => l.date === day);
    if (b && b.arrival <= day && day < b.departure) {
      charges += l?.total ?? b.nightly;
      if (l && b.price) {
        const net = l.base + l.supplement - l.discount;
        if (
          l.tax !==
            Math.round(
              (net * b.price.taxBps) / (b.price.inclusive ? 10000 + b.price.taxBps : 10000),
            ) ||
          net + l.fee + (b.price.inclusive ? 0 : l.tax) !== l.total
        )
          issues.push('Tax mismatch · ' + x.reference);
        tax += l.tax;
      }
    }
  }
  for (const f of folios.sort((a, b) => a.id.localeCompare(b.id))) {
    const b = list.find((x) => x.id === f.id);
    if (!b || b.state !== 'In house' || b.room !== f.room || occupied.has(f.room)) {
      issues.push('Occupancy conflict · ' + f.number);
      continue;
    }
    occupied.add(f.room);
    if (b.arrival > day) continue;
    if (b.departure <= day) issues.push('Departure outstanding · ' + b.reference);
    if (f.blocked || f.due < 0 || f.holds.some((h) => h.state !== 'approved'))
      issues.push('Outlet or credit review · ' + b.reference);
    const rows = await entries(c, b.id);
    const a = advances(rows);
    if (
      a.verified !== Number(b.deposit) ||
      a.applied !== a.verified ||
      f.base.paid !== a.applied ||
      f.base.accommodation !== b.total
    )
      issues.push('Balance or advance mismatch · ' + b.reference);
    applied += a.applied;
    balance += f.due;
    const active = rows.filter(
      (x) => x.kind === 'lodging' && !rows.some((y) => y.kind === 'reverse' && y.parent === x.id),
    );
    if (b.arrival === b.departure) continue;
    let lines: ReturnType<typeof schedule>;
    try {
      lines = schedule(b);
    } catch {
      issues.push('Accepted price mismatch · ' + b.reference);
      continue;
    }
    if (
      active.some(
        (e) =>
          !lines.some((l) => l.date === e.day && l.total === e.amount) ||
          active.filter((x) => x.day === e.day).length !== 1,
      )
    )
      issues.push('Room posting mismatch · ' + b.reference);
    for (const l of lines) {
      if (l.date > day) continue;
      if (l.date === day) charges += l.total;
      const r = b.price?.lines.find((x) => x.date === l.date);
      if (r && b.price) {
        const net = r.base + r.supplement - r.discount;
        if (
          r.tax !==
            Math.round(
              (net * b.price.taxBps) / (b.price.inclusive ? 10000 + b.price.taxBps : 10000),
            ) ||
          net + r.fee + (b.price.inclusive ? 0 : r.tax) !== l.total
        )
          issues.push('Tax mismatch · ' + b.reference);
        if (l.date === day) tax += r.tax;
      }
      if (l.total && !active.some((e) => e.day === l.date)) {
        missing.push(b.reference + ' · ' + l.date);
        targets.push(b.id);
      }
    }
    detail.push({
      reference: b.reference,
      revision: b.revision,
      room: f.number,
      due: f.due,
      company: f.company,
      applied: a.applied,
      entries: rows.map((x) => x.id),
      outlets: f.charges,
    });
  }
  for (const b of list)
    if (b.arrival <= day && b.state === 'Confirmed')
      issues.push('Arrival outstanding · ' + b.reference);
  const posting = rule(c, 'folios');
  return {
    issues,
    missing,
    targets,
    charges,
    tax,
    balance,
    applied,
    pending,
    detail,
    departed,
    posting: posting.enabled && posting.nightRun,
  };
}

export async function step(c: Ctx, v: Data, kind: string) {
  const active = await calendar(c.tx, c.p);
  requireThat(
    active?.due && active.day === v.day && active.status !== 'Awaiting independent review',
    'Select the due open day before submission.',
  );
  if (kind === 'NightCarry') {
    const q = (await claims(c, v.day)).find((x) => x.id === v.claimId);
    requireThat(
      q?.eligible && !q.carried && v.evidence.trim().length >= 3,
      'Check the pending transfer, limit and evidence.',
    );
    return { claim: q.id, uncredited: q.total };
  }
  permit(nightRight(c, c.who, 'prepare'));
  const { night } = await import('./desk.js');
  const n = await night(c, v.day);
  current(n.key === v.fingerprint);
  const b = (await bookings(c)).find((x) => x.id === n.audit?.targets[0]);
  requireThat(
    n.audit?.posting && b && !n.audit.issues.length,
    'Resolve exceptions or enable eligible folio posting first.',
  );
  await lodging(c, b, 'run', v.day);
  return { booking: b.id, day: v.day };
}
