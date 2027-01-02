import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import type { Ticket } from './preparation.js';
import { Labels, labelMatch } from './kitchen/labels.js';
import './split-history.css';

type History = {
  tickets: Ticket[];
  report: { zone: string; range: null | { kind: string; start: string; end: string } };
};
type Site = { id: string; name: string };

function totals(rows: Ticket[]) {
  const orders = new Set<string>();
  let units = 0,
    total = 0,
    due = 0,
    service = 0,
    vat = 0;
  for (const row of rows) {
    const a = row.transaction;
    if (!a) continue;
    orders.add(row.order_id);
    units += row.lines.reduce((n, l) => n + l.qty, 0);
    total += a.total;
    due += a.due;
    service += a.service;
    vat += a.vat;
  }
  return { orders: orders.size, units, total, due, service, vat };
}

export function SplitHistory({
  path,
  user,
  sites,
  bound,
  preferred,
  error,
  loading,
  queue,
}: {
  path: string;
  user: string;
  sites: Site[];
  bound?: string;
  preferred: string;
  error: Error | null;
  loading: boolean;
  queue: () => void;
}) {
  const [site, setSite] = useState(''),
    [period, setPeriod] = useState('shift'),
    [day, setDay] = useState(''),
    [search, find] = useState(''),
    [page, setPage] = useState(0),
    [bySource, group] = useState(true);
  const receiver =
    bound || [site, preferred].find((id) => sites.some((s) => s.id === id)) || sites[0]?.id || '';
  const params = new URLSearchParams({ receiver, period });
  if (period === 'day' && day) params.set('day', day);
  const q = useQuery({
    queryKey: ['split-history', path, user, params.toString()],
    queryFn: ({ signal }) => api<History>(path + '?' + params, { signal }),
    enabled: !!receiver,
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const range = q.data?.report?.range;
  const date = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', {
      timeZone: q.data?.report?.zone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const term = search.trim().toLowerCase();
  const rows = (q.data?.tickets ?? [])
    .filter(
      (t) =>
        !term ||
        labelMatch(term, { ...t, split: true, status: t.orderStatus }) ||
        [
          t.origin,
          t.receiving,
          t.location,
          t.dailyNumber,
          t.number,
          t.stage,
          t.orderStatus,
          ...t.lines.map((l) => l.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term),
    )
    .sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt) || a.id.localeCompare(b.id));
  const groups = new Map<string, Ticket[]>();
  for (const t of rows) {
    const key = bySource ? t.source : t.destination;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const currencies = new Set(rows.flatMap((t) => (t.transaction ? [t.transaction.currency] : [])));
  const money = (v: number, currency: string = [...currencies][0] ?? 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(v / 100);
  const all = totals(rows);
  const last = Math.max(0, Math.ceil(rows.length / 12) - 1),
    at = Math.min(last, page);
  const issue = error || q.error;
  return (
    <main className="split-history">
      <header>
        <ArrowRightLeft />
        <h2>Split orders</h2>
        <button onClick={queue}>Ticket actions</button>
        <button
          disabled={!receiver || q.isFetching}
          onClick={() => void q.refetch()}
          aria-label="Refresh report"
        >
          <RefreshCw size={16} />
        </button>
      </header>
      <div className="sh-controls" onChange={() => setPage(0)}>
        <label>
          Outlet
          <select value={receiver} disabled={!!bound} onChange={(e) => setSite(e.target.value)}>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Period
          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setDay('');
            }}
          >
            <option value="shift">My shift</option>
            <option value="last_shift">Last shift</option>
            <option value="day">Today / date</option>
          </select>
        </label>
        {period === 'day' && (
          <label>
            History date
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
        )}
        <label>
          Search transactions
          <input
            type="search"
            value={search}
            placeholder="Order, record, outlet, item or label"
            onChange={(e) => find(e.target.value)}
          />
        </label>
      </div>
      {issue ? (
        <p role="alert">{issue.message}</p>
      ) : loading ? (
        <p>Loading outlets…</p>
      ) : !receiver ? (
        <p>No accessible outlets.</p>
      ) : q.isLoading ? (
        <p>Loading transactions…</p>
      ) : !range ? (
        <p>No shift found. Select Today / date to view history.</p>
      ) : (
        <>
          <p>
            {
              (
                {
                  today: 'Today · No recorded shift',
                  previous: 'Previous shift',
                  current: 'Current shift',
                  day: 'Day',
                } as Record<string, string>
              )[range.kind]
            }{' '}
            · {date(range.start)} – {date(range.end)} · {q.data?.report.zone}
          </p>
          {currencies.size > 1 ? (
            <p>Multiple currencies. Filter to one currency to view totals.</p>
          ) : (
            <>
              <div className="sh-stats">
                {Object.entries({
                  Orders: all.orders,
                  Units: all.units,
                  'Split value': money(all.total),
                  Outstanding: money(all.due),
                }).map(([k, v]) => (
                  <div key={k}>
                    {k}
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <header>
                <h3>Outlet breakdown</h3>
                <select
                  aria-label="Group outlets"
                  value={bySource ? 'source' : 'destination'}
                  onChange={(e) => group(e.target.value === 'source')}
                >
                  <option value="source">Ordering outlet</option>
                  <option value="destination">Fulfilling outlet</option>
                </select>
              </header>
              <table>
                <thead>
                  <tr>
                    <th>Outlet</th>
                    <th>Orders</th>
                    <th>Units</th>
                    <th className="sh-extra">Service</th>
                    <th className="sh-extra">VAT</th>
                    <th>Due</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[...groups].map(([id, list]) => {
                    const a = totals(list);
                    return (
                      <tr key={id}>
                        <th>{bySource ? list[0]!.origin : list[0]!.receiving}</th>
                        <td>{a.orders}</td>
                        <td>{a.units}</td>
                        <td className="sh-extra">{money(a.service)}</td>
                        <td className="sh-extra">{money(a.vat)}</td>
                        <td>{money(a.due)}</td>
                        <td>
                          <b>{money(a.total)}</b>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
          <p>
            Totals cover matching outlet portions only. Each bill counts once overall. Rows without
            a value are excluded.
          </p>
          <h3>Transaction history · {rows.length} portions</h3>
          {!rows.length ? (
            <p>No matching split orders.</p>
          ) : (
            <table className="sh-history">
              <thead>
                <tr>
                  <th>Order / time</th>
                  <th>Route</th>
                  <th>Items / details</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(at * 12, at * 12 + 12).map((t) => {
                  const a = t.transaction;
                  return (
                    <tr key={t.id}>
                      <td>
                        <b>{t.number}</b>
                        <small>
                          {date(t.placedAt)} · {t.dailyNumber}
                        </small>
                        <Labels row={{ ...t, split: true, status: t.orderStatus }} />
                      </td>
                      <td>
                        {t.origin} → {t.receiving}
                        <small>
                          {t.location} · {t.stage}
                        </small>
                      </td>
                      <td>
                        <details>
                          <summary>{t.lines.map((l) => l.qty + ' × ' + l.name).join(', ')}</summary>
                          {t.lines.map((l, i) => (
                            <div key={i}>
                              {l.qty} × {l.name} {l.options?.join(', ')}{' '}
                              {l.amount != null && a && money(l.amount, a.currency)}
                            </div>
                          ))}
                          {a &&
                            Object.entries({
                              Items: a.items,
                              Service: a.service,
                              VAT: a.vat,
                              Tip: a.tip,
                              Credit: a.credit,
                              Due: a.due,
                            }).map(([key, v]) => (
                              <div key={key}>
                                {key} · {money(v, a.currency)}
                              </div>
                            ))}
                          <div>
                            {t.orderStatus}
                            {t.paidAt && ' · Paid ' + date(t.paidAt)}
                          </div>
                        </details>
                      </td>
                      <td>
                        <b>{a ? money(a.total, a.currency) : '—'}</b>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {last > 0 && (
            <footer>
              <button disabled={!at} onClick={() => setPage(at - 1)}>
                Previous
              </button>{' '}
              {at + 1} / {last + 1}{' '}
              <button disabled={at === last} onClick={() => setPage(at + 1)}>
                Next
              </button>
            </footer>
          )}
        </>
      )}
    </main>
  );
}
