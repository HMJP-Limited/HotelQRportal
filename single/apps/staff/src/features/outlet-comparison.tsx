import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChartColumnBig, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { pos } from '../desktop/bridge.js';
import { reportWorkbook } from '../desktop/summary-document.js';
import { browserDocument } from './assisted-orders/order-document.js';
import { choices, interval, type Options } from './oversight.js';
import './outlet-comparison.css';

const metrics = {
  sales: 'Sales',
  net: 'Net collected',
  due: 'Balance due',
  orders: 'Orders',
  units: 'Regular units',
  executive: 'Executive value',
  executiveUnits: 'Executive units',
};
type Metric = keyof typeof metrics;
type Values = Record<Metric, number>;
type Summary = Values & {
  executiveOrders: number;
  pending: number;
  cancelled: number;
  credits: number;
  vat: number;
  service: number;
  average: number | null;
  finance: null | {
    gross: number | null;
    cogs: number | null;
    missing: number;
    execCost: number | null;
    execMissing: number;
    coverage: {
      name: string;
      units: number;
      missing: number;
      regularCost: number;
      executiveCost: number;
      lowest: number | null;
      highest: number | null;
    }[];
  };
};
const tenderLabels = { cash: 'Cash', terminal: 'POS', transfer: 'Transfer', online: 'Online' };
type Tender = keyof typeof tenderLabels;
type Outlet = {
  id: string;
  name: string;
  prior: Summary;
  current: Summary & {
    points: Record<string, Values>;
    products: {
      name: string;
      units: number;
      executiveUnits: number;
      sales: number;
      executive: number;
    }[];
    tender: Record<Tender | 'room' | 'refunded' | 'payout', number>;
  };
};
type Report = {
  zone: string;
  currency: string;
  interval: string;
  start: string;
  end: string;
  previousStart: string;
  previousEnd: string;
  asOf: string;
  outlets: Outlet[];
  ticks: string[];
};
const palette = [
  'var(--desk-brand,#238364)',
  'var(--series-2,#4277bd)',
  'var(--series-3,#cb7925)',
  'var(--series-4,#965bb3)',
  'var(--series-5,#ba5465)',
  'var(--series-6,#248b9c)',
  '#948337',
  '#686baf',
];
const keys = Object.keys(metrics) as Metric[],
  tenders = Object.keys(tenderLabels) as Tender[];
const change = (a: number, b: number) =>
  b > 0
    ? new Intl.NumberFormat('en', {
        style: 'percent',
        maximumFractionDigits: 1,
        signDisplay: 'exceptZero',
      }).format((a - b) / b)
    : b === 0 && a > 0
      ? 'New'
      : b === a
        ? '0%'
        : '—';
const count = (m: Metric) => ['orders', 'units', 'executiveUnits'].includes(m);
const at = (s: string, z: string) =>
  new Date(s).toLocaleString('en-GB', { timeZone: z, dateStyle: 'medium', timeStyle: 'short' });
const amount = (n: number | null) => (n == null ? 'Incomplete' : n / 100);

async function spreadsheet(r: Report, list: Outlet[], user: string) {
  const date = (s: string) => at(s, r.zone);
  const finance = !!list[0]?.current.finance;
  const rows: (string | number)[][] = [
    ['Outlet comparison', r.currency, r.zone],
    ['Date printed', date(new Date().toISOString())],
    ['Report date', date(r.start), date(r.end)],
    ['Shift', 'All shifts in selected period'],
    ['Comparison', date(r.previousStart), date(r.previousEnd)],
    [],
    [
      'Outlet',
      'Sales',
      'Previous sales',
      'Orders',
      'Average',
      'Net collected',
      'Due',
      'Pending',
      'Regular units',
      'Executive units',
      'Total units',
      'Executive value',
      'Executive orders',
      'Cancelled',
      'Credits',
      'VAT',
      'Service',
      ...(finance ? ['Regular cost estimate', 'Gross estimate', 'Executive cost estimate'] : []),
    ],
    ...list.map(({ name, current: c, prior: p }) => [
      name,
      c.sales / 100,
      p.sales / 100,
      c.orders,
      c.average == null ? '' : amount(c.average),
      c.net / 100,
      c.due / 100,
      c.pending,
      c.units,
      c.executiveUnits,
      c.units + c.executiveUnits,
      c.executive / 100,
      c.executiveOrders,
      c.cancelled,
      c.credits / 100,
      c.vat / 100,
      c.service / 100,
      ...(c.finance
        ? [amount(c.finance.cogs), amount(c.finance.gross), amount(c.finance.execCost)]
        : []),
    ]),
    [],
    ['Outlet', 'Metric', 'Current', 'Prior', 'Change'],
    ...list.flatMap((o) =>
      keys.map((k) => [
        o.name,
        metrics[k],
        o.current[k] / (count(k) ? 1 : 100),
        o.prior[k] / (count(k) ? 1 : 100),
        change(o.current[k], o.prior[k]),
      ]),
    ),
    [],
    ['Outlet', ...Object.values(tenderLabels), 'Refunded', 'Payout', 'Room postings'],
    ...list.map(({ name, current: { tender: t } }) => [
      name,
      ...tenders.map((k) => t[k] / 100),
      t.refunded / 100,
      t.payout / 100,
      t.room / 100,
    ]),
    [],
    ['Outlet', 'Item', 'Regular', 'Executive', 'Total units', 'Line sales', 'Executive value'],
    ...list.flatMap((o) =>
      o.current.products.map((i) => [
        o.name,
        i.name,
        i.units,
        i.executiveUnits,
        i.units + i.executiveUnits,
        i.sales / 100,
        i.executive / 100,
      ]),
    ),
    [],
    ['Outlet', r.interval, ...Object.values(metrics)],
    ...list.flatMap((o) =>
      r.ticks.map((t) => [
        o.name,
        t,
        ...keys.map((k) => (o.current.points[t]?.[k] ?? 0) / (count(k) ? 1 : 100)),
      ]),
    ),
    [],
    [
      'Split orders count once per credited outlet. Collections follow the collecting outlet. Item values precede bill credits.',
    ],
  ];
  if (finance) {
    rows.push(
      [],
      [
        'Cost coverage',
        'Product',
        'Units',
        'Missing',
        'Lowest unit cost',
        'Highest unit cost',
        'Known regular cost',
        'Known executive cost',
      ],
    );
    for (const o of list)
      for (const i of o.current.finance?.coverage ?? []) {
        rows.push([
          o.name,
          i.name,
          i.units,
          i.missing,
          i.lowest === null ? '' : i.lowest / 100,
          i.highest === null ? '' : i.highest / 100,
          i.regularCost / 100,
          i.executiveCost / 100,
        ]);
      }
  }
  const bytes = await reportWorkbook('Outlet comparison', rows);
  if (pos) return pos.saveSummary(bytes, 'xlsx', user);
  return browserDocument(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'Outlet-comparison-' + r.asOf.slice(0, 10) + '.xlsx',
    false,
  );
}

export function OutletComparison({ property }: { property: string }) {
  const user = currentUser()!.id,
    base = '/api/v1/staff/oversight/' + property;
  const opts = useQuery({
    queryKey: [base, user, 'god'],
    queryFn: () => api<Options>(base + '/options/god'),
    retry: false,
    gcTime: 0,
  });
  return (
    <main className="ov oc">
      <h1>
        <ChartColumnBig />
        Outlet comparison
      </h1>
      {opts.isError ? (
        <p role="alert">God View access is required for this hotel.</p>
      ) : opts.data ? (
        <Filters user={user} base={base} options={opts.data} />
      ) : (
        <p>Checking access…</p>
      )}
    </main>
  );
}

function Filters({ user, base, options }: { user: string; base: string; options: Options }) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: options.zone }).format(new Date());
  const [period, choose] = useState('Today'),
    [compare, setCompare] = useState('previous'),
    [custom, range] = useState(interval(today, 'Today')),
    [fiscal, month] = useState(1);
  const dates = period === 'Custom' ? custom : interval(today, period, fiscal);
  const path = base + '/outlet-comparison?' + new URLSearchParams({ ...dates, compare });
  const ok = dates.from && dates.to && dates.from < dates.to;
  const q = useQuery({
    queryKey: [user, path],
    queryFn: ({ signal }) => api<Report>(path, { signal }),
    retry: false,
    gcTime: 0,
    enabled: !!ok,
    refetchInterval: 120000,
  });
  const [hidden, hide] = useState<string[]>([]),
    [metric, setMetric] = useState<Metric>('sales');
  return (
    <>
      <div className="ov-row ov-controls">
        <label>
          Period
          <select
            aria-label="Period"
            value={period}
            onChange={(e) => {
              choose(e.target.value);
              range(dates);
            }}
          >
            {choices.map((c) => (
              <option key={c}>{c}</option>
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
              {k === 'to' ? 'Until (exclusive)' : 'From'}
              <input
                type="datetime-local"
                value={dates[k]}
                onChange={(e) => range({ ...dates, [k]: e.target.value })}
              />
            </label>
          ))}
        <label>
          Compare with
          <select value={compare} onChange={(e) => setCompare(e.target.value)}>
            <option value="previous">Previous period</option>
            <option value="year">Same period last year</option>
          </select>
        </label>
        <label>
          Chart metric
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {keys.map((k) => (
              <option key={k} value={k}>
                {metrics[k]}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!ok || q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {!ok ? (
        <p role="alert">Choose a valid period.</p>
      ) : q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : q.data ? (
        <Dashboard
          key={path}
          r={q.data}
          user={user}
          canExport={options.rights.includes('export')}
          hidden={hidden}
          hide={hide}
          metric={metric}
        />
      ) : (
        <p role="status">Comparing outlets…</p>
      )}
    </>
  );
}

function Dashboard({
  r,
  user,
  canExport,
  hidden,
  hide,
  metric: m,
}: {
  r: Report;
  user: string;
  canExport: boolean;
  hidden: string[];
  hide: (a: string[]) => void;
  metric: Metric;
}) {
  const [note, say] = useState(''),
    [busy, wait] = useState(false),
    [focus, setFocus] = useState(''),
    [index, inspect] = useState<number | null>(null),
    [find, search] = useState(''),
    [chosenTab, select] = useState('Trading');
  const visible = r.outlets.filter((o) => !hidden.includes(o.id));
  const list = (visible.length ? visible : r.outlets)
    .slice()
    .sort((a, b) => b.current[m] - a.current[m]);
  const color = (o: Outlet) => palette[r.outlets.indexOf(o) % palette.length]!;
  const money = new Intl.NumberFormat('en-NG', { currency: r.currency, style: 'currency' });
  const cash = (v: number | null) => (v === null ? '—' : money.format(v / 100));
  const fmt = (n: number, k: Metric = m) => (count(k) ? n.toLocaleString('en') : cash(n));
  const sum = (k: Metric, previous = false) =>
    list.reduce((s, o) => s + (previous ? o.prior : o.current)[k], 0);
  const total = sum(m);
  const max = Math.max(1, ...list.flatMap((o) => [Math.abs(o.current[m]), Math.abs(o.prior[m])]));
  const point = (o: Outlet, i: number) => o.current.points[r.ticks[i]!]?.[m] ?? 0;
  const points = list.flatMap((o) => r.ticks.map((_, i) => point(o, i)));
  const high = Math.max(1, ...points),
    low = Math.min(0, ...points);
  const x = (i: number) => (r.ticks.length === 1 ? 256 : 62 + (388 * i) / (r.ticks.length - 1));
  const y = (n: number) => 149 - (135 * (n - low)) / (high - low);
  const axis = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 });
  const cursor = Math.min(index ?? r.ticks.length - 1, r.ticks.length - 1);
  const selected = list.find((s) => s.id === focus) ?? list[0]!;
  const hasFinance = !!selected.current.finance;
  const tab = !hasFinance && chosenTab === 'Profit estimates' ? 'Trading' : chosenTab;
  const date = (s: string) => at(s, r.zone);
  const enabled = (o: Outlet) => list.includes(o);
  const label = (tick: string) => tick.replace('T', ' ') + (r.interval === 'hour' ? ':00' : '');
  const shareAllowed = total > 0 && list.every((o) => o.current[m] >= 0);
  let start = 0;
  const slices = list.map((o) => {
    const prev = start;
    start += shareAllowed ? (o.current[m] / total) * 100 : 0;
    return color(o) + ' ' + prev + '% ' + start + '%';
  });
  const pct = (n: number, d: number) => (d > 0 ? ((100 * n) / d).toFixed(1) + '%' : '—');
  const rows = list.map(({ name, current: c, prior: p }) =>
    tab === 'Trading'
      ? [
          name,
          cash(c.sales),
          cash(p.sales),
          change(c.sales, p.sales),
          c.orders,
          cash(c.average),
          c.pending,
          cash(c.due),
          c.cancelled,
          cash(c.credits),
          cash(c.vat),
          cash(c.service),
        ]
      : tab === 'Collections'
        ? [
            name,
            ...tenders.map((k) => cash(c.tender[k])),
            cash(c.tender.refunded),
            cash(c.tender.payout),
            cash(c.net),
            cash(c.tender.room),
          ]
        : tab === 'Executive'
          ? [
              name,
              c.units,
              c.executiveUnits,
              c.units + c.executiveUnits,
              pct(c.executiveUnits, c.units + c.executiveUnits),
              c.executiveOrders,
              cash(c.executive),
              cash(p.executive),
              change(c.executive, p.executive),
            ]
          : [
              name,
              cash(c.sales - c.vat),
              cash(c.finance!.cogs),
              cash(c.finance!.gross),
              c.finance!.gross === null ? '—' : pct(c.finance!.gross, c.sales - c.vat),
              c.finance!.missing,
              cash(c.finance!.execCost),
              c.finance!.execMissing,
            ],
  );
  const headers =
    tab === 'Trading'
      ? [
          'Outlet',
          'Sales',
          'Previous',
          'Change',
          'Orders',
          'Avg order',
          'Pending',
          'Due',
          'Cancelled',
          'Credits',
          'VAT',
          'Service',
        ]
      : tab === 'Collections'
        ? ['Outlet', ...Object.values(tenderLabels), 'Refunds', 'Payouts', 'Net', 'Room postings']
        : tab === 'Executive'
          ? [
              'Outlet',
              'Regular units',
              'Executive units',
              'Total units',
              'Exec share',
              'Exec orders',
              'Exec value',
              'Previous',
              'Change',
            ]
          : [
              'Outlet',
              'Sales less VAT',
              'Cost',
              'Gross estimate',
              'Margin',
              'Missing units',
              'Exec cost',
              'Exec missing units',
            ];
  async function download() {
    wait(true);
    say('');
    try {
      say((await spreadsheet(r, list, user)) ?? 'Export ready.');
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="oc-period">
        <div>
          <b>
            {date(r.start)} – {date(r.end)}
          </b>
          <br />
          Compared with {date(r.previousStart)} – {date(r.previousEnd)} · {r.zone}
        </div>
        {canExport && (
          <button disabled={busy} onClick={() => void download()}>
            <FileSpreadsheet />
            Export Excel
          </button>
        )}
      </div>
      {note && <p role="status">{note}</p>}
      <div className="ov-row oc-select">
        <button onClick={() => hide([])} aria-pressed={list.length === r.outlets.length}>
          All outlets
        </button>
        {r.outlets.map((o) => (
          <button
            key={o.id}
            aria-pressed={enabled(o)}
            disabled={list.length === 1 && enabled(o)}
            onClick={() =>
              hide(enabled(o) ? [...hidden, o.id] : hidden.filter((id) => id !== o.id))
            }
          >
            <i style={{ background: color(o) }} />
            {o.name}
          </button>
        ))}
      </div>
      {r.outlets.length === 1 && (
        <p>One authorised outlet. Compare its results across periods below.</p>
      )}
      <div className="oc-stats">
        {(['sales', 'net', 'due', 'executive'] as Metric[]).map((k) => (
          <div key={k}>
            <small>{metrics[k]}</small>
            <strong>{fmt(sum(k), k)}</strong>
            <span>
              {change(sum(k), sum(k, true))} · prior {fmt(sum(k, true), k)}
            </span>
          </div>
        ))}
      </div>
      <div className="oc-layout">
        <section className="ov-box">
          <h2>{metrics[m]} by outlet</h2>
          <small>Solid bar · current &nbsp; / &nbsp; Grey bar · prior</small>
          {list.map((o) => (
            <button
              key={o.id}
              className="oc-rank"
              onClick={() => setFocus(o.id)}
              aria-pressed={selected === o}
            >
              <span>
                <b>{o.name}</b>
                <strong>{fmt(o.current[m])}</strong>
              </span>
              <span className="oc-bars">
                <i
                  style={{
                    background: o.current[m] < 0 ? '#be5252' : color(o),
                    width: (Math.abs(o.current[m]) / max) * 100 + '%',
                  }}
                />
                <i style={{ width: (Math.abs(o.prior[m]) / max) * 100 + '%' }} />
              </span>
              <span>
                <small>Prior {fmt(o.prior[m])}</small>
                <small>{change(o.current[m], o.prior[m])}</small>
              </span>
            </button>
          ))}
          {list.some((o) => o.current[m] < 0 || o.prior[m] < 0) && (
            <small>Bars show magnitude. Negative values are signed.</small>
          )}
        </section>
        <section className="ov-box">
          <h2>{metrics[m]} trend</h2>
          <small>
            By {r.interval} {count(m) ? '' : '· ' + r.currency} · {label(r.ticks[0]!)} –{' '}
            {label(r.ticks.at(-1)!)}
          </small>
          <svg
            className="oc-line"
            role="img"
            aria-label={metrics[m] + ' trend by outlet'}
            viewBox="0 0 460 180"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              inspect(
                Math.max(
                  0,
                  Math.min(
                    r.ticks.length - 1,
                    Math.round(
                      ((((e.clientX - box.left) / box.width) * 460 - 62) / 388) *
                        (r.ticks.length - 1),
                    ),
                  ),
                ),
              );
            }}
          >
            {(count(m) && high - low < 2 ? [0, 1] : [0, 0.5, 1]).map((f) => {
              const v = low + f * (high - low);
              return (
                <g key={f}>
                  <text x="56" y={y(v) + 4} fontSize="12" textAnchor="end" fill="currentColor">
                    {count(m) ? axis.format(v) : axis.format(v / 100)}
                  </text>
                  <line x1="62" x2="450" y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".17" />
                </g>
              );
            })}
            {[...new Set([0, Math.floor(r.ticks.length / 2), r.ticks.length - 1])].map((i) => {
              const t = r.ticks[i]!;
              return (
                <text
                  key={i}
                  x={x(i)}
                  y="171"
                  fontSize="12"
                  textAnchor={i === 0 ? 'start' : i === r.ticks.length - 1 ? 'end' : 'middle'}
                  fill="currentColor"
                >
                  {r.interval === 'hour' ? t.slice(8, 10) + ' · ' + t.slice(-2) + ':00' : t}
                </text>
              );
            })}
            <line
              x1={x(cursor)}
              x2={x(cursor)}
              y1="6"
              y2="154"
              stroke="currentColor"
              strokeDasharray="3 4"
            />
            {list.map((o) => (
              <g key={o.id}>
                <polyline
                  fill="none"
                  stroke={color(o)}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  points={r.ticks.map((t, i) => x(i) + ',' + y(point(o, i))).join(' ')}
                />
                <circle cx={x(cursor)} cy={y(point(o, cursor))} r="4" fill={color(o)} />
              </g>
            ))}
          </svg>
          <input
            type="range"
            aria-label="Inspect time"
            min={0}
            max={r.ticks.length - 1}
            value={cursor}
            onChange={(e) => inspect(+e.target.value)}
          />
          <b>{label(r.ticks[cursor]!)}</b>
          {list.map((o) => (
            <div className="oc-key" key={o.id}>
              <i style={{ background: color(o) }} />
              {o.name}
              <strong>{fmt(point(o, cursor))}</strong>
            </div>
          ))}
        </section>
        <section className="ov-box">
          <h2>Share of {metrics[m].toLowerCase()}</h2>
          {shareAllowed ? (
            <div
              className="oc-ring"
              style={{ background: 'conic-gradient(' + slices.join(',') + ')' }}
            >
              <b>{fmt(total)}</b>
            </div>
          ) : (
            <p>Shares require a positive total and non-negative values.</p>
          )}
          {list.map((o) => (
            <div className="oc-key" key={o.id}>
              <i style={{ background: color(o) }} />
              {o.name}
              <strong>{shareAllowed ? pct(o.current[m], total) : fmt(o.current[m])}</strong>
            </div>
          ))}
        </section>
        <section className="ov-box">
          <h2>Item usage</h2>
          <small>Regular and executive units</small>
          {list.map(({ id, name, current: c }) => (
            <div className="oc-stack" key={id}>
              <b>{name}</b>
              <span>
                {c.units} regular · {c.executiveUnits} executive · {c.units + c.executiveUnits}{' '}
                total
              </span>
              <div>
                <i style={{ width: pct(c.units, c.units + c.executiveUnits) }} />
                <i style={{ width: pct(c.executiveUnits, c.units + c.executiveUnits) }} />
              </div>
            </div>
          ))}
        </section>
        <section className="ov-box oc-wide">
          <h2>Payment mix</h2>
          <div className="oc-legend">
            {tenders.map((k, i) => (
              <span key={k}>
                <i style={{ background: palette[i] }} />
                {tenderLabels[k]}
              </span>
            ))}
          </div>
          {list.map(({ id, name, current: { tender: t } }) => {
            const gross = tenders.reduce((a, k) => a + t[k], 0);
            return (
              <div key={id} className="oc-stack">
                <b>{name}</b>
                <span>{cash(gross)} gross</span>
                <div>
                  {tenders.map((k, i) => (
                    <i
                      key={k}
                      title={tenderLabels[k] + ' · ' + cash(t[k])}
                      style={{ background: palette[i], width: pct(t[k], gross) }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      </div>
      <section className="ov-box">
        <h2>Outlet breakdown</h2>
        <div className="ov-row">
          {['Trading', 'Collections', 'Executive', ...(hasFinance ? ['Profit estimates'] : [])].map(
            (k) => (
              <button key={k} aria-pressed={tab === k} onClick={() => select(k)}>
                {k}
              </button>
            ),
          )}
        </div>
        <Grid headers={headers} rows={rows} />
        <p>
          {tab === 'Profit estimates'
            ? 'Gross estimate uses sales less VAT and recorded order-line costs before expenses. Missing costs suppress the estimate. Executive costs are separate.'
            : tab === 'Collections'
              ? 'Net collections follow the collecting outlet and include refunds and payouts. Room postings are separate.'
              : tab === 'Executive'
                ? 'Executive consumption contributes to unit totals and carries zero POS tax. Its value is excluded from sales.'
                : 'Split orders count once per credited outlet. Sales and balances use only that outlet’s share. Balances refer to orders placed in the period.'}
        </p>
      </section>
      <section className="ov-box">
        <h2>Product detail</h2>
        <div className="ov-row">
          <label>
            Review outlet
            <select value={selected.id} onChange={(e) => setFocus(e.target.value)}>
              {list.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Find product
            <input type="search" value={find} onChange={(e) => search(e.target.value)} />
          </label>
        </div>
        <Grid
          headers={[
            'Product',
            'Regular',
            'Executive',
            'Total units',
            'Line sales',
            'Executive value',
          ]}
          rows={selected.current.products
            .filter((i) => i.name.toLowerCase().includes(find.toLowerCase().trim()))
            .map((i) => [
              i.name,
              i.units,
              i.executiveUnits,
              i.units + i.executiveUnits,
              cash(i.sales),
              cash(i.executive),
            ])}
        />
        <p>
          Line values are before order credits. Updated {date(r.asOf)} · refreshes every two
          minutes.
        </p>
      </section>
      {selected.current.finance && (
        <section className="ov-box">
          <h2>Cost coverage · {selected.name}</h2>
          <p>
            {selected.current.finance.missing} regular and {selected.current.finance.execMissing}{' '}
            executive units missing costs. Search and change outlets in Product detail above.
          </p>
          <Grid
            headers={[
              'Product',
              'Costed units',
              'Missing',
              'Lowest unit cost',
              'Highest unit cost',
              'Known regular cost',
              'Known executive cost',
            ]}
            rows={selected.current.finance.coverage
              .filter((i) => i.name.toLowerCase().includes(find.trim().toLowerCase()))
              .map((i) => [
                i.name,
                i.units - i.missing + ' / ' + i.units,
                i.missing,
                i.lowest === null ? '—' : cash(i.lowest),
                i.highest === null ? '—' : cash(i.highest),
                i.missing === i.units ? '—' : cash(i.regularCost),
                i.missing === i.units ? '—' : cash(i.executiveCost),
              ])}
          />
          <p>
            Costs are saved when each line is recorded. Known amounts exclude missing units. Update
            missing cost prices in the catalogue for future orders. Earlier amounts stay unchanged.
          </p>
        </section>
      )}
    </>
  );
}

function Grid({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return rows.length ? (
    <div className="oc-grid">
      <table>
        <thead>
          <tr>
            {headers.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No matching activity.</p>
  );
}
