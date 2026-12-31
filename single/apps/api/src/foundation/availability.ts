import { createHash } from 'node:crypto';
import { z } from 'zod';
import { calculate } from './pricing.js';
import { days, lookup, permit, requireThat, type Ctx, type Tx } from './model.js';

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
export async function lockRooms(c: Pick<Ctx, 'p' | 'tx'>, ids: string[]) {
  const unique = [...new Set(ids)];
  const locked = await c.tx.$queryRaw<{ id: string }[]>`
    select id from rooms where "propertyId"=${c.p} and id=any(${unique}::text[])
    order by id for update`;
  requireThat(locked.length === unique.length, 'Select a hotel room');
}

// A dated reservation can follow a linked stay. An undated PMS stay or overstay
// has no safe end. A due-out room still occupied today cannot be admitted today.
export async function availableRooms(
  c: Pick<Ctx, 'tx' | 'p' | 'today'>,
  start: string,
  end: string,
  room?: string,
  ownHold?: string,
  arrival = false,
) {
  const nights = days(start, end);
  requireThat(
    start >= c.today && end < '2200-01-01' && nights > 0 && nights <= 365,
    'Select 1 to 365 nights starting today or later',
  );
  return c.tx.$queryRaw<{ id: string; number: string; version?: number }[]>`
    select * from booking_available(${c.p},${room ?? null},${start}::date,${end}::date,null,null,${ownHold ?? null},null,${arrival ? 'arrival' : 'overnight'})`;
}

// Read-only exact intervals never reserve inventory. The PMS rechecks under the
// same room lock as booking writes, including when an occupied stay changes.
export async function timedRooms(
  tx: Tx,
  p: string,
  room: string | null,
  start: Date,
  end: Date | null,
  mode: 'admit' | 'extend' | 'interval',
  stay?: string,
) {
  return tx.$queryRaw<{ id: string; number: string; version: number }[]>`
 select * from booking_available(${p},${room},null,null,${start}::timestamptz,${end}::timestamptz,null,${stay ?? null},${mode})`;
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
  c: Pick<Ctx, 'controls' | 'today'>,
  available: { id: string; number: string; version?: number }[],
  start: string,
  end: string,
  guests: number,
) {
  const rates = c.controls.filter((x) => x.kind === 'Rate');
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
        const price = calculate(plan, start, end, guests);
        if (!price) return [];
        const nightly = price.lines[0].total;
        const quoteVersion = createHash('sha256')
          .update(
            JSON.stringify([
              r.id,
              r.version,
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
            price,
            managed: !!plan.data.tariff,
            quoteVersion,
          },
        ];
      });
  });
}
