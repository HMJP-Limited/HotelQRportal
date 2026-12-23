import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import type { Results } from '../../desktop/my-orders.js';
import { pos } from '../../desktop/bridge.js';
import { currentUser } from '../../lib/auth.js';
import {
  browserDocument,
  orderDocument,
  printPosOrder,
} from '../assisted-orders/order-document.js';
import { BulkPayments } from './bulk-payments.js';

type Order = Results['orders'][number];
export function OrderBatch({
  propertyId,
  data,
  disabled,
}: {
  propertyId: string;
  data: Results;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot, set] = useState<Order[]>([]),
    [outletId, pick] = useState(''),
    [selected, select] = useState<string[]>([]);
  const [printing, busy] = useState(false),
    [message, say] = useState('');
  const user = currentUser();
  const names = new Map(data.outlets.map((o) => [o.id, o.name]));
  const rows = data.orders.filter(
    (o) =>
      !['cart_pending', 'cancelled', 'refunded', 'expired', 'voided'].includes(o.status) &&
      o.paymentMethod !== 'owner_internal',
  );
  const outlets = [...new Set(snapshot.map((o) => o.outletId))];
  const visible = snapshot.filter((o) => o.outletId === outletId);
  const roles =
    user?.roles.filter(
      (r) => r.propertyId === propertyId && (!r.outletId || r.outletId === outletId),
    ) ?? [];
  const cashier = roles.some((r) => r.role === 'cashier');
  const canPrint = roles.some(
    (r) =>
      ASSISTED_ORDER_ROLES.some((v) => v === r.role) || (r.role === 'group_admin' && !r.outletId),
  );
  const bills = visible
    .filter(
      (o) =>
        !o.diningCheckId &&
        o.dueMinor > 0 &&
        ['manual_transfer', 'manual_pos'].includes(o.paymentMethod),
    )
    .map((o) => ({
      ...o,
      method: o.paymentMethod,
      revision: o.financialRevision,
      destination: o.room ? 'Room ' + o.room : o.table ? 'Table ' + o.table : 'Pickup',
    }));
  const jobs = visible.filter((o) => selected.includes(o.id));
  async function print() {
    if (!canPrint || printing || !jobs.length) return;
    busy(true);
    say('');
    let sent = 0;
    try {
      const pdf = pos ? null : await (await import('pdf-lib')).PDFDocument.create();
      for (const o of jobs) {
        if (currentUser()?.id !== user?.id) throw Error();
        if (pdf) {
          const { blob } = await orderDocument(outletId, o.id, 'print=1');
          const doc = await (await import('pdf-lib')).PDFDocument.load(await blob.arrayBuffer());
          for (const page of await pdf.copyPages(doc, doc.getPageIndices())) pdf.addPage(page);
        } else {
          const result = await printPosOrder(outletId, o.id);
          if (!result?.startsWith('Submitted')) throw Error();
          sent++;
        }
      }
      if (pdf && currentUser()?.id === user?.id)
        browserDocument(
          new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' }),
          'order-documents.pdf',
          true,
        );
      say(pdf ? 'Documents opened in print preview.' : sent + ' orders submitted to Windows.');
      select([]);
    } catch {
      say(
        pos
          ? 'Stopped after ' + sent + ' submissions. Check print history before retrying.'
          : 'Could not create the print preview. Check your order access.',
      );
    } finally {
      busy(false);
    }
  }
  if (!rows.length && !snapshot.length) return null;
  return (
    <>
      <button
        type="button"
        className="ops-button"
        disabled={disabled || !rows.length}
        onClick={() => {
          set(rows);
          pick(rows[0]!.outletId);
          select([]);
          say('');
          dialog.current?.showModal();
        }}
      >
        Bulk actions
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className="payment-batch"
          aria-label="Bulk actions"
          onCancel={(e) => {
            if (printing) e.preventDefault();
          }}
          onClose={() => set([])}
        >
          <form onSubmit={(e) => e.preventDefault()}>
            <header>
              <h2>Bulk actions</h2>
              <button
                className="ops-button"
                type="button"
                disabled={printing}
                onClick={() => dialog.current?.close()}
              >
                Close
              </button>
            </header>
            <div className="batch-lines">
              <label>
                Service outlet{' '}
                <select
                  value={outletId}
                  disabled={printing}
                  onChange={(e) => {
                    pick(e.target.value);
                    select([]);
                    say('');
                  }}
                >
                  {outlets.map((o) => (
                    <option key={o} value={o}>
                      {names.get(o) ?? 'Outlet'}
                    </option>
                  ))}
                </select>
              </label>
              {cashier && (
                <section>
                  <h3>Mark paid · {bills.length} eligible</h3>
                  <p>
                    Verify full POS and transfer balances together. For cash, use the open Till.
                  </p>
                  <BulkPayments
                    key={outletId}
                    outletId={outletId}
                    bills={bills}
                    disabled={printing || disabled}
                    complete={() => {
                      dialog.current?.close();
                    }}
                  />
                </section>
              )}
              {canPrint ? (
                <>
                  <h3>Print checks and receipts</h3>
                  <p>
                    Choose up to 25 orders from this page. The current balance determines which
                    document prints.
                  </p>
                  <button
                    className="ops-button"
                    type="button"
                    disabled={printing}
                    onClick={() =>
                      select(selected.length ? [] : visible.slice(0, 25).map((o) => o.id))
                    }
                  >
                    {selected.length
                      ? 'Clear selection'
                      : visible.length > 25
                        ? 'Select first 25'
                        : 'Select all'}
                  </button>
                  {visible.map((o) => (
                    <div className="batch-line" key={o.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.includes(o.id)}
                          disabled={printing || (!selected.includes(o.id) && selected.length >= 25)}
                          onChange={(e) =>
                            select(
                              e.target.checked
                                ? [...selected, o.id]
                                : selected.filter((id) => id !== o.id),
                            )
                          }
                        />
                        <span>
                          #{o.number}
                          <small>
                            {o.room ? 'Room ' + o.room : o.table ? 'Table ' + o.table : 'Pickup'} ·{' '}
                            {o.dueMinor ? 'Guest check' : 'Sales receipt'}
                          </small>
                        </span>
                      </label>
                    </div>
                  ))}
                </>
              ) : (
                !cashier && <p>Order printing and payments require outlet access.</p>
              )}
            </div>
            <footer>
              <span role="status">{message}</span>
              {canPrint && (
                <button
                  className="ops-button is-primary"
                  type="button"
                  disabled={printing || !jobs.length || disabled}
                  onClick={() => void print()}
                >
                  {printing ? 'Printing…' : 'Print selected (' + jobs.length + ')'}
                </button>
              )}
            </footer>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
