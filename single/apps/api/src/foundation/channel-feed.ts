import { type z } from 'zod';
import { dayOffset, requireThat, type Tx } from './model.js';
import { lock } from './finance.js';
import { availableRooms } from './availability.js';
import { channel, comparison, issue, mappings, offers, type Channel } from './channel.js';

async function inventory(c: Channel, date: string) {
  const end = dayOffset(date, 1);
  const rooms = c.live ? await availableRooms(c, date, end) : [];
  return mappings(c.q).map((m) => {
    const quoted = offers(c, m, rooms, date, end, 1);
    return {
      date,
      category: m.category,
      rate: m.rate,
      available: quoted.length,
      nightly: quoted[0]?.price.total ?? null,
      tax: m.tax,
    };
  });
}
type Feed = {
  seq: string;
  state: string;
  attempts: number;
  due: boolean;
  payload: unknown;
  expired: boolean;
  policy_revision: number;
};
async function latest(c: Channel) {
  const [row] = await c.tx.$queryRaw<
    Feed[]
  >`select seq::text,state,attempts,due<=now() due,payload,policy_revision,created+(${c.q.refreshMinutes} * interval '1 minute')<=now() expired from channel_feed where property_id=${c.p} and provider=${c.provider} order by channel_feed.seq desc limit 1`;
  return row;
}
// Build full, monotonic snapshots after source transactions commit. Publish by authenticated pull.
export async function publish(tx: Tx, p: string) {
  await lock(tx, p);
  const c = await channel(tx, p);
  if (!c.q.enabled) return;
  const old = await latest(c);
  if (old && old.policy_revision === c.version) {
    if (!old.expired && old.state !== 'Failed') {
      if (old.due && old.attempts >= c.q.maxAttempts && old.state === 'Sent') await fail(c, old);
      return;
    }
    if (!old.expired) return;
    if (!['Acknowledged', 'Failed'].includes(old.state)) await fail(c, old);
  }
  const rows = [];
  for (let i = 0; i < c.q.feedDays; i++) rows.push(...(await inventory(c, dayOffset(c.today, i))));
  const payload = { currency: 'NGN', party: 1, stop: !c.live, rows };
  await tx.$executeRaw`insert into channel_feed(property_id,provider,policy_revision,payload) values(${p},${c.provider},${c.version},${JSON.stringify(payload)}::jsonb)`;
}
async function fail(c: Channel, r: Feed) {
  await c.tx
    .$executeRaw`update channel_feed set state='Failed' where property_id=${c.p} and provider=${c.provider} and seq=${r.seq}::bigint`;
  await issue(c, 'Stale inventory or missing acknowledgement', 'Check feed history');
}
export async function pull(c: Channel) {
  const row = await latest(c);
  if (!c.live || !row || row.expired || row.policy_revision !== c.version || row.state === 'Failed')
    return { stop: true };
  if (row.state === 'Acknowledged' || !row.due) return { unchanged: true, sequence: row.seq };
  if (row.attempts >= c.q.maxAttempts) {
    await fail(c, row);
    return { stop: true };
  }
  const [delivery] = await c.tx.$queryRaw<
    { validUntil: Date }[]
  >`update channel_feed set attempts=attempts+1,state='Sent',due=now()+interval '1 second'*${Math.min(120, 10 * 2 ** row.attempts)} where property_id=${c.p} and provider=${c.provider} and seq=${row.seq}::bigint returning created+interval '1 minute'*${c.q.refreshMinutes} as "validUntil"`;
  return { sequence: row.seq, validUntil: delivery.validUntil, snapshot: row.payload };
}
export async function ack(c: Channel, seq: string) {
  const row = await latest(c);
  requireThat(
    row &&
      row.seq === seq &&
      row.policy_revision === c.version &&
      !row.expired &&
      ['Sent', 'Acknowledged'].includes(row.state),
    'Unknown or stale delivery',
  );
  await c.tx
    .$executeRaw`update channel_feed set acknowledged=coalesce(acknowledged,now()),state='Acknowledged' where property_id=${c.p} and provider=${c.provider} and seq=${seq}::bigint`;
  return { acknowledged: seq };
}
export async function compare(c: Channel, q: z.infer<typeof comparison>) {
  const { tx, p, provider } = c;
  requireThat(
    q.date >= c.today && q.date < dayOffset(c.today, c.q.feedDays),
    'Outside comparison window',
  );
  const m = mappings(c.q).find((x) => x.category === q.category && x.rate === q.rate);
  requireThat(m, 'Unknown mapping');
  const row = (await inventory(c, q.date)).find(
    (x) => x.category === q.category && x.rate === q.rate,
  )!;
  const local = await tx.$queryRaw<
    { external: string; paid: number }[]
  >`select l.external_id as external,b.deposit::int paid from channel_links l join hotel_bookings b on b.property_id=l.property_id and b.id=l.booking join rooms r on r.id=b.room and r."propertyId"=b.property_id where l.property_id=${p} and l.provider=${provider} and b.state='Confirmed' and b.arrival<=${q.date}::date and b.departure>${q.date}::date and b.plan=${m.plan} and r.number=any(${m.rooms}::text[])`;
  const scope = q.date + ' / ' + q.category + ' / ' + q.rate;
  const differences: { reason: string; subject: string }[] = [];
  const flag = (reason: string, detail: string) =>
    differences.push({ reason, subject: scope + ' / ' + detail });
  if (row.available !== q.available || row.nightly !== q.nightly)
    flag(
      'Inventory or rate mismatch',
      'local ' +
        row.available +
        ' @ ' +
        row.nightly +
        ', reported ' +
        q.available +
        ' @ ' +
        q.nightly,
    );
  const total = new Map<string, number>(),
    refs = new Set<string>();
  for (const pay of q.payments) {
    if (refs.has(pay.reference)) {
      flag('Duplicate payment reference', pay.reference);
      continue;
    }
    refs.add(pay.reference);
    if (!local.some((b) => b.external === pay.external))
      flag('Unmatched payment', pay.reference + ' / ' + pay.external + ' / ' + pay.kobo);
    total.set(pay.external, (total.get(pay.external) ?? 0) + pay.kobo);
  }
  for (const b of local) {
    if (!q.bookings.includes(b.external)) flag('Absent at partner', b.external);
    if ((total.get(b.external) ?? 0) !== b.paid)
      flag('Deposit mismatch', b.external + ' / ' + b.paid + ' vs ' + (total.get(b.external) ?? 0));
  }
  for (const x of new Set(q.bookings)) {
    if (!local.some((b) => b.external === x)) flag('Missing local booking', x);
    if (q.bookings.indexOf(x) !== q.bookings.lastIndexOf(x)) flag('Duplicate partner booking', x);
  }
  if (differences.length)
    await tx.$executeRaw`insert into channel_issues(property_id,provider,id,reason,subject,owner_id) select ${p},${provider},gen_random_uuid()::text,d.reason,d.subject,${c.q.reviewOwner} from jsonb_to_recordset(${JSON.stringify(differences)}::jsonb) d(reason text,subject text) on conflict do nothing`;
  return { differences: differences.length };
}
