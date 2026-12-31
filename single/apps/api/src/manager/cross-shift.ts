import type { Prisma } from '@prisma/client';
type Check = {
  source: string;
  subject: string;
  category: string;
  group: string;
  detail: string;
  at?: Date;
  urgent?: boolean;
  order?: string;
  split?: boolean;
  due?: number;
  currency?: string;
};
// This is a current exception register, independent of the date-bound sales report.
// Never aggregate money across the one-to-many ticket and payment joins.
export async function crossShift(
  tx: Prisma.TransactionClient,
  p: string,
  rights: string[],
  owner: boolean,
  now: Date,
) {
  const checks: Check[] = [];
  const sales = rights.includes('sales'),
    service = rights.includes('service');
  if (!sales && !service && !owner) return;
  if (sales || service) {
    const orders = await tx.$queryRaw<
      {
        id: string;
        number: string;
        site: string;
        at: Date;
        currency: string;
        due: number;
        captured: Date | null;
        ordered: string | null;
        routes: string | null;
        missing: boolean;
        waiting: string | null;
        placed: boolean;
      }[]
    >`
 select o.id,o.number,a."nameI18n"->>'en' site,o."placedAt" at,o.currency,
 case when ${sales} then coalesce(f.due,0)::float8 else 0 end due,
 case when ${sales} then pay.captured end captured,
 coalesce(actor.name,creator.name) ordered,
 case when ${service} then s.routes end routes,
 ${service} and coalesce(s.missing,false) missing,
 case when ${service} then prep.waiting end waiting,
 o.status='placed' and o."deliveredAt" is null as placed
 from active_orders o join outlets a on a.id=o."outletId" and a."propertyId"=o."propertyId"
 left join order_financial_checks f on ${sales} and f.id=o.id and f."propertyId"=o."propertyId"
 left join order_events e on e."orderId"=o.id and e.revision=1 and e."actorType"='staff' and e."fromStatus" is null
 left join users actor on actor.id=e."actorId" left join users creator on creator.id=o."createdByStaff"
 left join lateral(select max(coalesce(x."paidAt",x."capturedAt",x."createdAt")) captured from payments x where ${sales} and x."orderId"=o.id and x.status='captured') pay on true
 left join lateral(select string_agg(distinct concat(b."nameI18n"->>'en',' / ',coalesce(u.name,'receiver missing')),', ') routes,bool_or(u.id is null) missing from split_sales l join outlets b on b.id=l.destination and b."propertyId"=o."propertyId" left join users u on u.id=l.staff_id where ${service} and l.order_id=o.id and l.destination<>o."outletId") s on true
 left join lateral(select string_agg(distinct concat(b."nameI18n"->>'en',' · ',t.stage,' · print ',t.print_state),', ') waiting from prep_tickets t join outlets b on b.id=t.destination and b."propertyId"=o."propertyId" where ${service} and t.order_id=o.id and t.archived_at is null and t.stage not in ('cancelled','ready','completed')) prep on true
 where o."propertyId"=${p} and not o."isSynthetic" and o.status not in ('cancelled','voided','expired','refunded','cart_pending')
 and ((${sales} and o."paymentMethod"<>'owner_internal' and (f.due>0 or (o.status='placed' and o."deliveredAt" is null and pay.captured is not null))) or (${service} and (s.missing or prep.waiting is not null)))
 order by o."placedAt",o.id`;
    for (const r of orders) {
      const aged = now.getTime() - r.at.getTime() >= 86400000;
      const due = r.due > 0,
        paid = r.captured && r.placed;
      const detail = [
        r.ordered ? 'Ordered by ' + r.ordered : 'Origin staff unconfirmed',
        r.routes,
        r.waiting && r.waiting + ' · Verify preparation before reprint',
        due && r.currency + ' ' + (r.due / 100).toFixed(2) + ' due · Match settlements first',
        paid && 'Capture recorded · Confirm service before closing',
        aged && 'Over 24 hours',
      ]
        .filter(Boolean)
        .join(' · ');
      checks.push({
        source: 'review/order/' + r.id,
        order: r.number,
        split: !!r.routes,
        at: r.at,
        category: due || paid ? 'Settlement' : 'Service',
        group: due
          ? 'Balance due'
          : r.missing
            ? 'Missing receiver'
            : r.waiting
              ? 'Preparation'
              : 'Captured, still placed',
        subject: (r.number + ' · ' + r.site).slice(0, 200),
        detail,
        urgent: aged || r.missing || due,
        ...(sales ? { due: r.due, currency: r.currency } : {}),
      });
    }
  }
  if (sales) {
    // A closeout is frozen evidence. Flag missing snapshots and unmatched receipts
    // without recomputing a historic drawer or changing a payment.
    checks.push(
      ...(await tx.$queryRaw<Check[]>`
    with activity as (
      select o."outletId" outlet,a."nameI18n"->>'en' site,x.id,
        (coalesce(x."paidAt",x."capturedAt",x."createdAt") at time zone 'UTC' at time zone h."timeZone")::date localday,
        (now() at time zone h."timeZone")::date today,
        exists(select from settlement_lines l where l."paymentId"=x.id and l."outletId"=o."outletId" and l.currency=x.currency) matched
      from payments x join active_orders o on o.id=x."orderId" join outlets a on a.id=o."outletId"
      join properties h on h.id=o."propertyId"
      where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and x.status='captured'
    ), batches as (
      select outlet,site,localday,count(*) receipts,count(*) filter(where not matched) unmatched
      from activity where localday<today group by outlet,site,localday
    )
    select concat('finance/',outlet,'/',localday) source,concat(site,' · ',localday) subject,
    'Settlement' category,'Closeout' as "group",true urgent,
    concat(receipts,' captured · ',unmatched,' without settlement link · ',c.n,' daily close records. Compare till, cash, transfers, postings and terminal evidence. A missing link alone does not prove loss.') detail
    from batches b cross join lateral(select count(*) n from pos_closeouts z where z."propertyId"=${p} and z."outletId"=b.outlet and z.kind='day' and z.snapshot->>'reportDate'=b.localday::text)c
    where b.unmatched>0 or c.n=0 order by localday,site`),
    );
  }
  if (owner) {
    checks.push(
      ...(await tx.$queryRaw<Check[]>`
      select 'support/'||id source, concat(kind,' · ',coalesce(order_number,'No order number')) subject,
      'Service' category,'Staff requests' as "group", created_at at,
      created_at<now()-interval '24 hours' urgent,
      'Check the original request and evidence with the authorised reviewer. Closing this follow-up does not approve the request.' detail
      from staff_support_requests where property_id=${p} and state='open' order by created_at`),
    );
    const [m] = await tx.$queryRaw<Record<string, number>[]>`select
 (select count(*)::int from booking_room_status where property_id=${p} and approved) rooms,
 (select count(*)::int from booking_room_status where property_id=${p} and not approved) pending,
 (select count(*)::int from workforce_records where property_id=${p}) hr,
 (select count(*)::int from payroll_dispatch where property_id=${p}) payroll,
 (select count(*)::int from workforce_clock_events where property_id=${p}) punches,
 (select count(*)::int from report_schedules where "propertyId"=${p} and status='paused') paused,
 (select count(*)::int from report_runs where "propertyId"=${p}) runs,
 (select count(*)::int from webhook_subscriptions where "propertyId"=${p} and status='active') hooks,
 (select count(*)::int from executive_monthly_caps where property_id=${p}) caps,
 (select count(*)::int from store_sessions where property_id=${p} and closed_at is not null) store,
 (select count(*)::int from expenses where "propertyId"=${p}) expenses,
 (select count(*)::int from staff_support_requests where property_id=${p} and state='open') support,
 (select count(*)::int from users where "propertyId"=${p} and status='active' and "isTestAccount") tests,
 (select count(*)::int from users where "propertyId"=${p} and status='invited') invited,
 (select count(*)::int from breakfast_register r where r."propertyId"=${p} and r."serviceDate" < (now() at time zone (select "timeZone" from properties where id=${p}))::date and not exists(select from breakfast_close c where c."propertyId"=r."propertyId" and c."serviceDate"=r."serviceDate")) breakfast`;
    if (m) {
      const add = (key: string, title: string, detail: string, category = 'Handover') =>
        checks.push({
          source: 'readiness/' + key,
          category,
          group: 'Readiness',
          subject: title,
          detail,
        });
      if (!m.rooms || m.pending)
        add(
          'rooms',
          'Room release',
          m.rooms +
            ' approved · ' +
            m.pending +
            ' unapproved. Inspect, confirm rates and capacity, test concurrent holds and reconcile a full stay before release.',
          'Rooms',
        );
      if (!m.hr || !m.payroll)
        add(
          'payroll',
          'Payroll launch',
          m.hr +
            ' workforce records · ' +
            m.payroll +
            ' dispatch records. Obtain signed grades and run an independently reconciled parallel month.',
        );
      if (!m.punches)
        add(
          'attendance',
          'Attendance',
          'No clock events. Test overnight shifts, repeated punches and offline replay.',
        );
      if (m.paused || !m.runs)
        add(
          'reports',
          'Report delivery',
          m.paused +
            ' paused schedules · ' +
            m.runs +
            ' report runs. Validate recipients and confirm trial delivery.',
        );
      if (!m.hooks)
        add(
          'events',
          'External events',
          'No active subscriptions. Test signed delivery, replay and revocation before activation.',
        );
      if (!m.caps)
        add(
          'caps',
          'Executive limits',
          'No monthly caps recorded. Document unlimited access or approve limits.',
        );
      if (!m.store)
        add(
          'store',
          'Store close',
          'No closed store sessions. Check receipt, issue, transfer, loss and independent close.',
          'Stock',
        );
      if (!m.expenses)
        add(
          'accounts',
          'Accounting setup',
          'No expenses recorded. Rehearse approval, opening balances, trial balance and period lock.',
          'Settlement',
        );
      if (m.tests || m.invited)
        add(
          'accounts-access',
          'Account review',
          m.tests +
            ' active test accounts · ' +
            m.invited +
            ' invitations. Verify continued need and access scope.',
        );
      if (m.support)
        add(
          'support',
          'Staff support',
          m.support + ' open requests. Confirm the owner and resolution deadline.',
          'Service',
        );
      if (m.breakfast)
        add(
          'breakfast',
          'Breakfast close',
          m.breakfast +
            ' prior register rows without a daily close. Verify shift dates and reconcile once.',
          'Settlement',
        );
    }
    const devices = await tx.$queryRaw<
      Check[]
    >`select 'device/'||d.id as source,'Equipment' category,'Terminal' as "group",coalesce(d.terminal->>'name',right(d.id,6)) subject,t."seenAt" at,true urgent,concat(coalesce(t.version,'Unknown version'),' → ',coalesce(t.target,'No target'),case when t."seenAt" is null or t."seenAt"<now()-interval '24 hours' then ' · Offline or stale' else '' end,' · Verify outbox, till and printer before restart') detail from staff_devices d left join pos_updates t on t."deviceId"=d.id where d."propertyId"=${p} and d.status='approved' and d.platform='windows' and (t."seenAt" is null or t."seenAt"< now()-interval '24 hours' or (t.target is not null and t.version is distinct from t.target)) order by t."seenAt" nulls first`;
    checks.push(...devices);
  }
  return checks.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}
