import { SplitLabel } from './split-label.js';
import { PaymentFilter } from '../payment-filter.js';
import { useQueries } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { checkoutLabels } from '@hotelqr/contracts';
import { api } from '../../lib/api.js';
import { loadManualBills } from './manual-payments.js';
import type { Till } from './panel.js';
import './outlet-balances.css';

type Site = { id: string; name: string };
async function cashBalances(base: string, signal: AbortSignal) {
  const seen = new Set<string>();
  const orders = new Map<string, Till['orders'][number]>();
  let cursor = '',
    page: Till;
  do {
    if (seen.has(cursor)) throw new Error('Repeated cash page');
    seen.add(cursor);
    page = await api<Till>(
      base + '/till?' + new URLSearchParams({ number: '', ...(cursor ? { cursor } : {}) }),
      { signal },
    );
    for (const o of page.orders) if (o.dueMinor > 0) orders.set(o.id, o);
    cursor = page.nextCursor ?? '';
  } while (cursor);
  return {
    shift: page.shift,
    rows: Array.from(orders.values(), (o) => ({
      ...o,
      method: 'cash_on_delivery' as const,
      currency: page.currency,
    })),
  };
}

export function OutletBalances({
  outlets,
  actor,
  handover,
  back,
}: {
  outlets: Site[];
  actor: string;
  handover?: boolean;
  back?: () => void;
}) {
  const [method, setMethod] = useState('');
  const [term, setTerm] = useState('');
  const navigate = useNavigate();
  const path = (o: Site) => '/api/v1/staff/outlets/' + o.id;
  const cash = useQueries({
    queries: outlets.map((o) => ({
      queryKey: ['balance-cash', actor, o.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => cashBalances(path(o), signal),
      refetchInterval: 30000,
    })),
  });
  const manual = useQueries({
    queries: outlets.map((o) => ({
      queryKey: ['balance-manual', actor, o.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        loadManualBills(path(o) + '/manual-payments', '', signal),
      refetchInterval: 30000,
    })),
  });
  const rows = outlets
    .flatMap((site, i) => {
      const m = manual[i]!,
        c = cash[i]!;
      // A disabled cash method also surfaces its unpaid bills for correction.
      const manualRows = m.isError ? [] : (m.data ?? []);
      const listed = new Set(manualRows.map((row) => row.id));
      const cashOnly = c.isError ? [] : (c.data?.rows ?? []).filter((row) => !listed.has(row.id));
      return [...manualRows, ...cashOnly].map((o) => ({ ...o, site }));
    })
    .filter((o) => !method || o.method === method)
    .filter((o) =>
      [o.site.name, o.number, o.dailyNumber, o.destination, checkoutLabels[o.method]]
        .join(' ')
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    );
  const loading = [...cash, ...manual].some((q) => q.isPending);
  const failed = [...cash, ...manual].some((q) => q.isError);
  return (
    <div className="outlet-balances">
      <section className="assisted-panel">
        <h2>
          {handover ? 'Pending payments · All dates' : 'Outstanding payments'} · {rows.length}
        </h2>
        {handover && (
          <p>
            Open a bill to see the items and who took the order. Check for payments waiting to sync
            before collecting.
          </p>
        )}
        <PaymentFilter
          outstanding
          label="Outstanding payment method"
          value={method}
          change={setMethod}
        />
        <input
          type="search"
          aria-label="Search all outlets"
          placeholder="Order, room, table, outlet or method"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {failed && (
          <p role="alert">Some records are unavailable. Check the outlets marked Retry.</p>
        )}
        {loading && <p>Checking outlets…</p>}
        {!loading && !failed && !rows.length && <p>No matching outstanding payments.</p>}
        {rows.map((o) => (
          <div key={o.id}>
            <span>
              <strong>
                {o.destination || 'Pickup'} · {o.site.name} <SplitLabel bill={o} />
              </strong>
              <small>
                {o.number} · {checkoutLabels[o.method]}
                {o.dailyNumber && (
                  <>
                    <br />
                    <span className="record-label">Record ID:</span> {o.dailyNumber}
                  </>
                )}
              </small>
            </span>
            <b>
              {new Intl.NumberFormat('en-NG', { style: 'currency', currency: o.currency }).format(
                o.dueMinor / 100,
              )}
            </b>
            <button
              className="ops-button"
              onClick={() =>
                void navigate({
                  to: '/assisted-orders/cashier',
                  search: {
                    outletId: o.site.id,
                    bill: o.number,
                    collection: o.method === 'cash_on_delivery' ? 'cash' : 'manual',
                  },
                })
              }
            >
              {handover ? 'Details & payment' : 'Review payment'}
            </button>
          </div>
        ))}
      </section>
      <section className="assisted-panel">
        {handover && (
          <>
            <h2>Shift handover</h2>
            <p>
              Outgoing cashier · Sync local transactions, print your shift summary and pending
              payments, count and close your till, then sign out.
            </p>
            <p>
              Incoming cashier · Sign in with your own profile. Open your till for cash. Review the
              outstanding bills here and record each verified payment once.
            </p>
            <p>
              Sales stay with the original staff member. Collections appear against the cashier who
              records them.
            </p>
          </>
        )}
        <h2>Outlet tills</h2>
        {outlets.map((o, i) => {
          const m = manual[i]!,
            c = cash[i]!;
          return (
            <div key={o.id}>
              <span>
                <strong>{o.name}</strong>
                <small>
                  {c.isError
                    ? 'Till unavailable'
                    : c.isPending
                      ? 'Checking…'
                      : c.data?.shift?.registerName || 'No open shift'}
                </small>
              </span>
              {(m.isError || c.isError) && (
                <button
                  className="ops-button"
                  onClick={() => {
                    void m.refetch();
                    void c.refetch();
                  }}
                >
                  Retry
                </button>
              )}
              <button
                className="ops-button"
                onClick={() => {
                  back?.();
                  void navigate({ to: '/assisted-orders/cashier', search: { outletId: o.id } });
                }}
              >
                View till
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}
