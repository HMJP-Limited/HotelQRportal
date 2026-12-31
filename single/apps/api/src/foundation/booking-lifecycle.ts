import type { Price } from './pricing.js';
import { expireHolds, lockRooms, pricedRooms, quotes } from './availability.js';
import { amount, current, days, requireThat, type Ctx, type Data } from './model.js';

export type Booking = {
  id: string;
  reference: string;
  room: string;
  plan: string;
  arrival: string;
  departure: string;
  state: string;
  nightly: number;
  price: Price | null;
  total: number;
  expires: string | null;
  deposit: string;
  revision: number;
  source: string;
  partySize: number | null;
  contactRef: string | null;
  termsRef: string | null;
  responsible: string | null;
  financePending: boolean;
};

export async function bookings(
  c: Pick<Ctx, 'tx' | 'p'> & { access: Pick<Ctx['access'], 'front'> },
  only?: string,
) {
  // Historical bookings keep their original price and state. Read old party and
  // owner evidence without rewriting rows or firing reservation webhooks.
  return c.tx.$queryRaw<Booking[]>`
    select b.id,b.room,b.reference,b.arrival::text,b.departure::text,b.plan,b.nightly,b.price_snapshot as price,
      coalesce((b.price_snapshot->>'total')::int,b.nightly*(b.departure-b.arrival)) as total,
      b.expires::text,b.deposit::text,b.source,b.revision,b.terms_ref as "termsRef",
      case when ${c.access.front} then b.contact_ref end as "contactRef",
      coalesce(b.party_size,case when e.request#>>'{fields,guests}' ~ '^[0-9]{1,3}$'
          then (e.request#>>'{fields,guests}')::int end) as "partySize",
      u.name as responsible,
      (exists(select from folio_pending fp where fp.property_id=b.property_id and fp.booking=b.id)
      or exists(select from folio_incidents fi where fi.property_id=b.property_id and fi.booking=b.id)
      or exists(select 1 from hotel_requests t where t.property_id=b.property_id and t.kind='Deposit'
        and t.state in ('Pending','Endorsed') and t.data->>'booking'=b.id)) as "financePending",
      case when s."checkedOutAt" is not null then 'Departed'
           when s.id is not null then 'In house'
           when b.state='Held' and b.expires<=statement_timestamp() then 'Expired'
           else b.state end as state
    from hotel_bookings b
    left join desk_current_segments s on s.id=b.id and s."roomId"=b.room
    left join hotel_evidence e on e.property_id=b.property_id and e.id=b.id and e.operation='Hold'
    left join users u on u.id=coalesce(b.responsible,e.actor)
    where b.property_id=${c.p} and (${only ?? ''}='' or b.id=${only ?? ''}) order by b.arrival desc,b.reference`;
}

async function claim(
  c: Pick<Ctx, 'tx' | 'p'>,
  id: string,
  room: string,
  start: string,
  end: string,
) {
  const count = await c.tx.$executeRaw`insert into hotel_nights(property_id,room,night,booking)
    select ${c.p},${room},${start}::date+i,${id}
    from generate_series(0,${end}::date-${start}::date-1) i on conflict(room,night) do nothing`;
  current(count === days(start, end));
}

export async function newBooking(c: Ctx, k: string, v: Data, id: string) {
  const { tx, p } = c;
  const enquiry = k === 'Enquiry';
  // An enquiry is a price indication for a preferred room. It makes no claim.
  if (!enquiry) await expireHolds(tx, p);
  const offers =
    enquiry && !v.quoteVersion
      ? pricedRooms(c, [{ id: v.room, number: '' }], v.start, v.end, +v.guests)
      : await quotes(c, { start: v.start, end: v.end, guests: +v.guests }, v.room);
  const offer = offers.find((x) => x.plan === v.plan);
  requireThat(
    offer,
    'Check room, dates, rate and capacity. Refresh availability before holding a room.',
  );
  requireThat(
    enquiry || !offer.price.requiresApproval,
    'Create an enquiry for independent eligibility review.',
  );
  if (v.quoteVersion || (!enquiry && offer.managed)) current(v.quoteVersion === offer.quoteVersion);
  return storeOffer(c, v, id, offer, enquiry);
}

// Call only after rechecking the chosen price under the property and room locks.
export async function storeOffer(
  c: Pick<Ctx, 'tx' | 'p'> & { who: string | null },
  v: Data,
  id: string,
  offer: ReturnType<typeof pricedRooms>[number],
  enquiry = false,
) {
  const { tx, p, who } = c;
  const state = enquiry ? 'Enquiry' : 'Held';
  requireThat(
    await tx.$executeRaw`
    insert into hotel_bookings(property_id,id,room,reference,arrival,departure,plan,nightly,state,expires,
       source,contact_ref,party_size,terms_ref,responsible,price_snapshot)
    values(${p},${id},${v.room},${v.reference},${v.start}::date,${v.end}::date,${v.plan},${offer.nightly},${state},
       case when ${enquiry} then null else statement_timestamp()+${Number(v.minutes || 0)}*interval '1 minute' end,
       ${v.bookingSource ?? 'Legacy'},${v.contactRef ?? null},${+v.guests},${v.termsRef ?? null},${who},${JSON.stringify(offer.price)}::jsonb)
    on conflict do nothing`,
    'Booking reference already used',
  );
  if (!enquiry) await claim(c, id, v.room, v.start, v.end);
  return {
    booking: id,
    after: state,
    price: offer.price,
    nightly: offer.nightly,
    nights: days(v.start, v.end),
  };
}

export function checkRevision(b: Booking, v: Data) {
  // Older clients only know direct holds and their first confirmation.
  const legacy =
    b.revision === 1 || (b.source === 'Legacy' && b.state === 'Confirmed' && b.revision === 2);
  current(v.bookingRevision === undefined ? legacy : Number(v.bookingRevision) === b.revision);
}

export async function changeBooking(c: Ctx, k: string, v: Data, b: Booking) {
  const { tx, p } = c;
  checkRevision(b, v);
  const convert = k === 'Convert';
  const enquiry = b.state === 'Enquiry';
  requireThat(
    convert ? enquiry : ['Enquiry', 'Held', 'Confirmed'].includes(b.state),
    'Only open enquiries, active holds and unoccupied reservations can change.',
  );
  requireThat(!b.financePending, 'Complete the pending deposit review first.');
  const room = convert ? b.room : v.room,
    plan = convert ? b.plan : v.plan;
  const start = convert ? b.arrival : v.start,
    end = convert ? b.departure : v.end;
  const guests = convert ? Number(b.partySize) : Number(v.guests);
  requireThat(guests > 0, 'Check the guest count');
  await lockRooms(c, [b.room, room]);
  await expireHolds(tx, p);
  const allocate = !enquiry || convert;
  const offers = allocate
    ? await quotes(c, { start, end, guests }, room, b.id)
    : pricedRooms(c, [{ id: room, number: '' }], start, end, guests);
  const offer = offers.find((x) => x.plan === plan);
  requireThat(offer, 'Room or rate unavailable. The original reservation is unchanged.');
  if (!convert && (offer.managed || v.quoteVersion)) {
    const displayed = pricedRooms(c, [{ id: room, number: '' }], start, end, guests).find(
      (x) => x.plan === plan,
    );
    current(v.quoteVersion && v.quoteVersion === displayed?.quoteVersion);
  }
  const price = convert && b.price ? b.price : offer.price;
  const total = price.total;
  if (convert) {
    current(
      b.price
        ? b.price.revision === offer.price.revision
        : !offer.managed && offer.nightly === b.nightly,
    );
    requireThat(
      !price.requiresApproval || price.approval,
      'Independent eligibility approval required.',
    );
    const pending = await tx.$queryRaw<
      unknown[]
    >`select id from booking_concessions where property_id=${p} and booking=${b.id} and revision=${b.revision} and decision is null`;
    requireThat(!pending.length, 'Resolve the pending price review first.');
  } else
    requireThat(
      total === amount(v.agreedTotal),
      'Verify the agreed accommodation total before changing the booking.',
    );
  requireThat(
    Number(b.deposit) <= total,
    'Review and refund the excess advance with finance first.',
  );
  requireThat(
    !allocate || !price.requiresApproval || price.approval,
    'Request a reviewed enquiry for a restricted rate.',
  );
  const state = await replaceClaim(
    c,
    b,
    { room, plan, start, end, guests, price },
    convert,
    Number(v.minutes || 0),
  );
  return {
    booking: b.id,
    before: b.state,
    after: state,
    previousRoom: b.room,
    previousStart: b.arrival,
    previousEnd: b.departure,
    previousPlan: b.plan,
    previousNightly: b.nightly,
    previousGuests: b.partySize,
    nightly: price.lines[0].total,
    previousPrice: b.price,
    price,
    total,
    revision: b.revision + 1,
  };
}

// The caller holds the property and room locks and has rechecked the quote.
export async function replaceClaim(
  c: Pick<Ctx, 'tx' | 'p'> & { who: string | null },
  b: Booking,
  next: { room: string; plan: string; start: string; end: string; guests: number; price: Price },
  convert = false,
  minutes = 0,
) {
  const { tx, p, who } = c;
  const { room, plan, start, end, guests, price } = next;
  const allocate = b.state !== 'Enquiry' || convert;
  const state = convert ? 'Held' : b.state;
  // All three writes share the command transaction. Any failed replacement,
  // including a partial claim, rolls back to the prior room, dates and balance.
  current(
    await tx.$executeRaw`update hotel_bookings set room=${room},plan=${plan},arrival=${start}::date,
      departure=${end}::date,party_size=${guests},nightly=${price.lines[0].total},price_snapshot=${JSON.stringify(price)}::jsonb,state=${state},responsible=${who},
      revision=revision+1,expires=case when ${convert} then statement_timestamp()+${minutes}*interval '1 minute' else expires end
      where property_id=${p} and id=${b.id} and revision=${b.revision} and state=${b.state}
      and (state<>'Held' or expires>statement_timestamp())`,
  );
  if (allocate) {
    await tx.$executeRaw`delete from hotel_nights where property_id=${p} and booking=${b.id}`;
    await claim(c, b.id, room, start, end);
  }
  return state;
}
export async function releaseBooking(
  c: Pick<Ctx, 'p' | 'tx' | 'today'> & { who: string | null },
  k: string,
  v: Data,
  b: Booking,
) {
  const { tx, p } = c;
  checkRevision(b, v);
  const missed = k === 'NoShow';
  requireThat(
    missed
      ? b.state === 'Confirmed' && b.arrival < c.today
      : k === 'Cancel' && ['Enquiry', 'Held', 'Confirmed'].includes(b.state),
    missed
      ? 'Only confirmed, unoccupied bookings after the hotel arrival day can be marked no-show.'
      : 'Select an open reservation.',
  );
  requireThat(
    !b.financePending && Number(b.deposit) === 0,
    'Resolve pending payments and obtain an approved refund in Booking deposit or refund before release.',
  );
  await lockRooms(c, [b.room]);
  const state = missed ? 'No-show' : 'Cancelled';
  current(
    await tx.$executeRaw`update hotel_bookings set state=${state},expires=null,responsible=${c.who},revision=revision+1
    where property_id=${p} and id=${b.id} and revision=${b.revision} and state=${b.state} and deposit=0
    and (state<>'Held' or expires>statement_timestamp())
    and not exists(select 1 from desk_current_segments where id=${b.id} and "roomId"=${b.room})`,
  );
  await tx.$executeRaw`delete from hotel_nights where booking=${b.id} and property_id=${p}`;
  return { booking: b.id, before: b.state, after: state };
}
