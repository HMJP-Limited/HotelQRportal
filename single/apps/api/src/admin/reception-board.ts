import {
  shiftDay,
  type RoomEvent,
  type RoomTile,
  type RoomBoard,
  type DeskQuote,
} from '@hotelqr/contracts';
import { z } from 'zod';
import { type Tx, type Ctx, current, requireThat } from '../foundation/model.js';
import { quotes, pricedRooms, quoteQuery } from '../foundation/availability.js';
import { bookings } from '../foundation/booking-lifecycle.js';

export const compareQuery = quoteQuery
  .extend({
    booking: z.string().uuid().optional(),
    revision: z.coerce.number().int().positive().optional(),
  })
  .strict();
export async function compareOffers(c: Ctx, q: z.infer<typeof compareQuery>): Promise<DeskQuote> {
  const b = q.booking ? (await bookings(c)).find((x) => x.id === q.booking) : undefined;
  if (q.booking) {
    current(b && b.revision === q.revision && ['Confirmed', 'Held', 'Enquiry'].includes(b.state));
    requireThat(
      !b?.financePending,
      'Complete the pending finance review before changing this reservation.',
    );
  }
  const offers = await quotes(c, q, undefined, b?.id);
  // Amendments use the existing quotation fingerprint, while holds include inventory version.
  const displayed = b
    ? pricedRooms(
        c,
        Array.from(new Map(offers.map((o) => [o.room, { id: o.room, number: o.number }])).values()),
        q.start,
        q.end,
        q.guests,
      )
    : [];
  return {
    currency: c.currency,
    original: b?.total ?? null,
    offers: offers.map((o) => ({
      room: o.room,
      number: o.number,
      plan: o.plan,
      total: o.price.total,
      restricted: !!o.price.requiresApproval,
      version: b
        ? displayed.find((x) => x.room === o.room && x.plan === o.plan)!.quoteVersion
        : o.quoteVersion,
    })),
  };
}
type Entry = RoomEvent & { room: string };
export async function roomBoard(
  tx: Tx,
  p: string,
  start: string,
  days: number,
  order: string,
  today: string,
): Promise<RoomBoard> {
  const end = shiftDay(start, days);
  const tiles = await tx.$queryRaw<Omit<RoomTile, 'events' | 'next'>[]>`
 select v.room id,v.number,v.floor,v.category,coalesce(v.approved,false) approved,v.cleaning,v.occupied,
 (v.maintenance is true or exists(select 1 from booking_restrictions m where m.property_id=v.property_id and m.room=v.room and m.starts<=${today}::date and m.cleared is null)) blocked
 from booking_room_status v where v.property_id=${p}`;
  const rooms = new Map(tiles.map((r) => [r.id, { ...r, events: [], next: null } as RoomTile]));
  const events = await tx.$queryRaw<Entry[]>`
 with reservations as (
 select b.room,b.id booking,b.reference,b.state kind,b.arrival::text start,b.departure::text "end",b.expires,
 row_number() over(partition by b.room,b.arrival>=${today}::date order by b.arrival,b.reference) rank
 from hotel_bookings b where b.property_id=${p} and
 (b.state='Confirmed' or (b.state='Held' and b.expires>statement_timestamp()))
 and not exists(select from desk_current_segments s where s.id=b.id and s."roomId"=b.room))
 select room,booking,reference,kind,start,"end",expires,null::text label from reservations
 where (start<${end} and "end">${start}) or (rank=1 and start>=${today})
 union all
 select s."roomId",b.id,b.reference,'Occupied',to_char(s."checkedInAt" at time zone 'Africa/Lagos','YYYY-MM-DD HH24:MI'),
 case when s."checkedOutAt" is not null then to_char(s."checkedOutAt" at time zone 'Africa/Lagos','YYYY-MM-DD HH24:MI')
 when v.expected_at>now() then to_char(v.expected_at at time zone 'Africa/Lagos','YYYY-MM-DD HH24:MI')
 when v.expected_at is null and b.departure>${today}::date then b.departure::text end,null,
 case when s."checkedOutAt" is null then 'Open stay · end estimated' else 'Checked out' end
 from room_stays s join booking_room_status v on v.room=s."roomId" and v.property_id=${p}
 left join hotel_bookings b on b.property_id=v.property_id and b.id=coalesce(s."folioGroupId",s.id)
 where s."checkedInAt"<(${end}::date::timestamp at time zone 'Africa/Lagos')
 and (s."checkedOutAt" is null or s."checkedOutAt">(${start}::date::timestamp at time zone 'Africa/Lagos'))
 union all
 select m.room,null,null,'Blocked',m.starts::text,case when m.cleared is not null then to_char(m.cleared at time zone 'Africa/Lagos','YYYY-MM-DD HH24:MI')
 when m.ends>${today}::date then m.ends::text end,null,case when m.cleared is not null then 'Cleared' else 'Repair · inspection required' end
 from booking_restrictions m where m.property_id=${p} and m.starts<${end}::date and (m.cleared is null or m.cleared>(greatest(m.starts,${start}::date)::timestamp at time zone 'Africa/Lagos'))
 union all
 select code,null,null,'Blocked',to_char(updated at time zone 'Africa/Lagos','YYYY-MM-DD HH24:MI'),null,null,'Maintenance'
 from hotel_controls where property_id=${p} and kind='RoomBlock' and data->>'condition'='Maintenance'
 order by start,room`;
  for (const { room, ...event } of events) {
    const tile = rooms.get(room);
    if (!tile) continue;
    if (!tile.next && event.start >= today && ['Held', 'Confirmed'].includes(event.kind))
      tile.next = event;
    if (event.start < end && (!event.end || event.end > start)) tile.events.push(event);
  }
  const compare = new Intl.Collator('en-NG', { numeric: true });
  return {
    start,
    end,
    days,
    rooms: [...rooms.values()].sort(
      (a, b) =>
        (order === 'floor' ? compare.compare(a.floor ?? '', b.floor ?? '') : 0) ||
        compare.compare(a.number, b.number),
    ),
  };
}
