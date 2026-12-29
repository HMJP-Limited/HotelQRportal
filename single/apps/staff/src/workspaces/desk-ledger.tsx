import { DeskTable, Metrics } from './desk-table.js';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { billState } from '../desktop/summary-document.js';
import type { Data, Options } from '../features/oversight.js';
import { TaxPanel } from '../features/oversight-tax.js';
import '../features/oversight.css';

type Bill = Data['bills'][number];
export function paymentBand(b: Bill) {
  const state = billState(b);
  if (state === 'Paid' && b.status.toLowerCase() === 'placed') return 'Paid · placed';
  if (state === 'Pending' || state === 'Partial') return 'Balance due';
  return state || b.status;
}
export function DeskLedger({
  p,
  user,
  outlet,
  day,
  tax,
  initial,
}: {
  p: string;
  user: string;
  outlet: string;
  day: string;
  tax: boolean;
  initial: string;
}) {
  const area = tax ? 'tax' : 'transactions',
    base = '/api/v1/staff/oversight/' + p;
  const options = useQuery({
    queryKey: [base, user, area],
    queryFn: () => api<Options>(base + '/options/' + area),
    retry: false,
    gcTime: 0,
  });
  const [from, start] = useState(day),
    [through, end] = useState(day),
    [band, select] = useState(''),
    [text, find] = useState(initial);
  const valid = !!from && !!through && through >= from;
  const to = valid
    ? new Date(Date.parse(through + 'T00:00Z') + 86400000).toISOString().slice(0, 16)
    : '';
  const path =
    base +
    '/report?' +
    new URLSearchParams({ area, from: from + 'T00:00', to, ...(outlet ? { outlet } : {}) });
  const o = options.data;
  const result = useQuery({
    queryKey: [user, path],
    queryFn: () => api<Data>(path),
    enabled: !!o && valid,
    retry: false,
    gcTime: 0,
  });
  const r = result.data;
  const currency = (value: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: r?.currency || 'NGN' }).format(
      value / 100,
    );
  const rows =
    r?.bills.filter(
      (b) =>
        (!band || paymentBand(b) === band) &&
        [
          b.number,
          b.dailyNumber,
          b.outlet,
          b.destination,
          b.staff,
          b.status,
          b.method,
          paymentBand(b),
        ]
          .join(' ')
          .toLowerCase()
          .includes(text.trim().toLowerCase()),
    ) ?? [];
  return (
    <>
      <div className="rk-tools">
        <label>
          From
          <input type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" value={through} onChange={(e) => end(e.target.value)} />
        </label>
        <small>{o?.zone}</small>
        {!tax && (
          <>
            <label>
              Order or staff
              <input type="search" value={text} onChange={(e) => find(e.target.value)} />
            </label>
            <label>
              Collection state
              <select value={band} onChange={(e) => select(e.target.value)}>
                <option value="">All states</option>
                {[
                  ...new Set([
                    ...(r?.bills.map(paymentBand) ?? []),
                    'Paid · placed',
                    'Balance due',
                    band,
                  ]),
                ]
                  .filter(Boolean)
                  .map((k) => (
                    <option key={k}>{k}</option>
                  ))}
              </select>
            </label>
          </>
        )}
      </div>
      {!valid ? (
        <p>Select a valid date range.</p>
      ) : options.isError || result.isError ? (
        <p role="alert">{options.error?.message || result.error?.message}</p>
      ) : !r || !o ? (
        <p>Checking ledger…</p>
      ) : tax ? (
        <div className="ov">
          <TaxPanel key={path} r={r} o={o} base={base} cash={currency} />
        </div>
      ) : (
        <>
          <Metrics
            items={[
              ['Matching orders', rows.length],
              [
                'Balance due',
                currency(
                  rows.reduce(
                    (sum, b) => sum + (paymentBand(b) === 'Balance due' ? (b.due ?? 0) : 0),
                    0,
                  ),
                ),
              ],
              ['Paid · placed', rows.filter((b) => paymentBand(b) === 'Paid · placed').length],
            ]}
          />
          <p>Open an order to check service details. Payment alone does not confirm delivery.</p>
          <DeskTable
            label="Order reconciliation"
            headers={['Order', 'Outlet', 'Destination', 'Payment', 'Service', 'Amount']}
            numeric={[5]}
            rows={rows.map((b) => ({
              key: b.ref || b.number,
              cells: [
                b.number,
                b.outlet,
                b.destination,
                <span className={'ws-tag ' + (paymentBand(b) === 'Balance due' ? 'watch' : '')}>
                  {paymentBand(b)}
                </span>,
                b.status,
                currency(b.amount),
              ],
              detail: (
                <>
                  <p>
                    {b.status} · {b.method} · {b.staff} ·{' '}
                    {new Date(b.at).toLocaleString('en-GB', { timeZone: o.zone })}
                  </p>
                  {b.lines?.map((line, i) => (
                    <p key={i}>
                      {line.qty} × {line.product} · {currency(line.amount)} · {line.status}
                    </p>
                  ))}
                  {b.parts?.map((line, i) => (
                    <p key={i}>
                      Split · {line.outlet} · {line.staff} · {currency(line.net)} ·{' '}
                      {currency(line.due)} due
                    </p>
                  ))}
                </>
              ),
            }))}
          />
        </>
      )}
    </>
  );
}
