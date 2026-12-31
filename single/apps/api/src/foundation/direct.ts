import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { NotFoundException } from '@nestjs/common';
import { type Control, type Tx, requireThat, current, lookup, days } from './model.js';
import { rule } from './registration-gate.js';
import { lock } from './finance.js';
import { availableRooms, pricedRooms, lockRooms, expireHolds } from './availability.js';
import { storeOffer } from './booking-lifecycle.js';
import { confirmClaim } from './rooms.js';
import { append } from './folio-ledger.js';
import type { Verified } from '../payment/collection-gateway.js';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const key = z.string().regex(/^[a-f0-9]{64}$/);
export const criteria = z.strictObject({
  start: z.iso.date(),
  end: z.iso.date(),
  guests: z.number().int().min(1).max(100),
  category: z.string().max(40).default(''),
});
export const order = criteria.extend({
  offer: key,
  until: z.number().int().safe(),
  secret: key,
  name: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[^\p{Cc}]+$/u),
  email: z.email().max(200),
  accepted: z.literal(true),
});
type Query = z.infer<typeof criteria>;
type Order = z.infer<typeof order>;
export async function site(tx: Tx, p: string) {
  const [hotel] = await tx.$queryRaw<
    { today: string; name: string; live: boolean; currency: string }[]
  >`select (now() at time zone h."timeZone")::date::text today,h.name,h."baseCurrency" currency,
 coalesce(w.mode='reception' and h."baseCurrency"='NGN' and h."timeZone"='Africa/Lagos',false) live
 from properties h left join pilot_writers w on w.property_id=h.id where h.id=${p} and h.status='active'`;
  if (!hotel) throw new NotFoundException();
  const controls = await tx.$queryRaw<
    Control[]
  >`select kind,id,data,revision,code from hotel_controls where property_id=${p} and kind in ('GuestPolicy','RoomType','Rate','RoomBlock')`;
  const settings = rule({ controls }, 'direct-booking');
  return { ...hotel, tx, p, controls, settings, who: null, open: hotel.live && settings.enabled };
}
type Site = Awaited<ReturnType<typeof site>>;
const codes = (s: string) => s.split(',').map((x) => x.trim());
export function info(c: Site) {
  const plans = codes(c.settings.publicPlans);
  return {
    name: c.name,
    today: c.today,
    open: c.open,
    categories: c.open
      ? [
          ...new Set(
            c.controls
              .filter((x) => x.kind === 'Rate' && plans.includes(x.code))
              .map((x) => x.data.type),
          ),
        ]
      : [],
  };
}
async function inventory(c: Site, q: Query, until: number, room?: string) {
  requireThat(c.open, 'Online sales closed');
  requireThat(days(q.start, q.end) <= 31, 'Maximum 31 nights');
  const { publicRooms, publicPlans, webDeposit, cancellationText, privacyText, webMinutes } =
    c.settings;
  const rooms = codes(publicRooms),
    plans = codes(publicPlans);
  const allowed = (await availableRooms(c, q.start, q.end, room)).filter((r) =>
    rooms.includes(r.number),
  );
  const revision = lookup(c, 'GuestPolicy', 'direct-booking')?.revision;
  return pricedRooms(c, allowed, q.start, q.end, q.guests)
    .filter(
      (o) =>
        plans.includes(o.plan) &&
        (!q.category || q.category === o.type) &&
        !o.price.requiresApproval &&
        !o.price.lines.some((l) => ['Corporate', 'Negotiated'].includes(l.category)),
    )
    .map((o) => ({
      o,
      view: {
        category: o.type,
        plan: o.plan,
        price: o.price,
        deposit: Math.ceil((o.price.total * webDeposit) / 100),
        cancellationText,
        privacyText,
        webMinutes,
        until,
        offer: digest(JSON.stringify([c.p, revision, o.quoteVersion, o.price, until])),
      },
    }));
}
export async function search(c: Site, q: Query) {
  const rows = await inventory(c, q, Date.now() + 300000);
  const unique = new Map<string, (typeof rows)[number]['view']>();
  for (const { view } of rows) unique.set(view.plan, view);
  return [...unique.values()];
}
export async function reserve(tx: Tx, p: string, q: Order, encrypt: (s: string) => string) {
  await lock(tx, p);
  const token = digest(q.secret),
    fingerprint = digest(JSON.stringify(q));
  const [prior] = await tx.$queryRaw<
    { request_hash: string }[]
  >`select request_hash from direct_web where property_id=${p} and token_hash=${token}`;
  if (prior) {
    current(prior.request_hash === fingerprint);
    return;
  }
  const c = await site(tx, p);
  current(q.until > Date.now() && q.until <= Date.now() + 300000);
  await expireHolds(tx, p);
  const match = (await inventory(c, q, q.until)).find((r) => r.view.offer === q.offer);
  current(match);
  await lockRooms(c, [match.o.room]);
  const refreshed = (await inventory(c, q, q.until, match.o.room)).find(
    (r) => r.view.offer === q.offer,
  );
  current(refreshed && q.until > Date.now());
  const { o, view } = refreshed;
  const [{ n }] = await tx.$queryRaw<
    { n: number }[]
  >`select count(*)::int n from direct_web w join hotel_bookings b on w.property_id=b.property_id and w.booking=b.id where w.property_id=${p} and b.state='Held'`;
  current(n < c.settings.poolLimit);
  const id = randomUUID(),
    reference = 'WEB-' + randomBytes(8).toString('hex').toUpperCase();
  await storeOffer(
    c,
    {
      start: q.start,
      end: q.end,
      guests: String(q.guests),
      plan: o.plan,
      room: o.room,
      minutes: String(view.webMinutes),
      bookingSource: 'Website',
      contactRef: reference,
      termsRef: reference,
      reference,
    },
    id,
    o,
  );
  await tx.$executeRaw`insert into direct_web(property_id,booking,token_hash,request_hash,contact,terms,due,gateway_ref,payment)
 values(${p},${id},${token},${fingerprint},${encrypt(JSON.stringify({ email: q.email, name: q.name }))},${JSON.stringify(view)}::jsonb,${view.deposit},${'HQW-' + randomUUID()},${view.deposit ? 'Pending' : 'At hotel'})`;
  if (!view.deposit)
    current(await confirmClaim(c, { id, room: o.room, arrival: q.start, departure: q.end }));
}
export async function status(tx: Tx, p: string, secret: string) {
  const [row] = await tx.$queryRaw<
    {
      reference: string;
      state: string;
      payment: string;
      arrival: string;
      departure: string;
      total: number;
      deposit: number;
      expires: Date | null;
      url: string | null;
      paid: number;
    }[]
  >`
 select b.reference,case when b.state='Held' and b.expires<=now() then 'Expired' else b.state end state,b.arrival::text,b.departure::text,
 b.expires,(b.price_snapshot->>'total')::int total,b.deposit::int paid,w.due deposit,w.payment,
 case when b.state='Held' and b.expires>now() and b.revision=1 and w.payment='Pending' then w.checkout_url end url
 from direct_web w join hotel_bookings b on b.property_id=w.property_id and b.id=w.booking where w.property_id=${p} and w.token_hash=${digest(secret)}`;
  if (!row) throw new NotFoundException();
  return row;
}
export async function attempt(tx: Tx, p: string, secret: string) {
  const [a] = await tx.$queryRaw<
    { ref: string; due: number; contact: string; started: boolean; url: string | null }[]
  >`
 select w.gateway_ref ref,w.due,w.contact,w.next_check is not null started,w.checkout_url url from direct_web w join hotel_bookings b on w.property_id=b.property_id and w.booking=b.id where w.property_id=${p} and token_hash=${digest(secret)} and w.payment='Pending' and b.revision=1 and b.state='Held' and b.expires>now()`;
  if (!a) throw new NotFoundException();
  return a;
}
export async function settle(tx: Tx, p: string, ref: string, v: Verified) {
  await lock(tx, p);
  const c = await site(tx, p);
  const [b] = await tx.$queryRaw<
    {
      id: string;
      state: string;
      room: string;
      arrival: string;
      departure: string;
      revision: number;
      due: number;
      deposit: number;
      reference: string;
      payment: string;
    }[]
  >`select b.id,b.state,b.room,b.arrival::text,b.departure::text,b.revision,w.due,b.deposit::int,b.reference,w.payment
 from direct_web w join hotel_bookings b on w.property_id=b.property_id and w.booking=b.id where w.property_id=${p} and w.gateway_ref=${ref} for update`;
  if (!b || b.payment !== 'Pending') return;
  current(v.reference === ref && v.status === 'success' && v.currency === 'NGN');
  const ok =
    c.live &&
    b.state === 'Held' &&
    b.revision === 1 &&
    b.arrival >= c.today &&
    !b.deposit &&
    v.amount === b.due &&
    (await confirmClaim(c, b));
  if (ok) {
    const event = 'reservation/' + ref.toLowerCase();
    await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},'shared',${event},${b.reference + ' · ' + ref},'Bank','Guest advances',${b.due})`;
    await append({ ...c, who: 'direct-web' }, b.id, 'advance', b.due, event);
    await tx.$executeRaw`update hotel_bookings set deposit=${b.due} where property_id=${p} and id=${b.id}`;
    await tx.$executeRaw`insert into direct_messages(property_id,booking,revision,kind) values(${p},${b.id},${b.revision + 1},'Receipt')`;
  }
  await tx.$executeRaw`update direct_web set payment=${ok ? 'Paid' : 'Review'},received=${v.amount},verified_id=${v.id},verified_at=now(),checkout_url=null,next_check=null where property_id=${p} and booking=${b.id}`;
}
