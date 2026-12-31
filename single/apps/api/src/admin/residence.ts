import { evidence } from '../auth/business-policy.js';
import { allowPosting } from '../foundation/checkout.js';
import { lodging } from '../foundation/folio-ledger.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { bookings } from '../foundation/booking-lifecycle.js';
import {
  current,
  days,
  dayOffset,
  lookup,
  permit,
  requireThat,
  type Ctx,
} from '../foundation/model.js';
import { lockRooms, pricedRooms, expireHolds } from '../foundation/availability.js';
import { rule, liveRegister } from '../foundation/registration-gate.js';
import { stayStatement } from '../pms/folio-pdf.js';

const ref = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]{1,59}$/);
const booking = z.uuid(),
  id = z.uuid(),
  token = z.string().length(64);
const fields = {
  booking,
  room: z.string().trim().min(1).max(50).optional(),
  plan: z.string().trim().min(1).max(60).optional(),
  departure: z.iso.date().optional(),
  party: z.number().int().min(1).max(100).optional(),
  release: z.uuid().optional(),
  request: ref.optional(),
  consent: ref.optional(),
};
const submit = z.strictObject({ ...fields, op: z.literal('submit'), token, id });
export const changeInput = z.discriminatedUnion('op', [
  z.strictObject({ booking, op: z.literal('list') }),
  z.strictObject({ ...fields, op: z.literal('preview') }),
  submit,
  z.strictObject({ booking, op: z.literal('review'), id, token, accept: z.boolean() }),
]);
type Change = z.infer<typeof submit>;
type Input = z.infer<typeof changeInput>;
type Rights = { admin: boolean; tasks: string[] };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

export async function residence(c: Ctx, r: Rights, x: Input) {
  const { tx, p, who, today } = c;
  const can = (task: string) => r.admin || r.tasks.includes('reception.stay.' + task);
  const policy = rule(c, 'residence');
  permit(c.access.front && policy.enabled && (can('change') || can('approve')));
  if (x.op !== 'list') await allowPosting(tx, p, x.booking);
  const prior = await tx.$queryRaw<
    {
      id: string;
      actor: string;
      payload: Change;
      state: string;
      reviewer: string;
      preview: { token: string; summary: string };
    }[]
  >`
 select id,actor,payload,state,reviewer,preview from residence_changes where property_id=${p} and booking=${x.booking} order by created desc`;
  const audit = async (key: string, state: string, summary: string) =>
    tx.auditLog.create({
      data: {
        actorType: 'staff',
        actorId: who,
        propertyId: p,
        targetType: 'ResidenceChange',
        targetId: key,
        action: 'residence.' + state,
        after: { booking: x.booking, summary },
      },
    });
  if (x.op === 'list') {
    const companions = await tx.$queryRaw<
      { id: string }[]
    >`select id from guest_register where property_id=${p} and booking=${x.booking} and role='Companion' and arrived is not null and departed is null`;
    return {
      companions,
      edit: can('change'),
      history: prior.map((a) => ({
        id: a.id,
        state: a.state,
        summary: a.preview.summary,
        token: a.preview.token,
        review:
          a.state === 'Pending' &&
          (c.access.owner || c.approvalConfigured || a.actor !== who) &&
          can('approve'),
      })),
    };
  }
  const old = 'id' in x ? prior.find((a) => a.id === x.id) : undefined;
  if (x.op === 'submit' && old) {
    permit(can('change') && old.actor === who);
    current(hash(submit.parse(old.payload)) === hash(x));
    return { state: old.state };
  }
  if (x.op === 'review') {
    permit(can('approve') && old && (c.authorization || old.actor !== who));
    requireThat(old && old.preview.token === x.token, 'Refresh the approval queue.');
    if (old.state !== 'Pending') {
      current(old.reviewer === who && old.state === (x.accept ? 'Applied' : 'Rejected'));
      return { state: old.state };
    }
    if (old.actor === who) await evidence(tx, p, who, 'residence_changes', x.id, c.authorization);
    if (!x.accept) {
      await tx.$executeRaw`update residence_changes set state='Rejected',reviewer=${who},decided=now() where property_id=${p} and id=${x.id}`;
      await audit(x.id, 'Rejected', old.preview.summary);
      return { state: 'Rejected' };
    }
  } else permit(can('change'));
  const v = x.op === 'review' ? submit.parse(old!.payload) : x;
  const b = (await bookings(c)).find((row) => row.id === v.booking);
  const [credit] = await c.tx.$queryRaw<
    { id: string }[]
  >`select id from reception_credit where property_id=${c.p} and booking=${x.booking} and state in ('reserved','approved')`;
  requireThat(!credit, 'Release company credit before changing a stay.');
  requireThat(
    b && b.state === 'In house' && !b.financePending,
    'Select a current stay with no pending deposit.',
  );
  const [dest] = await tx.$queryRaw<
    { id: string; number: string }[]
  >`select id,number from rooms where "propertyId"=${p} and id=${b.room}`;
  const targets = v.room
    ? await tx.$queryRaw<
        (typeof dest)[]
      >`select id,number from rooms where "propertyId"=${p} and number=${v.room}`
    : [dest];
  requireThat(targets.length === 1, 'Select one room number at this hotel.');
  const target = targets[0],
    move = target.id !== b.room,
    end = v.departure ?? b.departure;
  const plan = v.plan ?? b.plan;
  await lockRooms(c, [b.room, target.id]);
  await tx.$queryRaw`select id from room_stays where coalesce("folioGroupId",id)=${b.id} order by id for update`;
  const root = await tx.roomStay.findUniqueOrThrow({ where: { id: b.id } });
  const active = await tx.roomStay.findFirst({
    where: {
      roomId: b.room,
      checkedOutAt: null,
      source: 'desk_pilot',
      OR: [{ id: b.id }, { folioGroupId: b.id }],
    },
  });
  requireThat(active, 'Refresh the active stay.');
  const base = stayStatement.parse(root.stayCharges);
  requireThat(
    base.currency === c.currency &&
      base.paid === Number(b.deposit) &&
      base.accommodation === b.total,
    'Reconcile the folio first.',
  );
  requireThat(b.departure >= today, 'Reconcile overdue nights before changing this stay.');
  const entries = await tx.$queryRaw<
    { id: string; role: string; version: number }[]
  >`select id,role,version from guest_register where property_id=${p} and booking=${b.id} and arrived is not null and departed is null order by id for update`;
  const occupants = entries.filter((a) => a.role === 'Lead' || a.role === 'Companion');
  const before = b.partySize ?? Math.max(1, occupants.length),
    party = v.party ?? before;
  const resize = party !== before || !!v.release;
  permit(
    (!move || (policy.moves && (x.op === 'review' || can('move')))) &&
      (!resize || (policy.occupants && (x.op === 'review' || can('occupants')))) &&
      (!v.request || policy.requests) &&
      (end === b.departure || policy.dates),
  );
  requireThat(move || resize || v.request || end !== b.departure, 'Enter a change.');
  requireThat(move || plan === b.plan, 'Choose a different rate only for a room move.');
  requireThat(
    !v.release || occupants.some((a) => a.id === v.release && a.role === 'Companion'),
    'Select a current companion.',
  );
  requireThat(
    party >= occupants.length - Number(!!v.release) && (!resize || liveRegister(c)),
    'Check registration and the remaining occupants.',
  );
  requireThat(
    end > today && days(b.arrival, end) <= 365 && end < '2200-01-01',
    'Choose a future departure within 365 nights of arrival.',
  );
  const [status] = await tx.$queryRaw<
    { capacity: number; category: string; version: number; work_version: number; ready: boolean }[]
  >`
 select capacity,category,v.version,v.work_version,(v.cleaning='Released' and w.updated>=now()-make_interval(hours=>${rule(c, 'arrival').inspectionHours}::int)) ready
 from booking_room_status v left join hotel_room_work w on w.room=v.room where v.property_id=${p} and v.room=${target.id} and approved and maintenance is not true`;
  requireThat(
    status && party <= status.capacity && (!move || status.ready),
    'Recheck capacity, release, inspection and maintenance.',
  );
  const slots = await tx.$queryRaw<
    unknown[]
  >`select * from booking_available(${p},${target.id},${today}::date,${end}::date,null,null,${b.id},${active.id},${move ? 'arrival' : 'extend'})`;
  requireThat(slots.length === 1, 'Room unavailable for the requested dates.');
  const [claim] = await tx.$queryRaw<
    { ok: boolean }[]
  >`select count(*)=greatest(0,${b.departure}::date-${today}::date) and count(*) filter(where room<>${b.room} or night>=${b.departure}::date)=0 ok from hotel_nights where property_id=${p} and booking=${b.id} and night>=${today}::date`;
  requireThat(claim.ok, 'Reconcile the current room nights first.');
  const existing =
    b.price?.lines ??
    Array.from({ length: days(b.arrival, b.departure) }, (_, i) => ({
      date: dayOffset(b.arrival, i),
      total: b.nightly,
      name: b.plan,
      base: b.nightly,
      category: 'Standard',
      terms: '',
      supplement: 0,
      discount: 0,
      tax: 0,
      fee: 0,
    }));
  const start = move || party !== before ? today : b.departure > today ? b.departure : today;
  const preserved = existing.filter((a) => a.date < start && a.date < end);
  const offer =
    start < end
      ? pricedRooms(c, [target], start, end, party).find((a) => a.plan === plan)
      : undefined;
  requireThat(start >= end || offer, 'No compatible rate for the requested nights and party.');
  const lines = [...preserved, ...(offer?.price.lines ?? [])];
  const total = lines.reduce((n, a) => n + a.total, 0);
  requireThat(
    lines.length === days(b.arrival, end) &&
      lines.every((l, i) => l.date === dayOffset(b.arrival, i)) &&
      total >= base.paid &&
      total <= 2147483647,
    'Reconcile missing nights or excess deposits before changing the stay.',
  );
  const delta = total - b.total;
  const approval =
    !!offer?.price.requiresApproval ||
    Math.abs(delta) >= policy.threshold * 100 ||
    (move && policy.approveMoves);
  const summary =
    dest.number +
    ' → ' +
    target.number +
    ' (' +
    status.category +
    ') · ' +
    b.departure +
    ' → ' +
    end +
    ' · guests ' +
    before +
    ' → ' +
    party +
    ' · ' +
    plan +
    ' · ' +
    c.currency +
    ' ' +
    (b.total / 100).toFixed(2) +
    ' → ' +
    (total / 100).toFixed(2) +
    ' (Δ ' +
    (delta / 100).toFixed(2) +
    ')' +
    (v.request ? ' · request ' + v.request : '') +
    (v.release ? ' · release ' + v.release : '') +
    (v.consent ? ' · consent ' + v.consent : '');
  const fingerprint = hash([
    p,
    b.id,
    b.revision,
    active.id,
    base,
    today,
    target.id,
    status,
    entries,
    lines,
    summary,
    offer?.quoteVersion,
    lookup(c, 'GuestPolicy', 'residence')?.revision,
    approval,
  ]);
  const preview = {
    before: {
      room: b.room,
      price: b.price,
      nightly: b.nightly,
      party: before,
      departure: b.departure,
    },
    summary,
    token: fingerprint,
    approval,
    consent: policy.consent,
    total,
    delta,
  };
  if (x.op === 'preview') return preview;
  current(x.token === fingerprint);
  requireThat(!policy.consent || v.consent, 'Record guest acceptance evidence.');
  const state = approval && x.op === 'submit' ? 'Pending' : 'Applied';
  if (x.op === 'submit') {
    current(
      (await tx.$executeRaw`insert into residence_changes(property_id,id,booking,actor,payload,preview,state)
 values(${p},${x.id},${b.id},${who},${JSON.stringify(x)}::jsonb,${JSON.stringify(preview)}::jsonb,${state}) on conflict do nothing`) ===
        1,
    );
  } else
    await tx.$executeRaw`update residence_changes set state='Applied',reviewer=${who},decided=now() where property_id=${p} and id=${x.id}`;
  await audit(x.id, state, summary);
  if (state === 'Pending') return { state };
  await expireHolds(tx, p);
  await tx.$executeRaw`delete from hotel_nights where property_id=${p} and booking=${b.id} and night>=${today}::date`;
  current(
    (await tx.$executeRaw`insert into hotel_nights(property_id,room,night,booking)
 select ${p},${target.id},${today}::date+i,${b.id} from generate_series(0,${end}::date-${today}::date-1)i on conflict do nothing`) ===
      days(today, end),
  );
  const price = {
    managed: false,
    revision: 1,
    inclusive: false,
    taxBps: 0,
    requiresApproval: false,
    ...(offer?.price ?? b.price),
    plan,
    lines,
    total,
    ...(offer?.price.requiresApproval ? { approval: x.id } : {}),
  };
  current(
    (await tx.$executeRaw`update hotel_bookings set room=${target.id},departure=${end}::date,party_size=${party},plan=${plan},nightly=${lines[0].total},price_snapshot=${JSON.stringify(price)}::jsonb,revision=revision+1 where property_id=${p} and id=${b.id} and revision=${b.revision}`) ===
      1,
  );
  if (v.release)
    await tx.$executeRaw`update guest_register set departed=now(),version=version+1 where property_id=${p} and id=${v.release}`;
  if (move) {
    const now = new Date();
    await tx.roomStay.update({
      where: { id: active.id },
      data: { checkedOutAt: now, canCharge: false },
    });
    await tx.roomStay.create({
      data: {
        id: randomUUID(),
        folioGroupId: b.id,
        roomId: target.id,
        folioRef: root.folioRef,
        source: 'desk_pilot',
        checkedInAt: now,
        canCharge: active.canCharge,
        guestNameDigest: active.guestNameDigest,
      },
    });
    await tx.$executeRaw`update guest_register set room=${target.id},version=version+1 where property_id=${p} and booking=${b.id} and departed is null`;
  }
  await tx.roomStay.update({
    where: { id: b.id },
    data: { stayCharges: { ...base, accommodation: total, revision: base.revision + 1 } },
  });
  await lodging(c, { ...b, departure: end, total, price, revision: b.revision + 1 }, 'revise');
  return { state };
}
