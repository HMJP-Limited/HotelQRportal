import {
  visibleQueues,
  defaultDeskTiming,
  type DeskDetail,
  type DeskBooking,
  type QueuePage,
  type QueueItem,
  type QueueQuery,
  type QueueFilters,
} from '@hotelqr/contracts';
import { permit, type Tx } from '../foundation/model.js';
import { deskFolios } from '../foundation/desk.js';

type WorkRow = QueueItem & QueueFilters;
type Room = {
  room: string;
  number: string;
  floor: string | null;
  category: string | null;
  cleaning: string;
  updated: Date | null;
  worker: string | null;
  workerId: string | null;
  blockUpdated: Date | null;
  maintenance: boolean;
  approved: boolean;
  occupied: boolean;
  expected: Date | null;
  checkout: string | null;
  blockStart: Date | null;
};
type Reservation = {
  partySize: number | null;
  id: string;
  room: string;
  reference: string;
  revision: number;
  owner: string | null;
  clerk: string | null;
  source: string;
  arrival: string;
  departure: string;
  state: string;
  expires: Date | null;
  due: Date | null;
  remaining: string;
  pending: boolean;
  paid: boolean;
};
const iso = (date: Date | null) => date?.toISOString() ?? null;
const local = (date: Date) => new Date(date.getTime() + 3600000).toISOString().slice(0, 10);
const start = (date: string) => new Date(date + 'T00:00:00+01:00');
const plus = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60000);

function guidance(
  b: Reservation,
  r: Room,
  manage: boolean,
  finance: boolean,
  today: string,
  balance: number | null,
  blocked: boolean,
  free: boolean,
): [string, string, DeskDetail['operation']?] {
  if (!manage) return ['View only', 'Ask an authorised receptionist to make changes.'];
  if (b.state === 'Enquiry')
    return [
      'Review availability',
      'Convert the enquiry after checking the latest quote.',
      'Convert',
    ];
  if (!['Held', 'Confirmed', 'In house'].includes(b.state))
    return ['View history', 'This record is no longer open.'];
  if (b.pending)
    return [
      'Request finance review',
      'A receipt or refund is awaiting approval. Do not count it as settled.',
    ];
  if (b.state === 'In house') {
    if (blocked)
      return ['Review folio', 'Finance must reconcile the posting or stay details first.'];
    if (balance !== 0)
      return [
        'Review outstanding balance',
        'Finance must verify the exact settlement before departure.',
      ];
    return finance
      ? [
          'Settle folio and check out',
          'Confirm the current folio and departure reference.',
          'Departure',
        ]
      : ['Request checkout', 'An authorised finance operator must complete checkout.'];
  }
  if (b.state === 'Confirmed' && b.arrival < today)
    return b.paid
      ? ['Request refund review', 'An advance prevents no-show release.']
      : ['Review no-show', 'Confirm non-arrival before releasing inventory.', 'NoShow'];
  if (!r.approved || r.maintenance || r.blockStart)
    return ['Review room assignment', 'Inventory approval or maintenance blocks this room.'];
  if (b.state === 'Held')
    return free
      ? [
          'Confirm hold',
          'Confirm before expiry. Availability is checked again on submission.',
          'Confirm',
        ]
      : ['Review hold', 'The room is unavailable for the reserved interval.'];
  if (b.arrival > today) return ['Review reservation', 'Check-in opens on the arrival date.'];
  if (r.occupied) return ['Check departure', 'The previous stay has not checked out.'];
  if (r.cleaning !== 'Released')
    return [
      'Request inspection',
      'Cleaning and independent release are required before admission.',
    ];
  if (!free)
    return ['Review availability', 'A sale restriction, stay or turnover window blocks admission.'];
  if (balance !== null && balance > 0)
    return [
      'Review payment',
      'An outstanding balance remains. Confirm payment terms with finance before admission.',
    ];
  return ['Register arrival', 'Verify guest details and occupancy before check-in.', 'Arrival'];
}

export async function receptionWork(
  tx: Tx,
  p: string,
  actor: string,
  manage: boolean,
  finance: boolean,
  today: string,
  now: Date,
  input: QueueQuery,
  selected: DeskBooking | null,
  timing = defaultDeskTiming,
) {
  const queue = input.queue;
  const queues = visibleQueues(manage);
  permit(!queue || queues.includes(queue));
  const rows: WorkRow[] = [];
  const add = (
    id: string,
    title: string,
    detail: string,
    owner: string | null,
    due: Date | null,
    filters: QueueFilters,
    booking?: string,
  ) => {
    rows.push({
      id,
      title,
      detail,
      owner,
      due: iso(due),
      overdue: !!due && due <= now,
      ...filters,
      booking,
    });
  };
  const work = queue === 'Cleaning' || queue === 'Repairs';
  if (queue === 'Handovers') {
    // Property-wide front desk roles can read the shift desk. Restrict guest complaints to direct participants.
    const notes = await tx.$queryRaw<
      {
        id: string;
        title: string;
        note: string;
        owner: string | null;
        clerk: string | null;
        ends: Date | null;
        created: Date;
        urgent: boolean;
      }[]
    >`
 select d.id,d.title,d.note,u.name owner,d.assignee clerk,d.ends,d.created,d.urgent
 from staff_desk_items d join outlets o on o.id=d.outlet_id and o."propertyId"=d.property_id and o.status='active'
 left join users u on u.id=d.assignee
 where d.property_id=${p} and d.kind='handover' and d.status in ('open','acknowledged')
 and (not d.guest_complaint or d.author=${actor} or d.assignee=${actor})`;
    for (const n of notes) {
      const due = n.ends ?? plus(n.created, timing.handoverMinutes);
      add(n.id, n.title, (n.urgent ? 'Urgent · ' : '') + n.note, n.owner, due, {
        date: local(due),
        clerk: n.clerk ?? '',
      });
    }
  }
  const bookings = !!queue && !work && queue !== 'Handovers';
  let detail: DeskDetail | undefined;
  if (work || bookings || selected) {
    const rooms = await tx.$queryRaw<Room[]>`
 select v.room,v.number,v.floor,coalesce(v.category,t.data->>'type') category,v.cleaning,coalesce(w.opened_at,w.updated) updated,u.name worker,w.worker as "workerId",
 h.updated as "blockUpdated",v.maintenance,v.approved,v.occupied,v.expected_at expected,nullif(v.departure_time,time '00:00')::text checkout,
 (select min(m.starts)::timestamp at time zone 'Africa/Lagos' from booking_restrictions m where m.property_id=v.property_id and m.room=v.room and m.cleared is null and m.starts<=${today}::date) as "blockStart"
 from booking_room_status v left join hotel_room_work w on w.property_id=v.property_id and w.room=v.room
 left join users u on u.id=w.worker left join hotel_controls t on t.property_id=v.property_id and t.kind='RoomType' and t.code=v.room
 left join hotel_controls h on h.property_id=v.property_id and h.kind='RoomBlock' and h.code=v.room
 where v.property_id=${p} and (${work || bookings} or v.room=(select room from hotel_bookings where property_id=${p} and id=${selected?.id ?? null}))`;
    const byRoom = new Map(rooms.map((r) => [r.room, r]));
    const place = (r: Room) => ({ floor: r.floor ?? '', category: r.category ?? '' });
    if (queue === 'Cleaning')
      for (const r of rooms) {
        const due =
          r.cleaning === 'Released' || !r.updated ? null : plus(r.updated, timing.cleanMinutes);
        add(
          r.room,
          'Room ' + r.number,
          r.cleaning === 'Cleaned' ? 'Awaiting inspection' : r.cleaning,
          r.worker,
          due,
          { ...place(r), date: due ? local(due) : today, clerk: r.workerId ?? '' },
        );
      }
    if (queue === 'Repairs') {
      const restrictions = await tx.$queryRaw<
        {
          id: string;
          room: string;
          starts: string;
          ends: string | null;
          stage: string | null;
          severity: string | null;
          engineer: string | null;
          eta: Date | null;
        }[]
      >`select m.id,m.room,m.starts::text,m.ends::text,h.data->>'stage' stage,h.data->>'severity' severity,u.name engineer,
 (h.data->>'eta')::timestamp at time zone prop."timeZone" eta
 from booking_restrictions m join properties prop on prop.id=m.property_id
 left join hotel_controls h on h.property_id=m.property_id and h.kind='RepairOrder' and h.code=m.id
 left join users u on u.id=h.data->>'engineer'
 where m.property_id=${p} and m.cleared is null`;
      for (const m of restrictions) {
        const r = byRoom.get(m.room);
        if (!r) continue;
        const due = m.eta ?? (m.ends ? start(m.ends) : plus(start(m.starts), timing.repairMinutes));
        add(
          m.id,
          'Room ' + r.number,
          m.stage
            ? m.severity + ' · ' + m.stage + ' · From ' + m.starts
            : 'Repair from ' +
                m.starts +
                ' · ' +
                (m.starts > today ? 'Scheduled' : 'Release inspection required'),
          m.engineer,
          due,
          { ...place(r), date: m.starts },
        );
      }
      for (const r of rooms)
        if (r.maintenance) {
          const block = r.blockUpdated;
          add(
            r.room,
            'Room ' + r.number,
            'Maintenance block',
            null,
            block ? plus(block, timing.repairMinutes) : null,
            { ...place(r), date: block ? local(block) : today },
          );
        }
    }
    if (bookings || selected) {
      const list = await tx.$queryRaw<Reservation[]>`
 select b.id,b.reference,b.revision,b.party_size as "partySize",b.source,b.room,b.arrival::text,b.departure::text,b.expires,
 coalesce(b.responsible,e.actor) clerk,u.name owner,
 case when s."checkedOutAt" is not null then 'Departed' when s.id is not null then 'In house'
 when b.state='Held' and b.expires<=${now} then 'Expired' else b.state end state,
 (coalesce((b.price_snapshot->>'total')::bigint,b.nightly::bigint*(b.departure-b.arrival))-b.deposit)::text remaining,
 b.deposit>0 paid, least(f.due,fp.transfer_due) due,(f.pending or fp.pending) pending
 from hotel_bookings b left join desk_current_segments s on s.id=b.id and s."roomId"=b.room
 left join hotel_evidence e on e.property_id=b.property_id and e.id=b.id and e.operation='Hold'
 left join users u on u.id=coalesce(b.responsible,e.actor)
 cross join lateral (select count(*)>0 pending,min(due) filter(where data->>'account'='Bank' and data->>'direction'='Receipt') due
 from hotel_requests where property_id=b.property_id and kind='Deposit' and state in ('Pending','Endorsed') and data->>'booking'=b.id) f
 cross join lateral (select count(*)>0 pending,
 min(cl.created+make_interval(mins=>coalesce(((hc.data->>'json')::jsonb->>'remindMinutes')::int,5))) filter(where cl.method='transfer') transfer_due
 from folio_pending cl left join hotel_controls hc on hc.property_id=cl.property_id and hc.kind='GuestPolicy' and hc.code='receipts'
 where cl.property_id=b.property_id and cl.booking=b.id) fp
 where b.property_id=${p} and (b.id=${selected?.id ?? null} or (${bookings} and b.state in ('Held','Confirmed') and s."checkedOutAt" is null))`;
      const { baseCurrency: currency } = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: { baseCurrency: true },
      });
      const folios = new Map(
        (manage && (queue === 'Outstanding balances' || selected?.state === 'In house')
          ? await deskFolios(
              { tx, p, currency },
              queue === 'Outstanding balances' ? undefined : selected?.id,
            )
          : []
        ).map((f) => [f.id, f]),
      );
      for (const b of list) {
        const r = byRoom.get(b.room);
        if (!r) continue;
        const inside = b.state === 'In house',
          confirmed = b.state === 'Confirmed';
        const folio = folios.get(b.id);
        const balance = manage
          ? inside
            ? (folio?.due ?? null)
            : confirmed
              ? Number(b.remaining)
              : null
          : null;
        const checkout =
          r.expected ??
          (r.checkout
            ? new Date(b.departure + 'T' + r.checkout + '+01:00')
            : plus(start(b.departure), 1440));
        if (selected?.id === b.id) {
          const available =
            manage &&
            b.arrival >= today &&
            (b.state === 'Held' || (confirmed && b.arrival === today))
              ? await tx.$queryRaw<
                  unknown[]
                >`select id from booking_available(${p},${b.room},${b.arrival}::date,${b.departure}::date,null,null,${b.id},null,${confirmed ? 'arrival' : 'overnight'})`
              : [];
          const [action, explanation, operation] = guidance(
            b,
            r,
            manage,
            finance,
            today,
            balance,
            !folio || folio.blocked,
            !!available.length,
          );
          detail = {
            action,
            operation,
            explanation,
            owner: b.owner,
            revision: b.revision,
            partySize: b.partySize,
            source: b.source,
            readiness: r.cleaning + (r.maintenance || r.blockStart ? ' · Repair block' : ''),
            transfer: manage && !!b.due,
            balance,
            currency,
            expires: b.state === 'Held' ? iso(b.expires) : null,
          };
        }
        if (!bookings) continue;
        let date: string,
          due: Date,
          label = b.state;
        switch (queue) {
          case 'Arrivals':
            if (!confirmed || b.arrival > (input.date || today)) continue;
            date = b.arrival;
            due = plus(start(date), 1440);
            label = r.maintenance || r.blockStart ? 'Repair block' : r.cleaning;
            break;
          case 'Departures':
            if (!inside || local(r.expected ?? start(b.departure)) > (input.date || today))
              continue;
            date = r.expected ? local(r.expected) : b.departure;
            due = checkout;
            break;
          case 'In-house':
            if (!inside) continue;
            due = checkout;
            date = r.expected ? local(r.expected) : b.departure;
            break;
          case 'Expiring holds':
            if (b.state !== 'Held' || !b.expires || b.expires > plus(now, timing.holdMinutes))
              continue;
            due = b.expires;
            date = local(due);
            break;
          case 'Pending transfers':
            if (!b.due) continue;
            due = b.due;
            date = local(due);
            label = 'Awaiting verification';
            break;
          case 'Outstanding balances':
            if (balance === null || balance <= 0) continue;
            due = inside ? checkout : plus(start(b.arrival), 1440);
            date = inside ? (r.expected ? local(r.expected) : b.departure) : b.arrival;
            label =
              currency +
              ' ' +
              (balance / 100).toFixed(2) +
              (folio?.blocked ? ' · Check postings' : '');
            break;
          default:
            continue;
        }
        add(
          b.id,
          b.reference + ' · Room ' + r.number,
          label + ' · ' + b.source,
          b.owner,
          due,
          { ...place(r), source: b.source, clerk: b.clerk ?? '', date },
          b.id,
        );
      }
    }
  }
  if (!queue) return { detail };
  const options = (key: 'floor' | 'source' | 'category' | 'clerk') =>
    Array.from(
      new Map(
        rows.flatMap((r) => {
          const value = r[key];
          return value ? [[value, key === 'clerk' ? r.owner || value : value] as const] : [];
        }),
      ),
      ([value, label]) => ({ value, label }),
    ).sort((a, b) => a.label.localeCompare(b.label));
  const choices = {
    floor: options('floor'),
    category: options('category'),
    source: options('source'),
    clerk: options('clerk'),
  };
  const filtered = rows.filter(
    (r) =>
      (!input.date || input.date === r.date) &&
      (!input.floor || input.floor === r.floor) &&
      (!input.source || input.source === r.source) &&
      (!input.clerk || input.clerk === r.clerk) &&
      (!input.category || input.category === r.category),
  );
  filtered.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      (a.due ?? 'Z').localeCompare(b.due ?? 'Z') ||
      a.id.localeCompare(b.id),
  );
  const page = Math.min(input.page ?? 0, Math.max(0, Math.ceil(filtered.length / 50) - 1));
  const result: QueuePage = {
    queues,
    choices,
    page,
    total: filtered.length,
    rows: filtered.slice(page * 50, page * 50 + 50),
  };
  return { detail, work: result };
}
