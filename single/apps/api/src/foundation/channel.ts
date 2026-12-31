import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
import { type Tx, type Ctx, current, dayOffset, lookup, requireThat } from './model.js';
import { rule, type defaults } from './registration-gate.js';
import { lock } from './finance.js';
import { availableRooms, expireHolds, lockRooms, pricedRooms } from './availability.js';
import { bookings, releaseBooking, replaceClaim, storeOffer } from './booking-lifecycle.js';
import { confirmClaim } from './rooms.js';
import { site } from './direct.js';

type Policy = (typeof defaults)['external-bookings'];
type Site = Awaited<ReturnType<typeof site>>;
export const page = 'external-bookings';
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
const amount = z.number().int().nonnegative().max(2147483647);
const booking = {
  event: id,
  external: id,
  revision: z.number().int().positive().max(2147483647),
  guest: id,
};
const stay = {
  category: id,
  rate: id,
  arrival: z.iso.date(),
  departure: z.iso.date(),
  guests: z.number().int().min(1).max(100),
  currency: z.literal('NGN'),
  total: amount,
};
const eventSchema = z.union([
  z.strictObject({ ...booking, action: z.enum(['create', 'amend']), ...stay }),
  z.strictObject({ ...booking, action: z.literal('cancel') }),
]);
export type Event = z.infer<typeof eventSchema>;
const sequence = z.string().regex(/^[1-9][0-9]{0,17}$/);
export const comparison = z.strictObject({
  action: z.literal('compare'),
  date: z.iso.date(),
  category: id,
  rate: id,
  available: z.number().int().min(0).max(10000),
  nightly: amount.nullable(),
  bookings: z.array(id).max(500),
  payments: z.array(z.strictObject({ reference: id, external: id, kobo: amount })).max(500),
});
export const message = z.strictObject({
  partner: id,
  hotel: id,
  data: z.union([
    eventSchema,
    comparison,
    z.strictObject({ action: z.literal('pull') }),
    z.strictObject({ action: z.literal('ack'), sequence }),
  ]),
});
export function authenticate(
  secret: string,
  p: string,
  raw: Buffer,
  stamp: string,
  signature: string,
) {
  if (
    !/^\d{10}$/.test(stamp) ||
    Math.abs(Date.now() / 1000 - Number(stamp)) > 300 ||
    !/^([a-f0-9]{64})$/.test(signature)
  )
    throw new ForbiddenException();
  const expected = createHmac('sha256', secret)
    .update(p + '\n' + stamp + '\n')
    .update(raw)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new ForbiddenException();
}
export function mappings(q: Policy) {
  return q.channelMap
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [category, rate, type, plan, tax, numbers, ...extra] = line
        .split('|')
        .map((x) => x.trim());
      const rooms = numbers?.split(',').map((x) => x.trim()) ?? [];
      requireThat(
        !extra.length &&
          [category, rate, type, plan].every((x) => id.safeParse(x).success) &&
          ['inclusive', 'exclusive'].includes(tax) &&
          rooms.length > 0 &&
          rooms.every(Boolean),
        'Check the channel mapping format.',
      );
      return { category, rate, type, plan, tax, rooms };
    });
}
export async function validateChannel(c: Ctx, q: Policy) {
  if (!q.enabled) return;
  requireThat(
    id.safeParse(q.partnerCode).success &&
      id.safeParse(q.partnerHotel).success &&
      c.staff.some((s) => s.id === q.reviewOwner && !s.outlet),
    'Select the partner, property and active reviewer.',
  );
  const rows = mappings(q);
  requireThat(
    rows.length <= 20 &&
      new Set(rows.map((r) => [r.category, r.rate].join('/'))).size === rows.length,
    'Use up to 20 distinct partner category and rate pairs.',
  );
  const rooms = await c.tx.room.findMany({
    where: { propertyId: c.p },
    select: { id: true, number: true },
  });
  const seen = new Map<string, string>();
  for (const m of rows) {
    requireThat(
      lookup(c, 'Rate', m.plan)?.data.type === m.type,
      'Check the mapped local rate and category.',
    );
    for (const number of m.rooms) {
      const room = rooms.find((x) => x.number === number);
      requireThat(
        room &&
          lookup(c, 'RoomType', room.id)?.data.type === m.type &&
          (!seen.has(number) || seen.get(number) === m.category),
        'Check room numbers, category and overlapping pools.',
      );
      seen.set(number, m.category);
    }
  }
  requireThat((await site(c.tx, c.p)).live, 'Activate verified reception inventory first.');
  const [key] = await c.tx.$queryRaw<
    unknown[]
  >`select 1 from channel_keys where property_id=${c.p}`;
  requireThat(key, 'Generate a signing key first.');
}
export async function channel(tx: Tx, p: string) {
  const s = await site(tx, p),
    q = rule(s, page);
  return {
    ...s,
    q,
    provider: q.partnerCode + '/' + q.partnerHotel,
    version: lookup(s, 'GuestPolicy', page)?.revision ?? 0,
  };
}
export type Channel = Awaited<ReturnType<typeof channel>>;
export async function issue(c: Channel, reason: string, subject: string) {
  await c.tx
    .$executeRaw`insert into channel_issues(property_id,provider,id,reason,subject,owner_id) values(${c.p},${c.provider},${randomUUID()},${reason},${subject},${c.q.reviewOwner}) on conflict do nothing`;
}
export async function receive(c: Channel, e: Event) {
  const { tx, p, provider } = c;
  const created =
    await tx.$executeRaw`insert into channel_inbox(property_id,provider,event,external_id,revision,body,policy_revision) values(${p},${provider},${e.event},${e.external},${e.revision},${JSON.stringify(e)}::jsonb,${c.version}) on conflict do nothing`;
  if (!created) {
    const [r] = await tx.$queryRaw<
      { same: boolean; state: string }[]
    >`select body=${JSON.stringify(e)}::jsonb as same,state from channel_inbox where property_id=${p} and provider=${provider} and event=${e.event}`;
    if (!r.same) {
      await issue(c, 'Event ID conflict', e.event);
      return 'Conflict';
    }
    return r.state;
  }
  return 'Received';
}
type Mapping = ReturnType<typeof mappings>[number];
export function offers(
  c: Site,
  m: Mapping,
  rooms: { id: string; number: string; version?: number }[],
  start: string,
  end: string,
  guests: number,
) {
  return pricedRooms(
    c,
    rooms.filter((r) => m.rooms.includes(r.number)),
    start,
    end,
    guests,
  ).filter(
    (o) =>
      o.type === m.type &&
      o.plan === m.plan &&
      !o.price.requiresApproval &&
      o.price.inclusive === (m.tax === 'inclusive'),
  );
}
type Link = { booking: string; guest_key: string; revision: number; local_revision: number };
async function apply(c: Channel, e: Event, link?: Link) {
  const { tx, p, provider } = c;
  if (!c.live) return 'Writer paused';
  if (link?.guest_key !== undefined && link.guest_key !== e.guest) return 'Guest mismatch';
  if (!link !== (e.action === 'create')) return 'Invalid transition';
  const b = link
    ? (await bookings({ ...c, access: { front: false } }, link.booking))[0]
    : undefined;
  if (link) {
    if (
      !b ||
      b.revision !== link.local_revision ||
      b.state !== 'Confirmed' ||
      b.source !== 'Third party'
    )
      return 'Local reservation changed';
    const [blocked] = await tx.$queryRaw<
      unknown[]
    >`select 1 from reception_allocations where property_id=${p} and booking=${b.id}`;
    if (blocked || b.financePending || Number(b.deposit) > 0)
      return 'Review payment or offline allocation';
  }
  const bookingId = b?.id ?? randomUUID();
  if (e.action === 'cancel') {
    if (!b) return 'Missing reservation';
    await releaseBooking(c, 'Cancel', { bookingRevision: String(b.revision) }, b);
  } else {
    const m = mappings(c.q).find((x) => x.category === e.category && x.rate === e.rate);
    if (!m) return 'Unmapped room or rate';
    if (
      e.arrival < c.today ||
      e.departure <= e.arrival ||
      e.departure > dayOffset(c.today, c.q.feedDays)
    )
      return 'Outside sale window';
    await expireHolds(tx, p);
    const select = async (room?: string) =>
      offers(
        c,
        m,
        await availableRooms(c, e.arrival, e.departure, room, b?.id),
        e.arrival,
        e.departure,
        e.guests,
      ).filter((o) => o.price.total === e.total);
    const candidates = await select();
    const first = candidates.find((o) => o.room === b?.room) ?? candidates[0];
    if (!first) return 'No capacity or price mismatch';
    await lockRooms(c, [...new Set([first.room, b?.room ?? first.room])]);
    const [o] = await select(first.room);
    if (!o) return 'Inventory changed';
    if (b)
      await replaceClaim(c, b, {
        room: o.room,
        plan: o.plan,
        start: e.arrival,
        end: e.departure,
        guests: e.guests,
        price: o.price,
      });
    else {
      const ref = 'EXT-' + bookingId.replaceAll('-', '').slice(0, 20).toUpperCase();
      await storeOffer(
        c,
        {
          room: o.room,
          plan: o.plan,
          start: e.arrival,
          end: e.departure,
          guests: String(e.guests),
          reference: ref,
          bookingSource: 'Third party',
          termsRef: ref,
          contactRef: ref,
          minutes: '5',
        },
        bookingId,
        o,
      );
      current(
        await confirmClaim(c, {
          id: bookingId,
          room: o.room,
          arrival: e.arrival,
          departure: e.departure,
        }),
      );
    }
  }
  await tx.$executeRaw`insert into channel_links(property_id,provider,external_id,booking,guest_key,revision,local_revision) values(${p},${provider},${e.external},${bookingId},${e.guest},${e.revision},${b ? b.revision + 1 : 2}) on conflict(property_id,provider,external_id) do update set revision=excluded.revision,local_revision=excluded.local_revision`;
  return 'Applied';
}
// Receive commits first. A failed transaction leaves an intact inbox record for recovery.
export async function processEvent(tx: Tx, p: string, provider: string, event: string) {
  await lock(tx, p);
  const c = await channel(tx, p);
  if (!c.q.enabled || c.provider !== provider) return 'Disabled';
  const [r] = await tx.$queryRaw<
    { body: Event; state: string; policy_revision: number }[]
  >`select body,state,policy_revision from channel_inbox where property_id=${p} and provider=${provider} and event=${event}`;
  if (!r || !['Received', 'Waiting'].includes(r.state)) return r?.state ?? 'Missing';
  const e = r.body;
  const [link] = await tx.$queryRaw<
    Link[]
  >`select * from channel_links where property_id=${p} and provider=${provider} and external_id=${e.external}`;
  const next = (link?.revision ?? 0) + 1;
  let state: string;
  if (r.policy_revision !== c.version) state = 'Configuration changed';
  else if (e.revision < next) {
    const [old] = await tx.$queryRaw<
      { same: boolean }[]
    >`select (body-'event')=(${JSON.stringify(e)}::jsonb-'event') same from channel_inbox where property_id=${p} and provider=${provider} and external_id=${e.external} and revision=${e.revision} and state='Applied'`;
    state = old?.same ? 'Duplicate' : 'Revision conflict';
  } else if (e.revision > next) state = 'Waiting';
  else state = await apply(c, e, link);
  await tx.$executeRaw`update channel_inbox set state=${state},processed=now() where property_id=${p} and provider=${provider} and event=${event}`;
  if (!['Applied', 'Duplicate'].includes(state))
    await issue(
      c,
      state === 'Waiting' ? 'Missing earlier revision' : state,
      e.external + ' / ' + event,
    );
  return state;
}

export async function dashboard(c: Ctx) {
  const { p, tx } = c;
  const [key] = await tx.$queryRaw<
    { version: number }[]
  >`select version from channel_keys where property_id=${p}`;
  const issues =
    await tx.$queryRaw`select id,provider,reason,subject,owner_id as owner,opened from channel_issues where property_id=${p} and closed is null order by opened limit 100`;
  const events =
    await tx.$queryRaw`select i.provider,i.event,i.external_id as external,i.revision,i.state,b.reference from channel_inbox i left join channel_links l using(property_id,provider,external_id) left join hotel_bookings b on b.id=l.booking and b.property_id=l.property_id where i.property_id=${p} order by i.received desc limit 25`;
  const feeds =
    await tx.$queryRaw`select provider,seq::text,state,attempts,created,acknowledged from channel_feed where property_id=${p} order by created desc limit 10`;
  return {
    issues,
    events,
    feeds,
    keyVersion: key?.version ?? 0,
    staff: c.staff.filter((s) => !s.outlet).map(({ id, name }) => ({ id, name })),
  };
}
export const channelAction = z.strictObject({
  action: z.enum(['rotate', 'assign', 'close']),
  reason: z.string().trim().min(4).max(150),
  id: z.uuid().optional(),
  owner: z.uuid().optional(),
  version: z.number().int().nonnegative().optional(),
});
