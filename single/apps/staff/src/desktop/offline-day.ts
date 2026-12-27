import { read } from '../lib/order-outbox.js';
import type { StaffIdentity } from '../lib/auth.js';
import type { Outlet } from '../features/assisted-orders/page.js';
import { offlineNumber } from './local-ticket.js';
import { dayAt, labels, totals, type Shift } from './offline-ledger.js';
import type { Report } from './summary-document.js';

const iso = (n: number) => new Date(n).toISOString();
export function offlineDay(
  user: StaffIdentity,
  o: Outlet,
  day: string,
  zone: string,
  history: Shift[],
): Report {
  const shifts = history.filter((s) => s.date === day && s.outlet === o.id);
  const records = shifts.flatMap((s) =>
    s.entries.map((e) => ({
      e,
      rejected: s.result?.rejected.some((r) => r.id === e.id),
      posted: s.result?.posted.find((r) => r.id === e.id),
    })),
  );
  const rows = read(user.id).filter(
    (r) => r.ticket && r.body.outletId === o.id && dayAt(r.at, zone) === day,
  );
  const lines = new Map<string, Report['items'][number]>();
  const sum = {
    orders: rows.length,
    cancelled: 0,
    sales: 0,
    vat: 0,
    service: 0,
    credits: 0,
    outstanding: 0,
    cash: 0,
    transfer: 0,
    terminal: 0,
    online: 0,
    room: 0,
    payout: 0,
    refunded: 0,
    net: 0,
  };
  const offline = { pending: 0, rejected: 0 };
  const bills = rows.map((r) => {
    const { lines: items, quote } = r.ticket!;
    for (const item of items) {
      const current = lines.get(item.name) ?? { name: item.name, amount: 0, qty: 0 };
      current.amount += item.quantity * item.unitPriceMinor;
      current.qty += item.quantity;
      lines.set(item.name, current);
    }
    const amount = Number(quote.total);
    sum.sales += amount;
    sum.vat += Number(quote.ofWhichVat);
    sum.service += Number(quote.serviceCharge);
    const record = records.find(
      ({ e }) => e.request === r.body.requestId || (!!r.number && e.number === r.number),
    );
    if (!record?.posted && (!record || record.rejected || record.e.reference))
      sum.outstanding += amount;
    return {
      number: r.number || offlineNumber(r),
      dailyNumber: r.dailyNumber ?? record?.posted?.dailyNumber,
      due: !record?.posted && (!record || record.rejected || record.e.reference) ? amount : 0,
      destination: 'Offline',
      method: record?.e.method ?? r.body.payment?.method,
      at: iso(r.at),
      amount,
      status: record?.posted
        ? 'Posted'
        : record?.rejected
          ? 'Rejected'
          : record?.e.reference
            ? 'Pending'
            : record
              ? 'Local cash'
              : r.failure
                ? 'Review'
                : 'No local payment',
    };
  });
  const receipts = records.map(({ e, rejected, posted }) => {
    if (rejected) offline.rejected += e.amount;
    else if (e.reference && !posted) offline.pending += e.amount;
    else {
      sum[
        e.method === 'manual_pos'
          ? 'terminal'
          : e.method === 'manual_transfer'
            ? 'transfer'
            : 'cash'
      ] += e.amount;
      sum.net += e.amount;
    }
    return {
      number: posted?.number || e.number,
      dailyNumber: posted?.dailyNumber,
      amount: e.amount,
      at: iso(e.at),
      method:
        labels[e.method] +
        (rejected ? ' rejected' : posted ? ' posted' : e.reference ? ' pending' : ' local'),
    };
  });
  const times = [
    ...rows.map((r) => r.at),
    ...shifts.flatMap((s) => [s.opened, s.closed ?? Date.now()]),
  ];
  const single = shifts.length === 1 ? shifts[0] : undefined;
  return {
    kind: 'X',
    scope:
      'Offline activity only · ' + day + (shifts.some((s) => !s.result) ? ' · Provisional' : ''),
    property: o.property,
    outlet: o.name,
    outletId: o.id,
    operator: user.name,
    zone,
    currency: 'NGN',
    paper: '58mm',
    from: iso(times.length ? Math.min(...times) : Date.now()),
    to: iso((times.length ? Math.max(...times) : Date.now()) + 1),
    issued: iso(Date.now()),
    reportDate: day,
    printShifts: shifts.map((shift) => ({
      from: iso(shift.opened),
      to: iso(shift.closed ?? Date.now()),
    })),
    totals: sum,
    offline,
    items: Array.from(lines.values()),
    bills,
    receipts,
    till: single
      ? {
          name: 'Offline',
          opening: single.opening,
          expected: totals(single).expected,
          counted: single.counted ?? null,
        }
      : undefined,
  };
}
