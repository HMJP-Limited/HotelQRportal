import { depart, signNight } from './desk.js';
import { stayStatement } from '../pms/folio-pdf.js';
import {
  type Ctx,
  type Data,
  requireThat,
  permit,
  amount,
  lookup,
  save,
  days,
  current,
} from './model.js';

type Booking = {
  id: string;
  reference: string;
  room: string;
  plan: string;
  arrival: string;
  departure: string;
  state: string;
  nightly: number;
  expires: string | null;
  deposit: string;
};
export async function bookings(c: Ctx) {
  return c.tx.$queryRaw<
    Booking[]
  >`select id,room,reference,arrival::text,departure::text,plan,nightly,expires::text,deposit::text,case when exists(select from room_stays s where s.id=hotel_bookings.id and s."roomId"=hotel_bookings.room and s."checkedOutAt" is not null) then 'Departed'
 when exists(select from room_stays s where s.id=hotel_bookings.id and s."roomId"=hotel_bookings.room) then 'In house' when state='Held' and expires<=now() then 'Expired' else state end state from hotel_bookings where property_id=${c.p} order by arrival desc`;
}
type Work = { room: string; worker: string; version: number; state: string };
export function roomWork(c: Ctx) {
  return c.tx.$queryRaw<
    Work[]
  >`select room,worker,state,version from hotel_room_work where property_id=${c.p} and (${c.access.inspector} or worker=${c.who})`;
}
export async function reservations(c: Ctx, k: string, v: Data, id: string) {
  const { tx, p, who } = c;
  if (k === 'Night') return signNight(c, v, id);
  if (k === 'Rate') {
    requireThat(
      c.controls.some((x) => x.kind === 'RoomType' && x.data.type === v.type),
      'Configure this room type first',
    );
    requireThat(
      amount(v.nightly) > 0 && amount(v.nightly) <= 2147483647 && !lookup(c, k, v.code),
      'Use a new rate code and a valid nightly price',
    );
    return save(c, k, v.code, v, id);
  }
  if (v.booking) {
    const booking = (await bookings(c)).find((x) => x.id === v.booking);
    requireThat(booking, 'Select a booking at this property');
    if (k === 'Arrival') {
      requireThat(
        booking.state === 'Confirmed' && booking.arrival === c.today,
        'Check the confirmed arrival date.',
      );
      await tx.$queryRaw`select id from rooms where id=${booking.room} and "propertyId"=${p} for update`;
      const type = lookup(c, 'RoomType', booking.room)?.data;
      const [work] = await tx.$queryRaw<
        { state: string }[]
      >`select state from hotel_room_work where property_id=${p} and room=${booking.room}`;
      requireThat(
        work?.state === 'Released' &&
          lookup(c, 'RoomBlock', booking.room)?.data.condition !== 'Maintenance',
        'A released, inspected room is required.',
      );
      requireThat(
        type &&
          +type.capacity >= +v.guests &&
          !(await tx.roomStay.findFirst({ where: { roomId: booking.room, checkedOutAt: null } })),
        'Check occupancy and guest capacity.',
      );
      const accommodation = booking.nightly * days(booking.arrival, booking.departure);
      requireThat(
        accommodation <= 2147483647 && v.registration.trim().length >= 3,
        'Verify the registration and booking value.',
      );
      await tx.roomStay.create({
        data: {
          id: booking.id,
          roomId: booking.room,
          folioRef: booking.reference,
          source: 'desk_pilot',
          checkedInAt: new Date(),
          guestNameDigest: v.guest,
          canCharge: true,
          stayCharges: {
            accommodation,
            other: 0,
            paid: Number(booking.deposit),
            currency: c.currency,
            revision: 1,
          },
        },
      });
      return { booking: booking.id, registration: v.registration, guests: v.guests, accommodation };
    }
    if (k === 'Departure') {
      requireThat(booking.state === 'In house', 'Select a current registered stay.');
      return depart(c, v, Number(booking.deposit), booking.room);
    }
    if (k === 'Deposit') {
      requireThat(['Confirmed', 'In house'].includes(booking.state), 'Confirm the booking first');
      const n = amount(v.total),
        refund = v.direction === 'Refund';
      const next = Number(booking.deposit) + (refund ? -n : n);
      requireThat(
        n > 0 && next >= 0 && next <= booking.nightly * days(booking.arrival, booking.departure),
        'Deposit exceeds the booking value or available balance',
      );
      const event = 'reservation/' + v.reference.toLowerCase();
      requireThat(
        await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},'shared',${event},${booking.reference + ' · ' + v.reference},${refund ? 'Guest advances' : v.account},${refund ? v.account : 'Guest advances'},${n}) on conflict do nothing`,
        'Receipt reference already used',
      );
      await tx.$executeRaw`update hotel_bookings set deposit=${next} where property_id=${p} and id=${v.booking}`;
      if (booking.state === 'In house') {
        const s = await tx.roomStay.findUniqueOrThrow({ where: { id: booking.id } }),
          base = stayStatement.parse(s.stayCharges);
        await tx.roomStay.update({
          where: { id: s.id },
          data: { stayCharges: { ...base, paid: next, revision: base.revision + 1 } },
        });
      }
      return { booking: v.booking, before: booking.deposit, after: String(next), event };
    }
    requireThat(
      k === 'Confirm'
        ? booking.state === 'Held'
        : ['Held', 'Confirmed'].includes(booking.state) && !Number(booking.deposit),
      'Check the hold or refund outstanding deposits',
    );
    const state = k === 'Confirm' ? 'Confirmed' : 'Cancelled';
    if (k === 'Confirm')
      requireThat(
        !(await tx.roomStay.findFirst({ where: { roomId: booking.room, checkedOutAt: null } })),
        'Review the active stay first',
      );
    await tx.$executeRaw`update hotel_bookings set state=${state},expires=null where id=${v.booking} and property_id=${p}`;
    if (k === 'Cancel')
      await tx.$executeRaw`delete from hotel_nights where booking=${v.booking} and property_id=${p}`;
    return { before: booking.state, after: state, booking: v.booking };
  }
  const [room] = await tx.$queryRaw<
    { id: string }[]
  >`select id from rooms where id=${v.room} and "propertyId"=${p} for update`;
  requireThat(room, 'Select a hotel room');
  if (k === 'RoomType') {
    requireThat(
      !(await bookings(c)).some(
        (x) =>
          x.room === v.room && ['Held', 'Confirmed'].includes(x.state) && x.departure > c.today,
      ),
      'Review active bookings first',
    );
    return save(c, k, v.room, v, id);
  }
  const occupied = await tx.roomStay.findFirst({ where: { roomId: v.room, checkedOutAt: null } });
  if (k === 'RoomBlock') {
    requireThat(
      !occupied &&
        !(await bookings(c)).some(
          (b) =>
            b.room === v.room && ['Held', 'Confirmed'].includes(b.state) && b.departure > c.today,
        ),
      'Review stays and future arrivals first.',
    );
    if (v.condition === 'Maintenance')
      await tx.$executeRaw`update hotel_room_work set state='Rework',version=version+1 where property_id=${p} and room=${v.room}`;
    else
      requireThat(
        (await roomWork(c)).some((w) => w.room === v.room && w.state === 'Released'),
        'Inspect and release this room first.',
      );
    return save(c, k, v.room, v, id);
  }
  if (k === 'Hold') {
    requireThat(
      lookup(c, 'RoomBlock', v.room)?.data.condition !== 'Maintenance',
      'This room is out of service.',
    );
    const type = lookup(c, 'RoomType', v.room)?.data,
      plan = lookup(c, 'Rate', v.plan)?.data;
    requireThat(
      !occupied &&
        type &&
        plan &&
        type.type === plan.type &&
        Number(type.capacity) >= Number(v.guests),
      'Check room status, rate plan and capacity',
    );
    requireThat(
      v.start >= c.today &&
        days(v.start, v.end) > 0 &&
        days(v.start, v.end) <= 365 &&
        amount(plan.nightly) * days(v.start, v.end) <= 2147483647 &&
        v.start >= plan.start &&
        days(plan.end, v.end) <= 1,
      'Select up to 365 nights covered by the plan',
    );
    await tx.$executeRaw`with expired as(update hotel_bookings set state='Expired' where property_id=${p} and state='Held' and expires<=now() returning id) delete from hotel_nights where property_id=${p} and booking in (select id from expired)`;
    const [busy] = await tx.$queryRaw<
      unknown[]
    >`select 1 from hotel_nights where room=${v.room} and night>=${v.start}::date and night<${v.end}::date limit 1`;
    requireThat(!busy, 'One or more nights are unavailable');
    requireThat(
      await tx.$executeRaw`insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,expires) values(${p},${id},${v.room},${v.reference},${v.start}::date,${v.end}::date,${v.plan},${amount(plan.nightly)},'Held',now()+${+v.minutes}*interval '1 minute') on conflict do nothing`,
      'Booking reference already used',
    );
    await tx.$executeRaw`insert into hotel_nights select ${p},${v.room},${v.start}::date+i,${id} from generate_series(0,${v.end}::date-${v.start}::date-1) i`;
    return { booking: id, nights: days(v.start, v.end) };
  }
  const old = (await roomWork(c)).find((w) => w.room === v.room);
  current((old?.version ?? 0) === +v.version);
  if (k === 'Assign')
    requireThat(
      c.staff.some((s) => !s.outlet && s.id === v.worker && s.duty === 'Housekeeping'),
      'Select a housekeeper',
    );
  if (k === 'Clean') permit(old?.worker === who && ['Assigned', 'Rework'].includes(old.state));
  if (k === 'Inspect') {
    permit(old?.state === 'Cleaned' && old.worker !== who);
    requireThat(
      !occupied || v.outcome !== 'Released',
      'Check out the active stay before releasing the room',
    );
  }
  const state = k === 'Assign' ? 'Assigned' : k === 'Clean' ? 'Cleaned' : v.outcome;
  await tx.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version) values(${p},${v.room},${v.worker || old!.worker},${state},1) on conflict(room) do update set worker=excluded.worker,state=excluded.state,version=hotel_room_work.version+1,updated=now()`;
  return { before: old ?? null, after: state, room: v.room };
}
