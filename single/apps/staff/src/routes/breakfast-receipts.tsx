import { createFileRoute, redirect, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ReceiptText, Printer } from 'lucide-react';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import type { Board } from '../desktop/breakfast.js';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import {
  printPosOrder,
  orderDocument,
  browserDocument,
} from '../features/assisted-orders/order-document.js';
import '../desktop/breakfast.css';

export const Route = createFileRoute('/breakfast-receipts')({
  validateSearch: (s: Record<string, unknown>): { propertyId: string; day?: string } => ({
    propertyId: String(s.propertyId ?? ''),
    day: typeof s.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : undefined,
  }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (!user) throw redirect({ to: '/login' });
    if (!user.roles.some((r) => r.propertyId === search.propertyId)) throw redirect({ to: '/' });
  },
  component: BreakfastReceipts,
});
function BreakfastReceipts() {
  const { propertyId, day } = Route.useSearch();
  const user = currentUser()!;
  const [date, select] = useState(day ?? ''),
    [term, search] = useState(''),
    [notice, say] = useState(''),
    [busy, lock] = useState(false);
  const q = useQuery({
    queryKey: ['breakfast-documents', propertyId, user.id, date],
    queryFn: ({ signal }) =>
      api<Board>(
        '/api/v1/staff/breakfast/' +
          propertyId +
          '?propertyId=' +
          propertyId +
          (date ? '&day=' + date : ''),
        { signal },
      ),
    retry: false,
    gcTime: 0,
    refetchInterval: busy ? false : 15000,
  });
  const data = q.data;
  if (q.error || (!q.isPending && !data?.rights.financial && !data?.rights.payment))
    return (
      <p role="alert">
        Breakfast receipts unavailable. Check your connection and breakfast finance access.
      </p>
    );
  if (!data) return <p>Loading breakfast receipts…</p>;
  const canPrint = (outlet: string | null | undefined) =>
    !!outlet &&
    user.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === outlet) &&
        (ASSISTED_ORDER_ROLES.some((a) => a === r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    );
  const bills = data.bills
    .map((b) => ({
      ...b,
      outlet: b.outletId ?? data.reportOutlet ?? data.outlet,
      room: data.rooms.find((r) => r.people?.some((g) => g.orderId === b.id))?.number ?? '—',
    }))
    .filter((b) =>
      ['Room ' + b.room, b.number, 'Record ID ' + (b.dailyNumber ?? '')].some((value) =>
        value.toLowerCase().includes(term.trim().toLowerCase()),
      ),
    );
  const cancelled = (b: Board['bills'][number]) =>
    ['cancelled', 'expired', 'voided'].includes(b.status);
  const paid = bills.filter((b) => !b.due && !cancelled(b) && canPrint(b.outlet));
  async function print(rows: typeof bills) {
    if (busy || !rows.length || rows.some((row) => !canPrint(row.outlet))) return;
    lock(true);
    say('');
    let submitted = 0;
    try {
      if (!pos && rows.length > 1) {
        const { PDFDocument } = await import('pdf-lib');
        const batch = await PDFDocument.create();
        for (const b of rows) {
          if (currentUser()?.id !== user.id) throw Error();
          const { blob } = await orderDocument(b.outlet!, b.id, 'document=sales&print=1');
          const doc = await PDFDocument.load(await blob.arrayBuffer());
          for (const page of await batch.copyPages(doc, doc.getPageIndices())) batch.addPage(page);
        }
        if (currentUser()?.id !== user.id) throw Error();
        browserDocument(
          new Blob([new Uint8Array(await batch.save())], { type: 'application/pdf' }),
          'breakfast-' + data?.day + '.pdf',
          true,
        );
        say('Opened ' + rows.length + ' receipts. Check print preview.');
      } else {
        for (const b of rows) {
          if (currentUser()?.id !== user.id) throw Error();
          const result = await printPosOrder(
            b.outlet!,
            b.id,
            'document=' + (b.due ? 'check' : 'sales'),
          );
          if (pos && !result?.startsWith('Submitted')) throw Error();
          submitted++;
          say(
            pos
              ? submitted + ' of ' + rows.length + ' submitted to Windows. Check print output.'
              : 'Check the print preview.',
          );
        }
      }
    } catch {
      say(
        'Printing stopped. ' + submitted + ' jobs submitted. Check print history before retrying.',
      );
    } finally {
      lock(false);
    }
  }
  return (
    <section className="bf-receipts">
      <header className="bf-heading">
        <div className="bf-title">
          <span className="bf-mark">
            <ReceiptText size={23} aria-hidden />
          </span>
          <div>
            <h1>Breakfast receipts</h1>
            <p>Review and print room delivery bills and receipts.</p>
          </div>
        </div>
        <Link className="ops-button" to="/breakfast" search={{ propertyId, day: date || data.day }}>
          <ArrowLeft size={16} aria-hidden /> Breakfast register
        </Link>
      </header>
      <fieldset disabled={busy}>
        <label>
          Service date
          <input
            type="date"
            value={date || data.day}
            max={data.today}
            onChange={(e) => {
              select(e.target.value);
              say('');
            }}
          />
        </label>
        <label>
          Find a receipt
          <input
            type="search"
            placeholder="Room, order number or Record ID"
            value={term}
            onChange={(e) => {
              search(e.target.value);
              say('');
            }}
          />
        </label>
        <button
          className="ops-button is-primary"
          disabled={!paid.length || q.isFetching}
          onClick={() => void print(paid)}
        >
          <Printer size={16} /> Print all paid ({paid.length})
        </button>
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      <section className="bf-receipt-list" aria-label="Breakfast delivery receipts">
        {!bills.length && <p>No matching breakfast charges for this day.</p>}
        {bills.map((b) => (
          <article key={b.id}>
            <b>Room {b.room}</b>
            <div>
              <strong>{b.number}</strong>
              {b.dailyNumber && <small>Record ID {b.dailyNumber}</small>}
            </div>
            <span>
              {b.quantity} × delivery · ₦{(b.total / 100).toLocaleString('en-NG')}
            </span>
            <span
              className="bf-chip"
              data-tone={cancelled(b) ? 'neutral' : b.due ? 'warning' : 'good'}
            >
              {cancelled(b)
                ? b.status
                : b.due
                  ? '₦' + (b.due / 100).toLocaleString('en-NG') + ' due'
                  : 'Paid'}
            </span>
            <button
              className="ops-button"
              disabled={busy || !canPrint(b.outlet) || cancelled(b)}
              title={canPrint(b.outlet) ? undefined : 'Order access at this outlet is required'}
              onClick={() => void print([b])}
            >
              {b.due ? 'Print guest check' : 'Print receipt'}
            </button>
          </article>
        ))}
      </section>
    </section>
  );
}
