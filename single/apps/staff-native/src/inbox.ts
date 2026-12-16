import { scope, type Outlet, type User } from './policy';

export type Kind = 'placed' | 'ready' | 'payment';
export type Entry = {
  id: string;
  type: Kind;
  number: string;
  time: number;
  read: boolean;
  synced?: boolean;
  resolved: boolean;
};
export type Source = { type: Kind; path: string; workspace?: string };
export const titles = {
  placed: 'New order',
  ready: 'Ready for collection',
  payment: 'Payment to verify',
};
export function sources(user: User, outlet: Outlet) {
  const access = scope(user, outlet);
  const base = '/staff/outlet/' + outlet.id;
  const feeds: Source[] = [];
  if (access.has('kitchen', 'bar', 'manager', 'property_admin'))
    feeds.push({ type: 'placed', path: base + '/kds', workspace: '/kds' });
  else if (access.has('waiter')) feeds.push({ type: 'placed', path: base + '/waiter-board' });
  if (access.has('runner', 'waiter', 'manager'))
    feeds.push({ type: 'ready', path: base + '/ready-queue', workspace: '/runner' });
  if (access.has('cashier'))
    feeds.push({
      type: 'payment',
      path: '/staff/outlets/' + outlet.id + '/manual-payments',
      workspace: '/assisted-orders/cashier',
    });
  return feeds;
}

export type Row = {
  id: string;
  number: string;
  status?: string;
  placedAt?: string;
  readyAt?: string;
};
export function mergeInbox(previous: Entry[], type: Kind, rows: Row[], time: number) {
  const byId = new Map(previous.map((e) => [e.id, e]));
  const current = new Set<string>();
  const fresh: Entry[] = [];
  for (const row of rows) {
    if (!row.id || !row.number || (type !== 'payment' && row.status !== type)) continue;
    const id = type + ':' + row.id;
    if (current.has(id)) continue;
    current.add(id);
    const old = byId.get(id);
    if (old && !old.resolved) continue;
    const when = Date.parse((type === 'ready' ? row.readyAt : row.placedAt) ?? '');
    const entry = {
      id,
      type,
      number: row.number,
      time: Number.isFinite(when) ? when : time,
      read: false,
      resolved: false,
    };
    fresh.push(entry);
    byId.set(id, entry);
  }
  const entries = [...byId.values()]
    .map((e) =>
      e.type === type && !current.has(e.id) && !e.resolved
        ? { ...e, resolved: true, read: true }
        : e,
    )
    .sort((a, b) => b.time - a.time);
  let past = 0;
  return {
    fresh,
    entries: entries.filter((e) => !e.resolved || (++past <= 50 && time - e.time < 8 * 3600000)),
  };
}

export function readEntries(entries: Entry[], id?: string) {
  return entries.map((e) => (id && id !== e.id ? e : { ...e, read: true }));
}
export function tokenFromCard(value: string) {
  return /^https:\/\/[\w.-]+(?::\d+)?\/r\/(v1\.[\w-]{20,64}\.[\w-]{43})\/?(?:[?#].*)?$/.exec(
    value.trim(),
  )?.[1];
}
export function destinations(menu: {
  tables: { id: string; label: string }[];
  rooms: { id: string; number: string }[];
}) {
  return [
    { id: 'pickup', name: 'Pickup' },
    ...menu.tables.map((r) => ({
      id: 'table/' + r.id,
      name: 'Table ' + String(r.label).replace(/^table\s+/i, ''),
    })),
    ...menu.rooms.map((r) => ({ id: 'room/' + r.id, name: 'Room ' + r.number })),
  ];
}

export async function exchangeReads(
  entries: Entry[],
  type: Kind,
  send: (body: { kind: Kind; ids: string[]; read: string[] }) => Promise<{ read: string[] }>,
) {
  const result = new Set<string>();
  const rows = entries.filter((e) => e.type === type && !e.resolved);
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const id = (r: Entry) => r.id.slice(type.length + 1);
    const ids = chunk.map(id);
    const answer = await send({
      kind: type,
      ids,
      read: chunk.filter((r) => r.read && !r.synced).map(id),
    });
    if (!Array.isArray(answer?.read)) throw Error('Read sync unavailable');
    for (const v of answer.read) if (ids.includes(v)) result.add(type + ':' + v);
  }
  return result;
}
