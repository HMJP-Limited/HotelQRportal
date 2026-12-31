import { drawerEntry } from './drawers.js';
import { allowPosting } from '../foundation/checkout.js';
import { allocate, recordAdvance } from './folio-ledger.js';
import { checkWalkIn, enforceAdmission } from './admission.js';
import { registerArrival, rule } from './registration-gate.js';
import { availableRooms, lockRooms } from './availability.js';
import {
  bookings,
  newBooking,
  changeBooking,
  releaseBooking,
  checkRevision,
} from './booking-lifecycle.js';
export { bookings } from './booking-lifecycle.js';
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
  current,
} from './model.js';

import { roomWork, workRights } from './turnover.js';
export { roomWork };
export async function reservations(c: Ctx, k: string, v: Data, id: string) {
  const { tx, p, who } = c;
  if (
    k === 'StartCleaning' ||
    k === 'ReleaseRoom' ||
    k === 'Assign' ||
    k === 'Clean' ||
    k === 'Inspect' ||
    k === 'PrepareRoom'
  )
    permit((await workRights(c))[k]);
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
    const [reserved] = await tx.$queryRaw<
      { booking: string }[]
    >`select booking from reception_allocations where property_id=${p} and booking=${v.booking}`;
    requireThat(!reserved, 'Reconcile the exclusive offline allocation first.');
    const booking = (await bookings(c)).find((x) => x.id === v.booking);
    requireThat(booking, 'Select a booking at this property');
    if (k === 'PrepareRoom') {
      checkRevision(booking, v);
      requireThat(booking.state === 'Confirmed', 'Select a confirmed arrival.');
      return save(c, k, booking.id, { preparation: v.preparation }, id);
    }
    if (k === 'Convert' || k === 'Amend') return changeBooking(c, k, v, booking);
    if (k === 'Cancel' || k === 'NoShow') return releaseBooking(c, k, v, booking);
    if (k === 'Arrival') {
      requireThat(
        booking.state === 'Confirmed' && booking.arrival === c.today,
        'Check the confirmed arrival date.',
      );
      checkRevision(booking, v);
      const [claim] = await tx.$queryRaw<
        { complete: boolean }[]
      >`select count(*)=(${booking.departure}::date-${booking.arrival}::date) as complete from hotel_nights where property_id=${p} and booking=${booking.id} and room=${booking.room} and night>=${booking.arrival}::date and night<${booking.departure}::date`;
      requireThat(claim.complete, 'Reconcile missing reservation nights before admission.');
      const admission = await enforceAdmission(c, booking, +v.guests);
      await tx.$queryRaw`select id from rooms where id=${booking.room} and "propertyId"=${p} for update`;
      requireThat(
        (
          await availableRooms(
            c,
            booking.arrival,
            booking.departure,
            booking.room,
            booking.id,
            true,
          )
        ).length === 1,
        'Room is no longer available',
      );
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
      requireThat(
        !booking.price?.managed || booking.partySize === +v.guests,
        'Amend the booking to price the actual guest count before arrival.',
      );
      await registerArrival(c, booking.id, booking.room, +v.guests, v.guest);
      const accommodation = booking.total;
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
      await allocate(c, booking.id, Number(booking.deposit));
      return {
        admission,
        booking: booking.id,
        registration: v.registration,
        guests: v.guests,
        accommodation,
      };
    }
    if (k === 'Departure') {
      requireThat(booking.state === 'In house', 'Select a current registered stay.');
      return depart(c, v, Number(booking.deposit), booking.room);
    }
    if (k === 'Deposit') {
      await allowPosting(tx, p, v.booking);
      requireThat(['Confirmed', 'In house'].includes(booking.state), 'Confirm the booking first');
      const n = amount(v.total),
        refund = v.direction === 'Refund';
      const [credit] = await tx.$queryRaw<
        { id: string }[]
      >`select id from reception_credit where property_id=${p} and booking=${booking.id} and state in ('reserved','approved')`;
      requireThat(!credit, 'Use controlled folio receipts or release company credit first.');
      if (rule(c, 'receipts').enabled)
        requireThat(refund, 'Use the guest folio for controlled payments.');
      const [pending] = await tx.$queryRaw<
        { found: number }[]
      >`select 1 as found from folio_pending where property_id=${p} and booking=${booking.id} union all select 1 from folio_incidents where property_id=${p} and booking=${booking.id}`;
      requireThat(!pending, 'Resolve pending receipts first.');
      return postDeposit(
        c,
        booking,
        v,
        n,
        refund,
        Math.max(booking.total, Number(booking.deposit)),
      );
    }
    checkRevision(booking, v);
    requireThat(k === 'Confirm' && booking.state === 'Held', 'Select an unexpired hold.');
    checkWalkIn(c, booking);
    const [pendingWeb] = await tx.$queryRaw<
      unknown[]
    >`select 1 from direct_web where property_id=${p} and booking=${booking.id} and payment in ('Pending','Review')`;
    requireThat(!pendingWeb, 'A website deposit must be verified before confirmation.');
    requireThat(await confirmClaim(c, booking), 'Hold expired or changed. Refresh availability.');
    return { before: booking.state, after: 'Confirmed', booking: v.booking };
  }
  await lockRooms(c, [v.room]);
  if (k === 'RoomType') {
    requireThat(
      !(await tx.$queryRaw<unknown[]>`select room from booking_inventory where room=${v.room}`)
        .length,
      'Use QR Admin room inventory to change this classification.',
    );
    requireThat(
      !(await bookings(c)).some(
        (x) =>
          x.room === v.room && ['Held', 'Confirmed'].includes(x.state) && x.departure > c.today,
      ),
      'Review active bookings first',
    );
    return save(c, k, v.room, v, id);
  }
  const occupied =
    ['RoomBlock', 'StartCleaning', 'ReleaseRoom', 'Assign', 'Inspect', 'Clean'].includes(k) &&
    (await tx.roomStay.findFirst({
      where: { roomId: v.room, checkedOutAt: null },
      select: { id: true },
    }));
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
      await tx.$executeRaw`update hotel_room_work set state='Rework',inspected_by=null,version=version+1,updated=clock_timestamp(),opened_at=clock_timestamp(),reassigned_at=null where property_id=${p} and room=${v.room}`;
    else
      requireThat(
        (await roomWork(c)).some((w) => w.room === v.room && w.state === 'Released'),
        'Inspect and release this room first.',
      );
    return save(c, k, v.room, v, id);
  }
  if (k === 'Hold' || k === 'Enquiry') return newBooking(c, k, v, id);
  requireThat(!occupied, 'Check out the active stay before starting turnover.');
  const old = (await roomWork(c)).find((w) => w.room === v.room);
  current((old?.version ?? 0) === +v.version);
  if (k === 'Assign')
    requireThat(
      c.staff.some((s) => !s.outlet && s.id === v.worker && s.duty === 'Housekeeping'),
      'Select a housekeeper',
    );
  if (k === 'StartCleaning')
    permit(old?.worker === who && ['Assigned', 'Rework'].includes(old.state));
  if (k === 'Clean')
    permit(
      old?.worker === who &&
        (old.state === 'Cleaning' ||
          (!rule(c, 'cleaning').requireStart && ['Assigned', 'Rework'].includes(old.state))),
    );
  if (k === 'Inspect' || k === 'ReleaseRoom')
    permit(
      !c.controls.some(
        (x) =>
          x.kind === 'RepairOrder' &&
          x.data.room === v.room &&
          x.data.stage === 'Verified' &&
          x.data.engineer === who,
      ),
    );
  if (k === 'ReleaseRoom') {
    permit(old?.state === 'Inspected' && old.worker !== who);
    const [independent] = await tx.$queryRaw<
      unknown[]
    >`select 1 from hotel_room_work where room=${v.room} and property_id=${p} and inspected_by<>${who}`;
    permit(independent);
  }
  if (k === 'Inspect') {
    permit(old?.state === 'Cleaned' && old.worker !== who);
  }
  const faults = Object.entries(v)
    .filter(
      ([field, value]) =>
        /^(cleaning|inspection)Check[A-P]$/.test(field) && value.startsWith('Fault · '),
    )
    .map(([, value]) => value.slice(8));
  requireThat(
    !(k === 'Inspect' && faults.length && v.outcome === 'Released'),
    'Select Rework for an inspection with faults.',
  );
  const state =
    k === 'StartCleaning'
      ? 'Cleaning'
      : k === 'ReleaseRoom'
        ? 'Released'
        : k === 'Assign'
          ? 'Assigned'
          : k === 'Clean'
            ? faults.length
              ? 'Rework'
              : 'Cleaned'
            : v.outcome === 'Released' && rule(c, 'inspection').separateRelease
              ? 'Inspected'
              : v.outcome;
  const worker = v.worker || old!.worker;
  if (state === 'Rework')
    requireThat(
      c.staff.some((s) => !s.outlet && s.id === worker && s.duty === 'Housekeeping'),
      'Reassign this room to an active housekeeper first.',
    );
  requireThat(worker, 'Assign a cleaner first.');
  await tx.$executeRaw`insert into hotel_room_work(property_id,room,worker,state,version,opened_at)
  values(${p},${v.room},${worker},${state},1,clock_timestamp()) on conflict(room) do update set
  worker=excluded.worker,state=excluded.state,inspected_by=case when excluded.state='Inspected' then ${who} else null end,version=hotel_room_work.version+1,updated=clock_timestamp(),
  opened_at=case when hotel_room_work.state='Released' then clock_timestamp() else coalesce(hotel_room_work.opened_at,hotel_room_work.updated) end,
  reassigned_at=case when excluded.state='Assigned' and hotel_room_work.state<>'Released' and hotel_room_work.worker<>excluded.worker then clock_timestamp()
    when excluded.state='Assigned' and hotel_room_work.state='Assigned' then hotel_room_work.reassigned_at end`;
  return {
    before: old ?? null,
    after: state,
    room: v.room,
    jobVersion: (old?.version ?? 0) + 1,
    worker,
    ...(state === 'Rework' ? { followUp: worker, faults } : {}),
  };
}

export async function postDeposit(
  c: Ctx,
  booking: Awaited<ReturnType<typeof bookings>>[number],
  v: Data,
  n: number,
  refund: boolean,
  ceiling: number,
) {
  const { tx, p } = c;
  const next = Number(booking.deposit) + (refund ? -n : n);
  requireThat(
    n > 0 && next >= 0 && next <= ceiling && next <= 2147483647,
    'Deposit exceeds the booking value or available balance',
  );
  const event = 'reservation/' + v.reference.toLowerCase();
  requireThat(
    await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},'shared',${event},${booking.reference + ' · ' + v.reference},${refund ? 'Guest advances' : v.account},${refund ? v.account : 'Guest advances'},${n}) on conflict do nothing`,
    'Receipt reference already used',
  );
  await drawerEntry(
    c,
    event,
    v.tenderMethod ?? (v.account === 'Cash' ? 'cash' : 'bank'),
    refund ? -n : n,
    v.reference,
  );
  await recordAdvance(c, booking, event, n, refund);
  await tx.$executeRaw`update hotel_bookings set deposit=${next} where property_id=${p} and id=${booking.id}`;
  if (booking.state === 'In house') {
    const s = await tx.roomStay.findUniqueOrThrow({ where: { id: booking.id } }),
      base = stayStatement.parse(s.stayCharges);
    await tx.roomStay.update({
      where: { id: s.id },
      data: { stayCharges: { ...base, paid: next, revision: base.revision + 1 } },
    });
  }
  return { booking: booking.id, before: booking.deposit, after: String(next), event };
}

export async function confirmClaim(
  c: Pick<Ctx, 'tx' | 'p' | 'today'> & { who: string | null },
  booking: { id: string; room: string; arrival: string; departure: string },
) {
  const { tx, p, who } = c;
  await lockRooms(c, [booking.room]);
  const free = await availableRooms(
    c,
    booking.arrival,
    booking.departure,
    booking.room,
    booking.id,
  );
  if (!free.length) return false;
  // Do not confirm an expired, partially released or displaced claim.
  const confirmed = await tx.$executeRaw`
        update hotel_bookings b set state='Confirmed', expires=null,responsible=${who},revision=revision+1
        where b.id=${booking.id} and b.property_id=${p} and b.state='Held'
          and b.expires>statement_timestamp()
          and b.departure-b.arrival=(
            select count(*) from hotel_nights n where n.booking=b.id and n.property_id=b.property_id
            and n.room=b.room and n.night>=b.arrival and n.night<b.departure
          )`;
  return confirmed === 1;
}
