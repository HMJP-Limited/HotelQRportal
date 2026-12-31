import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { type Ctx, permit, requireThat, amount, days } from './model.js';
import { rule } from './registration-gate.js';
import { invoices } from './management-accounts.js';
import { roomRates } from '../manager/director-metrics.js';

const local = z.iso.datetime({ local: true }).refine((s) => !s.endsWith('Z'));
export const reportQuery = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('management'),
    from: z.iso.date(),
    to: z.iso.date(),
    download: z.boolean(),
  }),
  z.strictObject({ mode: z.literal('previous'), download: z.literal(false) }),
  z.strictObject({
    mode: z.literal('notice'),
    download: z.literal(false),
    reference: z.string().regex(/^[a-z0-9][a-z0-9._/-]{2,63}$/i),
    start: local,
    end: local,
  }),
]);
type Request = z.infer<typeof reportQuery>;
type Row = { title: string; note: string };
type Report = {
  title: string;
  summary: Row[];
  sections: { title: string; rows: Row[] }[];
  csv?: string;
};
const row = (title: string, value: number | string) => ({ title, note: String(value) });

async function evidence(c: Ctx, operation: string, scope: Record<string, string | number>) {
  await c.tx.auditLog.create({
    data: {
      actorId: c.who,
      actorType: 'staff',
      propertyId: c.p,
      action: 'lodging.report.' + operation,
      targetType: 'LodgingReport',
      targetId: randomUUID(),
      after: scope,
      reason: 'Restricted lodging report',
    },
  });
}

async function draft(c: Ctx, q: Exclude<Request, { mode: 'management' }>): Promise<Report> {
  const r = rule(c, 'register-reports');
  permit(c.access.reportPrepare && r.enabled && (q.mode === 'previous' || r.allowNotice));
  const now = Date.now();
  const start = new Date(q.mode === 'previous' ? now - 86400000 : q.start + '+01:00');
  const end = new Date(q.mode === 'previous' ? now : q.end + '+01:00');
  requireThat(
    c.zone === 'Africa/Lagos' && start < end && +end <= now,
    'Select a completed Lagos notice period.',
  );
  const records = await c.tx.$queryRaw<
    { role: string; arrived: Date | null; departed: Date | null; pending: boolean }[]
  >`
 select role,arrived,departed,cardinality(candidates)>0 pending from guest_register
 where property_id=${c.p} and (${r.includeVisitors} or role in ('Lead','Companion'))
 and ((arrived>=${start} and arrived<${end}) or (departed>=${start} and departed<${end}) or (arrived is null and recorded>=${start} and recorded<${end}))
 order by arrived,id limit 5001`;
  requireThat(records.length <= 5000, 'Narrow the reporting window.');
  const review = (x: (typeof records)[number]) =>
    !x.arrived || x.pending || !!(x.departed && x.departed < x.arrived);
  const fmt = (d: Date | null) => (d ? d.toLocaleString('en-GB', { timeZone: c.zone }) : '—');
  await evidence(c, 'prepare', {
    mode: q.mode,
    template: r.template,
    start: start.toISOString(),
    end: end.toISOString(),
    reference: q.mode === 'notice' ? q.reference : 'rolling',
    count: records.length,
  });
  return {
    title: r.template + ' · Masked draft · ' + fmt(start) + ' to ' + fmt(end) + ' Lagos',
    summary: [
      row('Register entries', records.length),
      row('Needs review', records.filter(review).length),
    ],
    sections: [
      {
        title: 'Arrival and departure events',
        rows: records.map((x, i) =>
          row(
            'Entry ' + (i + 1) + ' · ' + x.role,
            fmt(x.arrived) + ' → ' + fmt(x.departed) + (review(x) ? ' · Review' : ''),
          ),
        ),
      },
    ],
  };
}

export async function lodgingReport(c: Ctx, q: Request, hotelView = false): Promise<Report> {
  if (q.mode !== 'management') return draft(c, q);
  const { tx, p, zone, currency } = c;
  const { from, to, download } = q;
  const r = rule(c, 'reports');
  permit(
    c.access.reportView &&
      r.enabled &&
      (!hotelView || r.hotelView) &&
      (!download || (!hotelView && r.downloads && c.access.reportExport)),
  );
  requireThat(
    from <= to && to <= c.today && days(from, to) < 366,
    'Select up to 366 completed or current service dates.',
  );
  const money = (n: number | null) =>
    n === null
      ? '—'
      : new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(n / 100);
  const daily = await tx.$queryRaw<
    {
      day: string;
      available: number;
      blocked: number;
      sold: number;
      revenue: number;
      missing: number;
    }[]
  >`
 with dates as (select generate_series(${from}::date::timestamp,${to}::date::timestamp,'1 day')::date d),
 capacity as (
 select d,i.room,exists(select from booking_restrictions a where a.property_id=${p} and a.room=i.room and a.starts<=d and (a.ends is null or a.ends>d) and (a.cleared is null or (a.cleared at time zone ${zone})::date>d)) or (d=${c.today}::date and coalesce(i.maintenance,false)) blocked
 from dates cross join booking_room_status i join rooms u on u.id=i.room
 where i.property_id=${p} and ((u."createdAt" at time zone 'UTC') at time zone ${zone})::date<=d
 and (not ${r.approvedOnly} or (i.approved and (i.sale_from is null or d>=i.sale_from) and (i.sale_until is null or d<i.sale_until)))),
 ledger as (
 select e.booking,e.service_day d,sum(e.amount) gross from folio_entries e
 where e.property_id=${p} and e.service_day between ${from}::date and ${to}::date and e.kind in ('lodging','reverse') and e.currency=${currency}
 group by e.booking,e.service_day),
 stays as (
 select b.id,b.reference,b.price_snapshot,b.arrival,b.nightly,s."checkedOutAt" is not null and
 ((s."checkedInAt" at time zone 'UTC') at time zone ${zone})::date=((s."checkedOutAt" at time zone 'UTC') at time zone ${zone})::date
 and not exists(select from room_stays m where m."folioGroupId"=s.id) short_stay
 from hotel_bookings b join room_stays s on s.id=b.id and s.source='desk_pilot' where b.property_id=${p} and b.arrival<=${to}::date and b.departure>${from}::date),
 activity as (
 select b.id,dates.d,coalesce(l.gross,0) gross,b.price_snapshot->'lines'->(dates.d-b.arrival) line,b.nightly,
 (select m."roomId" from room_stays m where (m.id=b.id or m."folioGroupId"=b.id) and ((m."checkedInAt" at time zone 'UTC') at time zone ${zone})::date<=dates.d order by m."checkedInAt" desc,m.id desc limit 1) room
 from stays b join hotel_bookings h on h.id=b.id and h.property_id=${p} join dates on d>=b.arrival and d<h.departure
 join desk_current_segments s on s.id=b.id left join ledger l on l.booking=b.id and l.d=dates.d
 where (${r.countDayUse} or not b.short_stay) and (s."checkedOutAt" is null or ((s."checkedOutAt" at time zone 'UTC') at time zone ${zone})::date>dates.d or b.short_stay)),
 performance as (
 select a.d,count(distinct a.room) filter(where a.gross>0 or ${r.countFree} or coalesce((line->>'total')::int,nightly)>0)::int sold,
 sum(a.gross-case when a.gross>0 and not ${r.includeTax} then coalesce((line->>'tax')::int,0) else 0 end-case when a.gross>0 and not ${r.includeFees} then coalesce((line->>'fee')::int,0) else 0 end)::float8 revenue,
 count(*) filter(where a.gross<>coalesce((line->>'total')::int,nightly))::int missing
 from activity a join capacity i using(room,d) where not (${r.excludeBlocked} and i.blocked) group by a.d)
 select dates.d::text as "day",count(i.room) filter(where not (${r.excludeBlocked} and i.blocked))::int available,count(i.room) filter(where i.blocked)::int blocked,
 coalesce(s.sold,0) sold,coalesce(s.revenue,0)::float8 revenue,coalesce(s.missing,0) missing from dates left join capacity i using(d) left join performance s using(d)
 group by dates.d,s.sold,s.revenue,s.missing order by dates.d`;
  const total = (k: 'available' | 'sold' | 'revenue' | 'missing' | 'blocked') =>
    daily.reduce((n, x) => n + x[k], 0);
  const sold = total('sold'),
    available = total('available'),
    missing = total('missing'),
    revenue = total('revenue');
  const rates = roomRates(sold, available, revenue, missing);
  const invoicesDue = invoices(
    c.controls.filter((x) => x.kind !== 'TradeBill' || !!x.data.booking),
    to,
  ).filter((x) => x.side === 'Receivable' && amount(x.outstanding, true) > 0);
  const debt = (min: number, max: number) =>
    invoicesDue
      .filter((x) => days(x.due, to) >= min && days(x.due, to) <= max)
      .reduce((n, x) => n + amount(x.outstanding), 0);
  const [queue] = await tx.$queryRaw<
    {
      late: number;
      blocks: number;
      holds: number;
      funds: number;
      unsent: number;
      cancelled: number;
      missed: number;
    }[]
  >`select
 (select count(*)::int from booking_room_status i join hotel_room_work w on w.room=i.room where i.property_id=${p} and w.state='Cleaned' and w.updated<now()-${r.inspectionMinutes}::int*interval '1 minute') late,
 (select count(*)::int from booking_room_status i where i.property_id=${p} and (i.maintenance or exists(select from booking_restrictions a where a.room=i.room and a.cleared is null and a.starts<=i.today and (a.ends is null or a.ends>i.today)))) blocks,
 (select count(*)::int from hotel_bookings where property_id=${p} and state='Held' and expires>now() and expires<=now()+${r.holdMinutes}::int*interval '1 minute') holds,
 (select count(*)::int from folio_pending where property_id=${p})+(select count(*)::int from folio_incidents where property_id=${p})+(select count(*)::int from folio_entries e left join store_effective24 j on j.property_id=e.property_id and j.event=case when e.kind='settle' then 'departure/'||substr(e.source,8)||'/payment' else e.source end where e.property_id=${p} and e.kind in ('advance','settle') and j.amount is distinct from e.amount) funds,
 (select count(*)::int from firs_invoice_records f join orders o on o.id=f."orderId" where o."propertyId"=${p} and o."roomStayId" is not null and f.status in ('pending','failed')) unsent,
 (select count(*)::int from hotel_bookings b where property_id=${p} and state='Cancelled' and case when ${r.cancelByArrival} then b.arrival else (select max((e.created at time zone ${zone})::date) from hotel_evidence e where e.property_id=${p} and e.operation='Cancel' and e.request#>>'{fields,booking}'=b.id) end between ${from}::date and ${to}::date) cancelled,
 (select count(*)::int from hotel_bookings where property_id=${p} and state='No-show' and arrival between ${from}::date and ${to}::date) missed`;
  const exceptions = await tx.$queryRaw<{ title: string; note: string }[]>`
 select * from (
 select 'Inspection overdue' title,'Room '||i.number||' · '||floor(extract(epoch from (now()-w.updated))/60)::text||' minutes' note from booking_room_status i join hotel_room_work w on w.room=i.room
 where i.property_id=${p} and w.state='Cleaned' and w.updated<now()-${r.inspectionMinutes}::int*interval '1 minute'
 union all select 'Blocked room','Room '||i.number from booking_room_status i where i.property_id=${p} and (i.maintenance or exists(select from booking_restrictions a where a.room=i.room and a.cleared is null and a.starts<=i.today and (a.ends is null or a.ends>i.today)))
 union all select 'Expiring hold','Room '||u.number||' · '||to_char(b.expires at time zone ${zone},'HH24:MI') from hotel_bookings b join rooms u on u.id=b.room where b.property_id=${p} and b.state='Held' and b.expires>now() and b.expires<=now()+${r.holdMinutes}::int*interval '1 minute'
 union all select 'Unverified funds',q.method||' · '||to_char(q.created at time zone ${zone},'YYYY-MM-DD HH24:MI') from folio_pending q where q.property_id=${p}
 union all select 'Receipt mismatch',e.kind||' · '||e.service_day::text from folio_entries e left join store_effective24 j on j.property_id=e.property_id and j.event=case when e.kind='settle' then 'departure/'||substr(e.source,8)||'/payment' else e.source end where e.property_id=${p} and e.kind in ('advance','settle') and j.amount is distinct from e.amount
 ) details order by title,note limit 100`;
  const shifts = c.controls.filter(
    (x) =>
      x.kind === 'ReceptionDrawer' &&
      x.data.closed &&
      x.data.difference === 'Yes' &&
      new Date(x.data.closed).toLocaleDateString('sv-SE', { timeZone: zone }) >= from &&
      new Date(x.data.closed).toLocaleDateString('sv-SE', { timeZone: zone }) <= to,
  );
  const pending = c.controls.filter(
    (x) => x.kind === 'FiscalStatus' && ['Pending', 'Rejected', 'Failed'].includes(x.data.status),
  ).length;
  const summary = [
    row('Sold / available', sold + ' / ' + available),
    row('Occupancy', rates.occupancy === null ? '—' : (rates.occupancy * 100).toFixed(2) + '%'),
    row('Posted room revenue', money(revenue)),
    row('ADR', money(rates.adr)),
    row('RevPAR', money(rates.revpar)),
    row('Lodging debt', money(debt(-Infinity, Infinity))),
  ];
  const sections = [
    {
      title: 'Service dates',
      rows: daily.map((d) =>
        row(
          d.day,
          d.sold +
            ' / ' +
            d.available +
            ' · ' +
            money(d.revenue) +
            ' · ' +
            d.blocked +
            ' blocked · ' +
            d.missing +
            ' unmatched charges',
        ),
      ),
    },
    {
      title: 'Debtor ageing at ' + to,
      rows: [
        row('Current', money(debt(-Infinity, 0))),
        row('1–30 days', money(debt(1, 30))),
        row('31–60 days', money(debt(31, 60))),
        row('61–90 days', money(debt(61, 90))),
        row('Over 90 days', money(debt(91, Infinity))),
      ],
    },
    {
      title: 'Period checks',
      rows: [
        row('Missing or mismatched nights', missing),
        row('Blocked room nights', total('blocked')),
        row('Cancellations', queue.cancelled),
        row('No-shows', queue.missed),
        row('Shifts with variance', shifts.length),
        ...['cash', 'pos', 'bank', 'online'].map((k) =>
          row(
            k + ' variance',
            money(shifts.reduce((n, x) => n + Number(x.data[k + 'Variance'] || 0), 0)),
          ),
        ),
      ],
    },
    { title: 'Operational detail · first 100', rows: exceptions },
    {
      title: 'Current queues',
      rows: [
        row('Late inspections', queue.late),
        row('Blocked rooms', queue.blocks),
        row('Expiring holds', queue.holds),
        row('Unmatched funds and incidents', queue.funds),
        row('Unsent room invoices', queue.unsent),
        row('Fiscal reviews outstanding', pending),
      ],
    },
  ];
  const result: Report = {
    title:
      'Lodging · ' +
      from +
      ' to ' +
      to +
      (missing ? ' · Provisional, reconcile missing charges' : ''),
    summary,
    sections,
  };
  if (download) {
    await evidence(c, 'export', { from, to, scope: 'summary', format: 'CSV' });
    result.csv = [
      'From,Through,Metric,Value',
      ...summary.map((x) =>
        [from, to, x.title, x.note].map((v) => '"' + v.replaceAll('"', '""') + '"').join(','),
      ),
    ].join('\r\n');
  }
  return result;
}
