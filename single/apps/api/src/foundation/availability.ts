import { createHash } from 'node:crypto';
import { z } from 'zod';
import { amount, days, lookup, permit, requireThat, type Ctx, type Tx } from './model.js';

const date = z.iso.date();
export const quoteQuery = z.object({
  start: date,
  end: date,
  guests: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.number().min(1).max(100)),
});

export async function expireHolds(tx: Tx, property: string) {
  return tx.$executeRaw`
    with expired as (
      update hotel_bookings set state='Expired'
      where property_id=${property} and state='Held' and expires<=statement_timestamp()
      returning id
    )
    delete from hotel_nights where property_id=${property} and booking in (select id from expired)`;
}

// The caller holds the property advisory lock on writes. PMS moves use room locks
// in the same order. Check availability in a fresh statement after acquiring them.
export async function lockRooms(c: Ctx, ids: string[]) {
  const unique = [...new Set(ids)];
  const locked = await c.tx.$queryRaw<{ id: string }[]>`
    select id from rooms where "propertyId"=${c.p} and id=any(${unique}::text[])
    order by id for update`;
  requireThat(locked.length === unique.length, 'Select a hotel room');
}

// A dated reservation can follow a linked stay. An undated PMS stay or overstay
// has no safe end. A due-out room still occupied today cannot be admitted today.
export async function availableRooms(
  c: Ctx,
  start: string,
  end: string,
  room?: string,
  ownHold?: string,
) {
  const nights = days(start, end);
  requireThat(
    start >= c.today && end < '2200-01-01' && nights > 0 && nights <= 365,
    'Select 1 to 365 nights starting today or later',
  );
  return c.tx.$queryRaw<{ id: string; number: string }[]>`
    select r.id, r.number from rooms r
    where r."propertyId"=${c.p} and (${room ?? null}::text is null or r.id=${room ?? null})
    and not exists (
      select 1 from hotel_controls h where h.property_id=r."propertyId" and h.kind='RoomBlock'
        and h.code=r.id and h.data->>'condition'='Maintenance'
    )
    and not exists (
      select 1 from room_stays s
      left join hotel_bookings b on b.id=s.id and b.room=r.id and b.property_id=r."propertyId"
        and b.state='Confirmed' and s.source='desk_pilot'
      where s."roomId"=r.id and s."checkedOutAt" is null
        and (b.id is null or b.arrival > ${c.today}::date or b.departure < ${c.today}::date
          or b.departure > ${start}::date or ${start}::date=${c.today}::date)
    )
    -- A missing materialised night must never make a live booking saleable.
    -- A checked-out stay, however, has released its remaining nights.
    and not exists (
      select 1 from hotel_bookings b
      where b.property_id=r."propertyId" and b.room=r.id
        and b.id is distinct from ${ownHold ?? null}::text
        and b.arrival<${end}::date and b.departure>${start}::date
        and (b.state='Confirmed' or (b.state='Held' and b.expires>statement_timestamp()))
        and not exists (select 1 from room_stays s where s.id=b.id and s."roomId"=r.id
          and s."checkedOutAt" is not null)
    )
    and not exists (
      select 1 from hotel_nights n
      join hotel_bookings b on b.property_id=n.property_id and b.id=n.booking
      where n.room=r.id and n.night>=${start}::date and n.night<${end}::date
        and n.booking is distinct from ${ownHold ?? null}::text
        and (b.state<>'Held' or b.expires is null or b.expires>statement_timestamp())
    )
    order by r.number`;
}

export async function quotes(
  c: Ctx,
  { start, end, guests }: z.infer<typeof quoteQuery>,
  room?: string,
  ownBooking?: string,
) {
  permit(c.access.front);
  const available = await availableRooms(c, start, end, room, ownBooking);
  return pricedRooms(c, available, start, end, guests);
}

export function pricedRooms(
  c: Ctx,
  available: { id: string; number: string }[],
  start: string,
  end: string,
  guests: number,
) {
  const rates = c.controls.filter(
    (x) => x.kind === 'Rate' && x.data.start <= start && days(x.data.end, end) <= 1,
  );
  const nights = days(start, end);
  requireThat(
    start >= c.today && nights > 0 && nights <= 365,
    'Select 1 to 365 nights starting today or later',
  );
  return available.flatMap((r) => {
    const type = lookup(c, 'RoomType', r.id);
    if (!type || Number(type.data.capacity) < guests) return [];
    const block = lookup(c, 'RoomBlock', r.id);
    return rates
      .filter((plan) => plan.data.type === type.data.type)
      .flatMap((plan) => {
        const nightly = amount(plan.data.nightly);
        if (nightly * nights > 2147483647) return [];
        const quoteVersion = createHash('sha256')
          .update(
            JSON.stringify([
              r.id,
              type.id,
              type.revision,
              block?.revision,
              plan.id,
              plan.revision,
              start,
              end,
              guests,
            ]),
          )
          .digest('hex');
        return [
          {
            room: r.id,
            number: r.number,
            type: type.data.type,
            plan: plan.code,
            nightly,
            quoteVersion,
          },
        ];
      });
  });
}
