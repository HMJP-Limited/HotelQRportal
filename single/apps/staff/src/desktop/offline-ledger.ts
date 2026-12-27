import type { StaffIdentity } from '../lib/auth.js';
import type { Outlet } from '../features/assisted-orders/page.js';
import { api, ApiError } from '../lib/api.js';
import { read as orders } from '../lib/order-outbox.js';
import { deskSetting, pos, vault } from './bridge.js';
import { offlineNumber } from './local-ticket.js';
import { fresh } from './catalogue.js';

export type Method = 'manual_pos' | 'manual_transfer' | 'cash_on_delivery';
export const labels: Record<Method, string> = {
  manual_pos: 'POS',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash',
};
export const money = (v: number) =>
  '₦' + (v / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function minor(s: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s.trim()))
    throw Error('Enter a valid amount in naira, with up to two decimal places.');
  const [whole, part = ''] = s.trim().split('.');
  const amount = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  if (amount > 2147483647) throw Error('Amount exceeds till limit.');
  return amount;
}
export function dayAt(ms: number, zone: string) {
  return new Date(ms).toLocaleDateString('sv-SE', { timeZone: zone });
}
export type Bill = {
  order: string | null;
  request: string | null;
  number: string;
  location: string;
  revision: number;
  amount: number;
  method: Method;
};
type Snapshot = {
  zone: string;
  deviceId: string;
  methods: Method[];
  day: string | null;
  date: string;
  at: number;
  shift: { name: string; id: string; opening: number; baseline: number } | null;
  orders: Bill[];
};
export type Evidence = Bill & {
  at: number;
  id: string;
  tendered: number | null;
  reference: string | null;
};
export type Result = {
  shiftId?: string;
  resolved?: boolean;
  expected: number;
  counted: number;
  variance: number;
  posted: { id: string; number: string; dailyNumber?: string }[];
  rejected: { id: string; reason: string }[];
};
export type Shift = {
  id: string;
  outlet: string;
  day: string | null;
  shift: string | null;
  date: string;
  zone: string;
  opened: number;
  closed?: number;
  opening: number;
  baseline: number;
  counted?: number;
  entries: Evidence[];
  submitted?: boolean;
  result?: Result;
};
export const event = 'hotelqr:finance';
const prefix = (user: string) => 'hotelqr.finance.' + user + '.';
const snapKey = (user: string, outlet: string) =>
  'hotelqr.catalogue.' + user + '.finance.' + outlet;
const endpoint = (outlet: string) => '/api/v1/staff/outlets/' + outlet + '/offline-finance';
export function permitted(user: StaffIdentity, o: Outlet) {
  return (
    !!pos &&
    !pos.practice &&
    !!pos.independentUnlock &&
    (!deskSetting('outlet') || deskSetting('outlet') === o.id) &&
    user.roles.some(
      (r) =>
        r.role === 'cashier' &&
        r.propertyId === o.propertyId &&
        (!r.outletId || r.outletId === o.id),
    )
  );
}
export function directory(user: StaffIdentity): Outlet[] {
  return (
    JSON.parse(vault.getItem('hotelqr.catalogue.' + user.id + '.directory') || '[]') as Outlet[]
  ).filter((o) => permitted(user, o));
}
export function snapshot(user: string, outlet: string): Snapshot | null {
  return JSON.parse(vault.getItem(snapKey(user, outlet)) || 'null');
}
export function shifts(user: string): Shift[] {
  return (pos?.keys(prefix(user)) ?? [])
    .map((k) => JSON.parse(vault.getItem(k)!) as Shift)
    .sort((a, b) => b.opened - a.opened);
}
function store(user: string, next: Shift) {
  vault.setItem(prefix(user) + next.id, JSON.stringify(next));
  window.dispatchEvent(new Event(event));
}
function current(user: string, id: string) {
  const shift = shifts(user).find((s) => s.id === id);
  if (!shift || shift.result) throw Error('Refresh the shift before continuing.');
  return shift;
}
export async function refreshFinance(user: StaffIdentity, outlet: Outlet) {
  if (!permitted(user, outlet)) return;
  const key = snapKey(user.id, outlet.id);
  try {
    void import('./template-cache.js')
      .then((m) => m.syncTemplates(user.id, outlet.id))
      .catch(() => {});
    const data = await api<Snapshot>(endpoint(outlet.id));
    if (!data.zone || !Array.isArray(data.orders) || !Array.isArray(data.methods))
      throw Error('Offline till unavailable');
    vault.setItem(key, JSON.stringify({ ...data, at: Date.now() }));
    window.dispatchEvent(new Event(event));
  } catch (err) {
    if (err instanceof ApiError && [401, 403, 404].includes(err.status)) vault.removeItem(key);
    throw err;
  }
}
export function candidates(user: string, outlet: string) {
  const snap = snapshot(user, outlet);
  if (!snap || !fresh(snap.at)) return [];
  const recorded = shifts(user).flatMap((s) =>
    s.entries.filter((e) => !s.result?.rejected.some((r) => r.id === e.id)),
  );
  const rows = orders(user);
  const synced = new Set(
    rows
      .filter((r) => r.number && recorded.some((e) => e.request === r.body.requestId))
      .map((r) => r.number),
  );
  const local = rows
    .filter((r) => r.ticket && !r.number && !r.failure && r.body.outletId === outlet && fresh(r.at))
    .map((r) => ({
      order: null,
      request: r.body.requestId,
      revision: 1,
      amount: r.body.expectedTotalMinor,
      method: r.body.payment!.method as Method,
      number: offlineNumber(r),
      location: r.destination,
    }));
  return [...local, ...snap.orders.map((o) => ({ ...o, request: null }))].filter(
    (b) =>
      !synced.has(b.number) &&
      b.amount > 0 &&
      snap.methods.includes(b.method) &&
      !recorded.some(
        (e) =>
          (e.order && e.order === b.order) ||
          (e.request && e.request === b.request) ||
          e.number === b.number,
      ),
  );
}
export function openShift(user: string, outlet: string, opening: string) {
  const snap = snapshot(user, outlet),
    opened = Date.now();
  if (!snap?.day || !fresh(snap.at) || snap.date !== dayAt(opened, snap.zone))
    throw Error('Sync today’s outlet and business day online first.');
  if (shifts(user).some((s) => s.outlet === outlet && !s.result))
    throw Error('Finish reconciliation for the previous shift first.');
  const start = snap.shift?.opening ?? minor(opening);
  const shift: Shift = {
    id: crypto.randomUUID(),
    outlet,
    opened,
    zone: snap.zone,
    date: snap.date,
    day: snap.day,
    shift: snap.shift?.id ?? null,
    opening: start,
    baseline: snap.shift?.baseline ?? start,
    entries: [],
  };
  store(user, shift);
  return shift;
}
export function totals(shift: Shift) {
  let cash = 0,
    pos = 0,
    transfer = 0,
    rejected = 0;
  for (const e of shift.entries) {
    if (shift.result?.rejected.some((x) => x.id === e.id)) rejected += e.amount;
    else if (e.method === 'cash_on_delivery') cash += e.amount;
    else if (e.method === 'manual_pos') pos += e.amount;
    else transfer += e.amount;
  }
  return {
    cash,
    pos,
    transfer,
    rejected,
    expected: shift.baseline + cash,
    variance: shift.counted == null ? null : shift.counted - shift.baseline - cash,
  };
}
// Stable across upload retries. Never treat a supplied bank reference as an internal ID.
function internalReference(id: string) {
  return 'HQR-OFFLINE-' + id.toUpperCase();
}
export function usesInternalReference(entry: Evidence) {
  return entry.reference === internalReference(entry.id);
}
export function recordPayment(user: string, id: string, bill: Bill, input: string) {
  const s = current(user, id),
    at = Date.now();
  if (s.closed || at < s.opened || dayAt(at, s.zone) !== s.date || s.entries.length >= 250)
    throw Error('Close and reconcile the shift before another collection.');
  const selected = candidates(user, s.outlet).find(
    (b) =>
      b.request === bill.request &&
      b.order === bill.order &&
      b.amount === bill.amount &&
      b.revision === bill.revision &&
      b.method === bill.method,
  );
  if (!selected) throw Error('Bill changed or already recorded. Review saved entries.');
  const cash = bill.method === 'cash_on_delivery';
  const entryId = crypto.randomUUID();
  const tendered = cash ? minor(input) : null,
    reference = cash ? null : input.trim().toUpperCase() || internalReference(entryId);
  if (cash && (tendered! < bill.amount || totals(s).expected + bill.amount > 2147483647))
    throw Error('Cash must cover the full balance within till limits.');
  if (
    !cash &&
    (!/^[A-Z0-9][A-Z0-9./_-]{3,79}$/.test(reference!) ||
      shifts(user).some((x) =>
        x.entries.some((e) => e.method === bill.method && e.reference === reference),
      ))
  )
    throw Error('Use a unique bank or POS reference of 4–80 characters.');
  const entry = { ...selected, id: entryId, at, tendered, reference };
  store(user, { ...s, entries: [...s.entries, entry] });
  return entry;
}
export function closeShift(user: string, id: string, count: string) {
  const s = current(user, id),
    closed = Date.now();
  if (s.closed || closed < s.opened || s.entries.some((e) => e.at > closed))
    throw Error('Check the clock or refresh this shift.');
  store(user, { ...s, closed, counted: minor(count) });
}
export function batch(s: Shift) {
  return {
    id: s.id,
    day: s.day,
    shift: s.shift,
    date: s.date,
    opened: s.opened,
    closed: s.closed,
    opening: s.opening,
    baseline: s.baseline,
    counted: s.counted,
    entries: s.entries.map(({ location: _location, number: _number, ...e }) => e),
  };
}
const uploads = new Map<string, Promise<void>>();
export function upload(user: string, s: Shift) {
  const key = user + '/' + s.id;
  const active = uploads.get(key);
  if (active) return active;
  const task = submitShift(user, s).finally(() => uploads.delete(key));
  uploads.set(key, task);
  return task;
}
async function submitShift(user: string, s: Shift) {
  if (!s.closed || s.result) return;
  const { result } = await api<{ result: Result | null }>(endpoint(s.outlet) + '/submit', {
    method: 'POST',
    body: JSON.stringify(batch(s)),
    signal: AbortSignal.timeout(20000),
  });
  const latest = shifts(user).find((r) => r.id === s.id);
  if (latest && !latest.result && (!latest.submitted || result))
    store(user, { ...latest, submitted: true, result: result ?? undefined });
}
export async function reconcile(user: string, id: string, form: FormData) {
  const s = current(user, id);
  if (!s.closed || form.get('checked') !== 'on')
    throw Error('Review the shift and confirm before posting.');
  const checks = s.entries
    .filter((e) => e.reference)
    .map((e) => {
      const reject = form.get('reject-' + e.id) === 'on';
      if (usesInternalReference(e) && !reject) {
        if (form.get('verified-' + e.id) !== 'on')
          throw Error('Verify each bank credit or approved terminal receipt, or reject the entry.');
        return { id: e.id, reference: e.reference, reject: null };
      }
      return {
        id: e.id,
        reference: reject
          ? null
          : String(form.get(e.id) ?? '')
              .trim()
              .toUpperCase(),
        reject: reject ? String(form.get('reason-' + e.id) ?? '').trim() : null,
      };
    });
  const reason = String(form.get('variance') ?? '').trim();
  if (totals(s).variance && reason.length < 5)
    throw Error('Explain the difference between counted and expected cash.');
  if (
    checks.some((c) =>
      c.reject !== null
        ? c.reject.length < 5
        : c.reference !== s.entries.find((e) => e.id === c.id)?.reference,
    )
  )
    throw Error('Match each credited reference or give a reason to leave it unpaid.');
  if (!s.submitted) await upload(user, s);
  const result = await api<Result>(endpoint(s.outlet) + '/reconcile', {
    method: 'POST',
    body: JSON.stringify({ id, checks, reason, checked: true }),
  });
  store(user, { ...s, submitted: true, result });
  return result;
}

export async function shiftSync(user: StaffIdentity) {
  for (const s of shifts(user.id)) {
    if (s.closed && !s.result && !s.submitted && directory(user).some((o) => o.id === s.outlet))
      await upload(user.id, s);
  }
}
