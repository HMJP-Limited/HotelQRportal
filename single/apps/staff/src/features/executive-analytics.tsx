import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ChartPie } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { interval, choices, Table, type Options } from './oversight.js';
import './executive-analytics.css';

type RequestRow = {
  number: string;
  at: string;
  state: string;
  amount: number;
  beneficiary: string;
  creator: string;
  purpose: string;
  outlet: string;
};
type Line = { name: string; qty: number; value: number; cost: number | null };
type Order = RequestRow & {
  record: string | null;
  active: boolean;
  urgent: boolean;
  lines: Line[];
};
type Data = {
  currency: string;
  zone: string;
  issued: string;
  finance: boolean;
  rows: Order[];
  requests: RequestRow[];
};
const sum = <T,>(items: T[], get: (v: T) => number) => items.reduce((n, item) => n + get(item), 0);
const tabs = [
  'Beneficiary',
  'Outlet',
  'Items',
  'Purpose',
  'Status',
  'Requested by',
  'Daily trend',
  'Orders',
  'Unplaced requests',
] as const;
type View = (typeof tabs)[number];

export function ExecutiveAnalytics({ property }: { property: string }) {
  const user = currentUser()!.id;
  const base = '/api/v1/staff/oversight/' + property;
  const opts = useQuery({
    queryKey: [base, user, 'god'],
    queryFn: () => api<Options>(base + '/options/god'),
    retry: false,
    gcTime: 0,
  });
  return (
    <main className="ov exec-dashboard">
      <h1>
        <ChartPie size={24} /> Executive analytics
      </h1>
      {opts.isError ? (
        <p role="alert">Unable to verify your reporting access.</p>
      ) : opts.data ? (
        <Period base={base} user={user} o={opts.data} />
      ) : (
        <p>Checking access…</p>
      )}
    </main>
  );
}

function Period({ base, user, o }: { base: string; user: string; o: Options }) {
  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: o.zone }).format(now);
  const currentMonth = now.toLocaleDateString('en-GB', {
    timeZone: o.zone,
    month: 'long',
    year: 'numeric',
  });
  const [period, choose] = useState('This month'),
    [custom, range] = useState(() => interval(today, 'This month')),
    [fiscal, month] = useState(1),
    [outlet, site] = useState('');
  const dates = period === 'Custom' ? custom : interval(today, period, fiscal);
  const path =
    base +
    '/director/executive?' +
    new URLSearchParams({ ...dates, ...(outlet ? { outlet } : {}) });
  const query = useQuery({
    queryKey: [user, path],
    queryFn: ({ signal }) => api<Data>(path, { signal }),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  return (
    <>
      <div className="ov-row ov-controls">
        <label>
          Period
          <select
            value={period}
            onChange={(e) => {
              choose(e.target.value);
              range(dates);
            }}
          >
            {choices.map((c) => (
              <option key={c} value={c}>
                {c === 'This month' ? `Monthly · ${currentMonth}` : c}
              </option>
            ))}
          </select>
        </label>
        {period === 'Financial year' && (
          <label>
            Start month
            <select value={fiscal} onChange={(e) => month(+e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
        {period === 'Custom' &&
          (['from', 'to'] as const).map((k) => (
            <label key={k}>
              {k === 'from' ? 'From' : 'Until (exclusive)'}
              <input
                type="datetime-local"
                value={custom[k]}
                onChange={(e) => range({ ...custom, [k]: e.target.value })}
              />
            </label>
          ))}
        <label>
          Outlet
          <select value={outlet} onChange={(e) => site(e.target.value)}>
            <option value="">All authorised outlets</option>
            {o.outlets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw /> Refresh
        </button>
      </div>
      {query.isError ? (
        <p role="alert">{query.error.message}</p>
      ) : query.data ? (
        <Results key={path} data={query.data} />
      ) : (
        <p>Loading executive orders…</p>
      )}
    </>
  );
}

function Results({ data: d }: { data: Data }) {
  const [view, select] = useState<View>('Beneficiary'),
    [find, search] = useState('');
  const stamp = (at: string) =>
    new Date(at).toLocaleString('en-GB', {
      timeZone: d.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: d.zone });
  const fmt = new Intl.NumberFormat('en-NG', { currency: d.currency, style: 'currency' });
  const cash = (n: number) => fmt.format(n / 100);
  const active = d.rows.filter((b) => b.active);
  const lines = active.flatMap((b) => b.lines);
  const units = sum(lines, (l) => l.qty),
    total = sum(active, (b) => b.amount);
  const distinct = new Set(lines.map((l) => l.name)).size;
  const denominator = view === 'Items' ? sum(lines, (l) => l.value) : total;
  const missing = sum(lines, (l) => (l.cost === null ? l.qty : 0));
  const pending = active.filter((b) =>
    ['review', 'correction', 'requested', 'released', 'disputed'].includes(b.state),
  );
  const waiting = d.requests.filter((b) => ['requested', 'correction'].includes(b.state));
  const cards = [
    [
      'Executive orders',
      active.length,
      d.rows.length - active.length + ' cancelled, void or expired',
    ],
    ['Units', units, distinct + (distinct === 1 ? ' distinct item' : ' distinct items')],
    ['Executive value', cash(total), 'Excluded from sales'],
    ['Average order', active.length ? cash(total / active.length) : '—', 'Active orders'],
    ['Needs review', pending.length, cash(sum(pending, (b) => b.amount)) + ' placed'],
    ['Unplaced requests', waiting.length, 'Awaiting action · excluded'],
    ['Urgent releases', active.filter((b) => b.urgent).length, 'Included in orders'],
    ...(d.finance
      ? [
          [
            'Recorded cost',
            missing ? 'Incomplete' : cash(sum(lines, (l) => l.cost ?? 0)),
            missing
              ? missing + (missing === 1 ? ' unit missing cost' : ' units missing costs')
              : 'Order-time unit costs',
          ],
        ]
      : []),
  ];
  const group = new Map<
    string,
    { orders: number; qty: number; value: number; cost: number; missing: number }
  >();
  function add(name: string, items: Line[], amount: number) {
    const row = group.get(name) ?? { orders: 0, qty: 0, value: 0, cost: 0, missing: 0 };
    row.orders++;
    row.value += amount;
    for (const i of items) {
      row.qty += i.qty;
      if (i.cost == null) row.missing += i.qty;
      else row.cost += i.cost;
    }
    group.set(name, row);
  }
  for (const b of active) {
    if (view === 'Items') {
      const products = new Map<string, Line[]>();
      for (const line of b.lines) {
        const list = products.get(line.name) ?? [];
        list.push(line);
        products.set(line.name, list);
      }
      for (const [name, list] of products)
        add(
          name,
          list,
          sum(list, (l) => l.value),
        );
    } else {
      const key =
        view === 'Beneficiary'
          ? b.beneficiary
          : view === 'Outlet'
            ? b.outlet
            : view === 'Purpose'
              ? b.purpose
              : view === 'Status'
                ? b.state
                : view === 'Requested by'
                  ? b.creator
                  : day.format(new Date(b.at));
      add(key, b.lines, b.amount);
    }
  }
  const rows = [...group.entries()].sort(([a, x], [b, y]) =>
    view === 'Daily trend' ? a.localeCompare(b) : y.value - x.value,
  );
  const match = (b: RequestRow) =>
    [
      b.number,
      b.beneficiary,
      b.outlet,
      b.creator,
      b.state,
      b.purpose,
      ...('lines' in b ? [(b as Order).record, ...(b as Order).lines.map((l) => l.name)] : []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(find.toLowerCase().trim());
  return (
    <>
      <p>
        {d.zone} · Updated {stamp(d.issued)} · Totals exclude unplaced requests. Executive
        consumption carries zero POS tax and is tracked separately from trading profit.
      </p>
      <div className="exec-cards">
        {cards.map(([label, value, hint]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
            <span>{hint}</span>
          </div>
        ))}
      </div>
      <section className="ov-box">
        <div className="ov-row">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={view === t}
              onClick={() => {
                select(t);
                search('');
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {view === 'Orders' || view === 'Unplaced requests' ? (
          <>
            <input
              aria-label="Find executive records"
              placeholder="Order, name, status or item"
              type="search"
              value={find}
              onChange={(e) => search(e.target.value)}
            />
            {view === 'Orders' ? (
              <Table
                columns={[
                  'Order / items',
                  'Placed',
                  'Outlet',
                  'Beneficiary',
                  'Requested by',
                  'Purpose',
                  'Status',
                  'Value',
                ]}
                rows={d.rows
                  .filter(match)
                  .reverse()
                  .map((b) => [
                    <details>
                      <summary>
                        {b.number} {b.record && '· ' + b.record}
                      </summary>
                      {b.lines.map((l, i) => (
                        <div key={i}>
                          {l.qty} × {l.name} · {cash(l.value)}
                        </div>
                      ))}
                    </details>,
                    stamp(b.at),
                    b.outlet,
                    b.beneficiary,
                    b.creator,
                    b.purpose,
                    b.state + (b.urgent ? ' · urgent' : ''),
                    cash(b.amount),
                  ])}
              />
            ) : (
              <Table
                columns={[
                  'Request',
                  'Created',
                  'Outlet',
                  'Beneficiary',
                  'Requested by',
                  'Purpose',
                  'Status',
                  'Requested value',
                ]}
                rows={d.requests
                  .filter(match)
                  .map((b) => [
                    b.number,
                    stamp(b.at),
                    b.outlet,
                    b.beneficiary,
                    b.creator,
                    b.purpose,
                    b.state,
                    cash(b.amount),
                  ])}
              />
            )}
          </>
        ) : (
          <>
            <Table
              columns={[
                view,
                'Orders',
                'Units',
                view === 'Items' ? 'Line value' : 'Executive value',
                ...(d.finance ? ['Recorded cost'] : []),
                'Share of value',
              ]}
              rows={rows.map(([label, g]) => {
                const share = denominator ? (100 * g.value) / denominator : 0;
                return [
                  label,
                  g.orders,
                  g.qty,
                  cash(g.value),
                  ...(d.finance ? [g.missing ? 'Incomplete' : cash(g.cost)] : []),
                  <span className="exec-share">
                    <progress max={100} value={share} />
                    {share.toFixed(1)}%
                  </span>,
                ];
              })}
            />
            {view === 'Items' && (
              <p>
                Line values exclude bill-level charges and credits. An order containing several
                products appears once per product.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
