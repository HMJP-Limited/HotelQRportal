import { review } from './night-review.js';
import { drawerEntry } from './drawers.js';
import { checkoutOrders, dirtyRoom } from '../foundation/checkout.js';
import { openCredit, billCompanies } from './company-credit.js';
import { allocate, lodging, append } from './folio-ledger.js';
import { bookings } from './booking-lifecycle.js';
import { rule } from './registration-gate.js';
import { createHash } from 'node:crypto';
import { type Ctx, type Data, amount, save, requireThat, lookup } from './model.js';
import { stayStatement } from '../pms/folio-pdf.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';

export async function deskFolios(c: Pick<Ctx, 'tx' | 'p' | 'currency'>, id?: string) {
  const { tx, p } = c;
  const ids = id
    ? [id]
    : (
        await tx.$queryRaw<
          { id: string }[]
        >`select s.id from desk_current_segments s join rooms r on r.id=s."roomId" where r."propertyId"=${p} and s."checkedOutAt" is null`
      ).map((s) => s.id);
  if (!ids.length) return [];
  const parts = await tx.roomStay.findMany({
    where: {
      source: 'desk_pilot',
      room: { propertyId: p },
      OR: [{ id: { in: ids } }, { folioGroupId: { in: ids } }],
    },
    include: { room: true },
  });
  const credit = await openCredit(tx, p);
  const roots = parts.filter((s) => !s.folioGroupId);
  const segments = new Map(parts.map((s) => [s.id, s]));
  const bills = await tx.order.findMany({
    where: {
      propertyId: p,
      isSynthetic: false,
      roomStayId: { in: [...segments.keys()] },
      OR: [{ paymentMethod: 'room_charge' }, { pmsPostings: { some: {} } }],
    },
    include: { ...billPayments, pmsPostings: true },
    orderBy: { id: 'asc' },
  });
  return roots.flatMap((s) => {
    const active = parts.find((t) => t.folioGroupId === s.id && !t.checkedOutAt) ?? s;
    if (!id && active.checkedOutAt) return [];

    const base = stayStatement.parse(s.stayCharges);
    const charges = bills
      .filter((b) => b.roomStayId === s.id || segments.get(b.roomStayId!)?.folioGroupId === s.id)
      .map((b) => {
        const posted = b.pmsPostings.filter((x) => x.status === 'posted');
        const value = posted.reduce((n, x) => n + x.amountMinor, 0);
        const cancelled = ['cancelled', 'voided', 'expired'].includes(b.status);
        const hold =
          b.currency !== base.currency ||
          b.roomId !== segments.get(b.roomStayId!)?.roomId ||
          b.pmsPostings.some((t) => !['posted', 'reversed', 'cancelled'].includes(t.status)) ||
          posted.some((t) => t.pmsFolioRef !== s.folioRef) ||
          (cancelled
            ? value !== 0
            : !['completed', 'delivered', 'completed_with_comp'].includes(b.status) ||
              dueOnBill({ ...b, pmsPostings: posted }) !== 0);
        return { number: b.number, value, hold };
      });
    const holds = credit.filter((h) => h.booking === s.id);
    const company = holds.filter((h) => h.state === 'approved').reduce((n, h) => n + h.amount, 0);
    const total = base.accommodation + base.other + charges.reduce((n, b) => n + b.value, 0);
    return {
      id: s.id,
      reference: s.folioRef,
      segment: active.id,
      number: active.room.number,
      room: active.roomId,
      base,
      charges,
      total,
      holds,
      company,
      due: total - base.paid - company,
      blocked: base.currency !== c.currency || charges.some((b) => b.hold) || !!active.checkedOutAt,
    };
  });
}
export async function reviewDeparture(c: Ctx, v: Data, deposit: number, room: string) {
  const { tx, p } = c;
  await tx.$queryRaw`select id from rooms where id=${room} and "propertyId"=${p} for update`;
  await checkoutOrders(tx, p, v.booking);
  const [f] = await deskFolios(c, v.booking);
  requireThat(
    f &&
      !f.blocked &&
      f.room === room &&
      deposit === f.base.paid &&
      f.total <= 2147483647 &&
      ((!rule(c, 'receipts').enabled && !rule(c, 'checkout').prepaidOnly) || f.due === 0) &&
      f.due === amount(v.total),
    'Check the current folio, posting status, verified payment and exact balance.',
  );
  const b = (await bookings(c)).find((x) => x.id === v.booking);
  requireThat(
    b && !b.financePending && b.total === f.base.accommodation,
    'Resolve pending advances and verify the agreed price.',
  );
  requireThat(
    f.due >= 0 && !f.holds.some((h) => h.state === 'reserved'),
    'Complete company credit review before checkout.',
  );
  return { b, f };
}
export async function depart(c: Ctx, v: Data, deposit: number, room: string) {
  const { tx, p } = c;
  const { b, f } = await reviewDeparture(c, v, deposit, room);
  const invoices = await billCompanies(c, b, f.holds, {
    lodging: f.base.accommodation,
    extras: f.base.other,
    outlets: f.charges.reduce((n, x) => n + x.value, 0),
  });
  await allocate(c, b.id, deposit);
  await lodging(c, b, 'settle');
  if (f.base.other) await append(c, b.id, 'extra', f.base.other, 'extra/' + b.id);
  if (f.due) await append(c, b.id, 'settle', f.due, 'settle/' + v.reference.toLowerCase());
  const event = 'departure/' + v.reference.toLowerCase();
  const ref = f.reference + ' · ' + v.reference;
  // POS has already debited Room receivables and recognised the sale.
  const post = async (suffix: string, debit: string, credit: string, n: number) => {
    if (n)
      requireThat(
        await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},'shared',${event + suffix},${ref},${debit},${credit},${n}) on conflict do nothing`,
        'Departure reference already posted.',
      );
  };
  await post('/room', 'Room receivables', 'Accommodation', f.base.accommodation);
  await post('/advance', 'Guest advances', 'Room receivables', deposit);
  await post('/payment', v.account, 'Room receivables', f.due);
  if (f.due)
    await drawerEntry(
      c,
      event + '/payment',
      v.account === 'Cash' ? 'cash' : 'bank',
      f.due,
      v.reference,
    );
  await tx.$executeRaw`update guest_register set departed=now(),role=case when role='Visitor' then 'Exited' else role end where property_id=${p} and booking=${v.booking} and departed is null`;
  const at = new Date();
  await tx.roomStay.update({
    where: { id: f.segment },
    data: { checkedOutAt: at, canCharge: false },
  });
  await tx.roomStay.update({
    where: { id: v.booking },
    data: {
      stayCharges: { ...f.base, paid: f.total, revision: f.base.revision + 1 },
    },
  });
  await tx.$executeRaw`update hotel_bookings set deposit=0 where property_id=${p} and id=${v.booking}`;
  await tx.$executeRaw`delete from hotel_nights where property_id=${p} and booking=${v.booking} and night>=${c.today}::date`;
  const payments =
    await tx.$queryRaw`select coalesce(a.result->>'method',e.kind) as kind,e.amount::int amount,e.service_day::text as "day" from folio_entries e left join folio_actions a on a.property_id=e.property_id and a.booking=e.booking and e.source='reservation/'||lower(a.result->>'receipt') where e.property_id=${p} and e.booking=${b.id} and e.kind in ('advance','refund','import','settle') order by e.id`;
  await dirtyRoom(tx, p, b.id, room, f.segment, c.who, at, {
    reference: f.reference,
    number: f.number,
    arrival: b.arrival,
    base: f.base,
    charges: f.charges,
    total: f.total,
    company: f.company,
    payments,
  });
  return {
    invoices,
    booking: v.booking,
    deposit,
    received: f.due,
    total: f.total,
    charges: f.charges,
  };
}
async function liveNight(c: Ctx, day: string) {
  const enabled = rule(c, 'business-date').enabled;
  const { tx, p, zone } = c;
  const rows = await tx.$queryRaw<
    { event: string; debit: string; credit: string; n: number; ref: string }[]
  >`
 select j.event,j.debit,j.credit,j.amount::float8 n,j.reference ref from store_effective24 j
 left join lodging_event_dates d on d.property_id=j.property_id and d.kind='store_postings' and d.event=j.event
 where j.property_id=${p} and coalesce(case when ${zone}='Africa/Lagos' then d.business_day end,(j.created at time zone ${zone})::date)=${day}::date and
 (j.event like 'reservation/%' or j.event like 'departure/%' or j.event like 'folio/%' or (${enabled} and j.event like 'company/%')) order by j.event`;
  const net = (account: string) =>
    rows.reduce(
      (n, r) => n + (r.debit === account ? r.n : 0) - (r.credit === account ? r.n : 0),
      0,
    );
  const open = await tx.$queryRaw<
    { reference: string }[]
  >`select b.reference from hotel_bookings b left join desk_current_segments s on s.id=b.id and s."roomId"=b.room where b.property_id=${p} and b.state='Confirmed' and b.arrival<=${day}::date and (s.id is null or (b.departure<=${day}::date and s."checkedOutAt" is null)) order by b.id`;
  const audit = enabled
    ? { ...(await review(c, day, await deskFolios(c))), company: net('Company receivables') }
    : undefined;
  const key = createHash('sha256')
    .update(JSON.stringify(audit ? [rows, open, audit] : [rows, open]))
    .digest('hex');
  return {
    audit,
    cash: net('Cash'),
    bank: net('Bank'),
    room: -net('Accommodation') || 0,
    pos: rows.filter((x) => x.event.startsWith('folio/')).reduce((n, x) => n + x.n, 0),
    advances: -net('Guest advances') || 0,
    receivable: net('Room receivables'),
    open,
    key,
    rows,
    signed: lookup(c, 'Night', day)?.data.key === key,
  };
}
export async function night(c: Ctx, day: string) {
  type Report = Awaited<ReturnType<typeof liveNight>>;
  const [saved] = await c.tx.$queryRaw<
    { report: Report; ticket: string; at: string; digest: string }[]
  >`select report,ticket,signed_at::text as "at",digest from lodging_reports where property_id=${c.p} and day=${day}::date`;
  if (!saved) return liveNight(c, day);
  const adjustments = await c.tx.$queryRaw<
    { source: string; day: string; amount: number }[]
  >`select e.source,a.posting_day::text as "day",e.amount::int from lodging_adjustments a join folio_entries e on e.property_id=a.property_id and e.booking=a.booking and e.id=a.entry where a.property_id=${c.p} and a.original_day=${day}::date order by a.entry`;
  return {
    ...saved.report,
    signed: true,
    signature: { ticket: saved.ticket, at: saved.at, digest: saved.digest },
    adjustments,
  };
}
export async function signNight(c: Ctx, v: Data, id: string) {
  const n = await night(c, v.day);
  requireThat(
    v.day < c.today &&
      !n.open.length &&
      !n.signed &&
      n.key === v.fingerprint &&
      n.cash === amount(v.cash, true) &&
      n.bank === amount(v.bank, true) &&
      n.room === amount(v.accommodation) &&
      n.pos === amount(v.posted, true),
    'Check the closed day, arrivals, departures and independent tender and charge totals.',
  );
  if (n.audit)
    requireThat(
      !n.audit.issues.length && (!n.audit.missing.length || n.audit.posting),
      'Resolve night exceptions and enable missing room charges before closing.',
    );
  const policy = rule(c, 'folios');
  if (policy.enabled && policy.nightRun)
    for (const b of await bookings(c)) {
      if (
        b.state === 'In house' &&
        b.arrival <= v.day &&
        (!n.audit || n.audit.targets.includes(b.id))
      )
        await lodging(c, b, 'run', v.day);
    }
  if (n.audit) {
    const final = await liveNight(c, v.day);
    requireThat(
      final.audit &&
        !final.audit.issues.length &&
        !final.audit.missing.length &&
        final.audit.pending.every((q) => q.carried && q.reviewer !== c.who),
      'Complete the room and payment reconciliation.',
    );
    const report = JSON.stringify({ ...final, signed: true });
    const count = await c.tx
      .$executeRaw`insert into lodging_reports(property_id,day,ticket,preparer,reviewer,report,digest)
 select property_id,day,ticket,preparer,${c.who},${report}::jsonb,encode(sha256(convert_to(jsonb_build_array(property_id,day,ticket,preparer,${c.who}::text,${report}::jsonb)::text,'UTF8')),'hex') from lodging_runs where property_id=${c.p} and day=${v.day}::date and ticket=${id}`;
    requireThat(count === 1, 'Review the current run.');
    return save(c, 'Night', v.day, { ...v, key: final.key }, id);
  }
  return save(c, 'Night', v.day, { ...v, key: n.key }, id);
}
