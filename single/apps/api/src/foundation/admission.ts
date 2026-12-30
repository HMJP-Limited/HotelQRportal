import { createHash } from 'node:crypto';
import { availableRooms, lockRooms, pricedRooms } from './availability.js';
import { current, days, lookup, permit, requireThat, type Ctx } from './model.js';
import type { Booking } from './booking-lifecycle.js';
import { liveRegister, rule } from './registration-gate.js';

type Choice = { room: string; token: string };
type Room = {
  room: string;
  number: string;
  version: number;
  work_version: number;
  early: boolean;
  time: string;
};
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const revision = (c: Ctx, page: string) => lookup(c, 'GuestPolicy', page)?.revision ?? 0;
export function checkWalkIn(c: Ctx, b: Booking) {
  if (b.source !== 'Walk-in' || !rule(c, 'arrival').enabled) return;
  const price = pricedRooms(
    c,
    [{ id: b.room, number: '' }],
    b.arrival,
    b.departure,
    b.partySize ?? 0,
  ).find((x) => x.plan === b.plan)?.price;
  requireThat(
    b.partySize &&
      b.price &&
      price &&
      b.termsRef &&
      b.contactRef &&
      price.total === b.total &&
      price.revision === b.price.revision &&
      (!price.requiresApproval || b.price.approval),
    'Refresh the walk-in quote and accepted terms before confirmation.',
  );
}
export async function admissionOptions(c: Ctx, b: Booking) {
  const { tx, p } = c,
    policy = rule(c, 'arrival');
  const deposit = Number(b.deposit),
    required = Math.ceil((b.total * policy.depositPercent) / 100);
  const credit = deposit < required ? b.total - deposit : 0;
  const token = hash([
    p,
    b.id,
    b.revision,
    b.state,
    b.room,
    b.plan,
    b.total,
    b.price,
    b.partySize,
    b.arrival,
    b.departure,
    b.termsRef,
    deposit,
    b.financePending,
    revision(c, 'arrival'),
    revision(c, 'registration'),
    revision(c, 'guest-forms'),
  ]);
  const base = {
    token,
    deposit,
    required,
    credit,
    total: b.total,
    currency: c.currency,
    party: b.partySize,
    arrival: b.arrival,
    departure: b.departure,
    plan: b.plan,
    revision: b.revision,
    source: b.source,
    state: b.state,
  };
  const block = (message: string) => ({ ...base, message, options: [] });
  if (!policy.enabled || !liveRegister(c))
    return block('Awaiting approved registration and arrival settings.');
  if (b.arrival !== c.today || b.departure <= c.today)
    return block('Select a stay arriving today.');
  if (!b.partySize) return block('Amend the reservation to confirm party size first.');
  if (b.state === 'Held')
    return block('Recheck dates, party, terms and price before confirming this hold.');
  if (b.state !== 'Confirmed') return block('Select a confirmed reservation.');
  if (b.financePending) return block('Complete the pending deposit or refund review.');
  if (credit > policy.creditLimit * 100)
    return block('Verified funds below the required deposit. Refer to finance.');
  const occupants = credit
    ? await tx.$queryRaw<
        { guest_id: string; version: number; pending: boolean }[]
      >`select guest_id,version,cardinality(candidates)>0 as pending from guest_register where property_id=${p} and booking=${b.id} and role in ('Lead','Companion') order by id`
    : [];
  if (credit && (occupants.length !== b.partySize || occupants.some((r) => r.pending)))
    return block('Register the whole party and resolve matching before credit approval.');
  const rooms = await tx.$queryRaw<Room[]>`
 select s.room,s.number,s.version,s.work_version,
 (statement_timestamp() at time zone ${c.zone})::time<s.arrival_time as early,to_char(s.arrival_time,'HH24:MI') as time
 from booking_room_status s join hotel_room_work w on w.property_id=s.property_id and w.room=s.room
 join booking_room_status original on original.property_id=s.property_id and original.room=${b.room}
 where s.property_id=${p} and s.approved and s.capacity>=${b.partySize} and s.cleaning='Released'
 and w.updated>=statement_timestamp()-make_interval(hours=>${policy.inspectionHours}::int)
 and (s.room=${b.room} or (${policy.alternatives} and s.category=original.category and s.arrival_time=original.arrival_time and s.departure_time=original.departure_time))
 order by (s.room=${b.room}) desc,s.number`;
  const free = new Set(
    (await availableRooms(c, b.arrival, b.departure, undefined, b.id, true)).map((x) => x.id),
  );
  const [review] = await tx.$queryRaw<
    { id: string; actor: string; fingerprint: string; decision: string; active: boolean }[]
  >`
 select id,actor,fingerprint,decision,expires>clock_timestamp() as active from booking_admission_reviews where property_id=${p} and booking=${b.id} order by recorded desc,id desc limit 1`;
  const options = rooms
    .filter((r) => free.has(r.room) && (!r.early || policy.allowEarly))
    .map((r) => {
      const move = r.room !== b.room;
      const needs = [
        ...(credit ? ['credit'] : []),
        ...(r.early ? ['early'] : []),
        ...(move ? ['move'] : []),
      ];
      const key = hash([token, r, needs, occupants]);
      const approved = !!(
        review?.active &&
        review.decision === 'Approve' &&
        review.fingerprint === key
      );
      return {
        ...r,
        move,
        needs,
        token: key,
        approved,
        review: approved ? review.id : undefined,
        actor: approved ? review.actor : undefined,
      };
    });
  return {
    ...base,
    message: options.length
      ? 'Check the agreed stay and select a released room.'
      : 'No eligible room now. Wait for release, arrival time or a clean alternative.',
    options,
  };
}

export async function enforceAdmission(c: Ctx, b: Booking, party: number) {
  const { p, tx, who, admission } = c;
  const policy = rule(c, 'arrival');
  if (!policy.enabled) {
    current(!admission);
    return;
  }
  requireThat(liveRegister(c), 'Guest registration must be active.');
  const allowed = async (actor: string, task: string) => {
    if (
      c.staff.some(
        (s) => s.id === actor && !s.outlet && ['group_admin', 'property_admin'].includes(s.role),
      )
    )
      return true;
    const [right] = await tx.$queryRaw<
      unknown[]
    >`select 1 from staff_effective_grants where property_id=${p} and outlet_id is null and user_id=${actor} and ${'reception.admission.' + task}=any(tasks)`;
    return !!right && c.staff.some((s) => s.id === actor && !s.outlet);
  };
  permit(await allowed(who, 'checkin'));
  requireThat(party === b.partySize, 'Confirm the registered party size before admission.');
  await lockRooms(c, [b.room, admission?.room ?? b.room]);
  const [date] = await tx.$queryRaw<
    { today: string }[]
  >`select (clock_timestamp() at time zone ${c.zone})::date::text as today`;
  current(date.today === b.arrival);
  const fresh = await admissionOptions(c, b);
  const option = fresh.options.find((o) => o.room === (admission?.room ?? b.room));
  requireThat(option, fresh.message);
  if (admission) current(option.token === admission.token);
  if (option.needs.length) {
    requireThat(
      option.approved && option.actor && option.actor !== who,
      'A different authorised reviewer must approve this exception.',
    );
    for (const task of option.needs) permit(await allowed(option.actor, task));
  }
  const [claimed] = await tx.$queryRaw<
    { n: number }[]
  >`select count(*)::int n from hotel_nights where property_id=${p} and booking=${b.id} and room=${b.room} and night>=${b.arrival}::date and night<${b.departure}::date`;
  current(claimed.n === days(b.arrival, b.departure));
  const previousRoom = b.room;
  if (option.move) {
    current(
      (await tx.$executeRaw`update hotel_bookings set room=${option.room},revision=revision+1,responsible=${who} where property_id=${p} and id=${b.id} and room=${b.room} and revision=${b.revision} and state='Confirmed'`) ===
        1,
    );
    current(
      (await tx.$executeRaw`update hotel_nights set room=${option.room} where property_id=${p} and booking=${b.id} and room=${b.room}`) ===
        claimed.n,
    );
    b.room = option.room;
  }
  return {
    previousRoom,
    room: b.room,
    required: fresh.required,
    verified: fresh.deposit,
    credit: fresh.credit,
    review: option.review,
    token: option.token,
  };
}
export type AdmissionChoice = Choice;
