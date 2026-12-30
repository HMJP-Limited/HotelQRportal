import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { context, save, permit, current, requireThat, type Tx } from '../foundation/model.js';
import { command } from '../foundation/controls.js';
import { availableRooms, quotes } from '../foundation/availability.js';
import { bookings } from '../foundation/booking-lifecycle.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

const uuid = z.string().uuid(),
  rev = z.number().int().nonnegative(),
  ref = z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z0-9._/-]{1,63}$/);
const channel = z.enum(['WhatsApp', 'SMS', 'Email', 'Phone']);
const settings = { revision: rev, reason: z.string().trim().min(5).max(300) };
export const policyInput = z.discriminatedUnion('page', [
  z.strictObject({
    ...settings,
    page: z.literal('messages'),
    channels: z.array(channel).max(4),
    topics: z.array(ref).max(20),
  }),
  z.strictObject({
    ...settings,
    page: z.literal('offline'),
    stations: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(100),
    rooms: z.array(ref.or(z.string().regex(/^\d{1,12}$/))).max(500),
    minutes: z.number().int().min(5).max(480),
    draft: z.boolean(),
    emergency: z.boolean(),
  }),
  z.strictObject({ page: z.literal('release'), permit: uuid, reason: settings.reason }),
]);
const item = { id: uuid, booking: uuid, channel, previous: uuid.nullable(), evidence: ref };
const sync = {
  id: uuid,
  station: z.string().regex(/^[a-f0-9]{64}$/),
  proof: uuid,
  permit: uuid,
  captured: z.number().int().positive(),
};
export const deskEvent = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('history'), booking: uuid }),
  z.strictObject({
    ...item,
    kind: z.literal('Consent'),
    purpose: z.enum(['Service', 'Marketing']),
    status: z.enum(['Granted', 'Withdrawn']),
  }),
  z.strictObject({
    ...item,
    kind: z.literal('Message'),
    topic: ref,
    status: z.enum(['Received', 'Sent', 'Failed']),
  }),
  z.strictObject({
    kind: z.literal('Prepare'),
    id: uuid,
    station: z.string().regex(/^[a-f0-9]{64}$/),
    proof: uuid,
    booking: uuid.optional(),
    start: z.iso.date(),
    end: z.iso.date(),
    guests: z.number().int().min(1).max(100),
  }),
  z.strictObject({
    ...sync,
    kind: z.literal('Draft'),
    index: z.number().int().nonnegative(),
    reference: ref,
    contactRef: ref,
    termsRef: ref,
  }),
  z.strictObject({
    ...sync,
    kind: z.literal('Admit'),
    registration: ref,
    guest: z.string().trim().min(1).max(120),
  }),
]);
type Rights = { manage: boolean; configure: boolean; tasks: string[]; admin: boolean };
const allowed = (r: Rights, task: string) => r.admin || r.tasks.includes('reception.' + task);
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
type Snapshot = {
  until: number;
  issued: number;
  revision: number;
  draft: boolean;
  session: string;
  booking?: string;
  room?: string;
  version?: number;
  party?: number;
  reference?: string;
  start: string;
  end: string;
  guests: number;
  offers: { room: string; number: string; plan: string; quoteVersion: string; total: number }[];
};
type EventRow = { actor: string; details: Snapshot; station: string; digest: string; kind: string };
async function config(tx: Tx, p: string, page: string) {
  const kind = page === 'messages' ? 'ReceptionMessages' : 'ReceptionOffline';
  const [record] = await tx.$queryRaw<
    { id: string; kind: string; code: string; data: { json: string }; revision: number }[]
  >`select id,kind,code,data,revision from hotel_controls where property_id=${p} and kind=${kind} and code='DESK'`;
  const value = record
    ? policyInput.parse(JSON.parse(record.data.json))
    : page === 'messages'
      ? { page: 'messages' as const, channels: [] as string[], topics: [] as string[] }
      : {
          page: 'offline' as const,
          minutes: 30,
          draft: false,
          emergency: false,
          stations: [] as string[],
          rooms: [] as string[],
        };
  return { value, record, kind, revision: record?.revision ?? 0 };
}
export async function policy(
  tx: Tx,
  p: string,
  user: StaffUserData,
  r: Rights,
  page: string,
  input?: z.infer<typeof policyInput>,
) {
  permit(r.configure && ['messages', 'offline'].includes(page));
  const { kind, record, value, revision } = await config(tx, p, page);
  if (!input) {
    const allocations =
      page === 'offline'
        ? await tx.$queryRaw`select a.permit,e.station,e.actor,e.details->>'room' room,e.details->>'until' until from reception_allocations a join reception_events e on a.property_id=e.property_id and a.permit=e.id where a.property_id=${p}`
        : [];
    return {
      ...value,
      revision,
      allocations,
      history: await tx.auditLog.findMany({
        where: { propertyId: p, targetType: kind },
        select: { createdAt: true, reason: true, actorId: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    };
  }
  if (input.page === 'release') {
    permit(page === 'offline' && allowed(r, 'resolve'));
    const count =
      await tx.$executeRaw`delete from reception_allocations a using reception_events e where a.property_id=${p} and e.property_id=a.property_id and e.id=a.permit and a.permit=${input.permit} and e.actor<>${user.id} and (e.details->>'until')::bigint<=${Date.now()}`;
    requireThat(
      count === 1,
      'An independent reviewer must verify the expired allocation and physical occupancy.',
    );
  } else {
    permit(input.page === page);
    current(input.revision === revision);
    await save(
      { tx, p, who: user.id, controls: record ? [record] : [] },
      kind,
      'DESK',
      { json: JSON.stringify(input) },
      randomUUID(),
    );
  }
  await tx.auditLog.create({
    data: {
      actorType: 'staff',
      actorId: user.id,
      propertyId: p,
      action: 'reception.' + input.page,
      targetId: p,
      targetType: kind,
      after: input,
      reason: input.reason,
    },
  });
  return { ok: true };
}
export async function exchange(
  tx: Tx,
  p: string,
  user: StaffUserData,
  r: Rights,
  x: z.infer<typeof deskEvent>,
  crypto: PhoneEncryptionService,
) {
  const who = user.id;
  permit(r.manage);
  const communication = x.kind === 'history' || x.kind === 'Message' || x.kind === 'Consent';
  const { value, revision } = await config(tx, p, communication ? 'messages' : 'offline');
  const c = await context(tx, p, user);
  const booking = 'booking' in x ? x.booking : undefined;
  const b = booking ? (await bookings(c)).find((row) => row.id === booking) : undefined;
  if (booking) permit(b);
  const station = 'station' in x ? x.station : null;
  if ('proof' in x) permit(createHash('sha256').update(x.proof).digest('hex') === station);
  const read = async (id: string) =>
    (
      await tx.$queryRaw<
        EventRow[]
      >`select actor,details,station,digest,kind from reception_events where property_id=${p} and id=${id}`
    )[0];
  if (x.kind !== 'history') {
    const prior = await read(x.id);
    if (prior) {
      current(prior.actor === who && prior.digest === hash(x));
      if (x.kind !== 'Prepare') return { ok: true };
      permit(
        value.page === 'offline' &&
          value.stations.includes(x.station) &&
          allowed(r, 'offline') &&
          prior.details.session === hash(user.familyId) &&
          revision === prior.details.revision,
      );
      return prior.details;
    }
  }
  async function record(id: string, details: object, target = booking) {
    await tx.$executeRaw`insert into reception_events(property_id,id,actor,kind,station,booking,digest,details) values(${p},${id},${who},${x.kind},${station},${target ?? null},${hash(x)},${JSON.stringify(details)}::jsonb)`;
    await tx.auditLog.create({
      data: {
        actorType: 'staff',
        actorId: who,
        propertyId: p,
        action: 'reception.' + x.kind,
        targetId: id,
        targetType: 'ReceptionEvent',
        after: { booking: target ?? null, station },
      },
    });
  }
  if (x.kind === 'history' || x.kind === 'Consent' || x.kind === 'Message') {
    permit(allowed(r, 'consent') || allowed(r, 'message'));
    requireThat(value.page === 'messages', 'Invalid settings');
    const history = await tx.$queryRaw<
      { id: string; purpose: string; channel: string; status: string }[]
    >`select id,actor,recorded,kind,details->>'purpose' purpose,details->>'channel' channel,details->>'status' status,details->>'evidence' evidence,details->>'topic' topic from reception_events where property_id=${p} and booking=${x.booking} and kind in ('Message','Consent') order by recorded desc,id desc`;
    if (x.kind === 'history')
      return {
        history,
        channels: value.channels,
        topics: value.topics,
        message: allowed(r, 'message'),
        consent: allowed(r, 'consent'),
      };
    const last = history.find(
      (h) =>
        h.channel === x.channel && h.purpose === (x.kind === 'Message' ? 'Service' : x.purpose),
    );
    current((last?.id ?? null) === x.previous);
    if (x.kind === 'Consent') {
      permit(
        allowed(r, 'consent') &&
          (x.status === 'Withdrawn' || value.channels.some((v) => v === x.channel)),
      );
    } else {
      permit(
        allowed(r, 'message') &&
          value.channels.some((v) => v === x.channel) &&
          value.topics.includes(x.topic) &&
          (x.status === 'Received' || last?.status === 'Granted'),
      );
    }
    await record(x.id, x);
    return { ok: true };
  }
  requireThat(value.page === 'offline', 'Invalid settings');
  permit(allowed(r, 'offline') && value.stations.includes(x.station));
  if (x.kind === 'Prepare') {
    const issued = Date.now(),
      shift = await tx.staffShift.findFirst({
        where: {
          userId: who,
          propertyId: p,
          outletId: null,
          status: { not: 'cancelled' },
          startsAt: { lte: new Date() },
          endsAt: { gt: new Date() },
        },
        orderBy: { endsAt: 'asc' },
      });
    requireThat(shift, 'An active hotel shift is required.');
    const offers = await quotes(c, x);
    const snap: Snapshot = {
      issued,
      until: Math.min(shift.endsAt.getTime(), issued + value.minutes * 60000),
      session: hash(user.familyId),
      revision,
      draft: value.draft && allowed(r, 'draft'),
      start: x.start,
      end: x.end,
      guests: x.guests,
      offers: offers
        .slice(0, 200)
        .map((o) => ({
          room: o.room,
          number: o.number,
          plan: o.plan,
          total: o.price.total,
          quoteVersion: o.quoteVersion,
        })),
    };
    if (b) {
      permit(value.emergency && allowed(r, 'admit'));
      requireThat(
        b.state === 'Confirmed' &&
          b.arrival === c.today &&
          b.partySize &&
          !b.financePending &&
          Number(b.deposit) >= b.total,
        'Choose a confirmed arrival today with verified payment and party size.',
      );
      const [room] = await availableRooms(c, b.arrival, b.departure, b.room, b.id, true);
      requireThat(
        room && value.rooms.includes(room.number),
        'Room is not in the exclusive pool or unavailable.',
      );
      const [ready] =
        (await tx.$queryRaw`select room from booking_room_status where property_id=${p} and room=${b.room} and cleaning='Released' and approved and occupied is not true and maintenance is not true`) as {
          room: string;
        }[];
      requireThat(ready, 'Verify inspection and release first.');
      Object.assign(snap, {
        booking: b.id,
        reference: b.reference,
        party: b.partySize,
        version: b.revision,
        room: room.number,
        until: Math.min(snap.until, Date.parse(c.today + 'T23:59:59+01:00')),
      });
    }
    await record(x.id, snap);
    if (b)
      current(
        (await tx.$executeRaw`insert into reception_allocations values(${p},${x.id},${b.id},${b.room}) on conflict do nothing`) ===
          1,
      );
    return snap;
  }
  const issued = await read(x.permit);
  requireThat(
    issued && issued.kind === 'Prepare' && issued.station === x.station && issued.actor === who,
    'Invalid station permit.',
  );
  const a = issued.details;
  current(
    a.revision === revision &&
      x.captured >= a.issued &&
      x.captured <= a.until &&
      x.captured <= Date.now() + 30000,
  );
  if (x.kind === 'Draft') {
    permit(allowed(r, 'draft') && a.draft && value.draft);
    const offer = a.offers[x.index];
    requireThat(offer, 'Review the selected room.');
    await command(c, {
      kind: 'Enquiry',
      id: x.id,
      reason: 'Provisional offline enquiry',
      fields: {
        reference: x.reference,
        bookingSource: 'Walk-in',
        contactRef: x.contactRef,
        termsRef: x.termsRef,
        room: offer.room,
        plan: offer.plan,
        start: a.start,
        end: a.end,
        guests: String(a.guests),
        quoteVersion: offer.quoteVersion,
      },
    });
    await record(x.id, { permit: x.permit, captured: x.captured }, x.id);
  } else {
    permit(allowed(r, 'admit') && value.emergency);
    requireThat(a.booking && a.room && value.rooms.includes(a.room), 'No exclusive room.');
    current(
      (await tx.$executeRaw`delete from reception_allocations where property_id=${p} and permit=${x.permit} and booking=${a.booking}`) ===
        1,
    );
    await command(c, {
      id: x.id,
      kind: 'Arrival',
      reason: 'Exclusive emergency admission',
      fields: {
        booking: a.booking,
        bookingRevision: String(a.version),
        registration: x.registration,
        guest: crypto.blindIndex('room-charge-guest-name', x.guest),
        guests: String(a.party),
      },
    });
    await record(x.id, { permit: x.permit, captured: x.captured }, a.booking);
  }
  return { ok: true };
}
