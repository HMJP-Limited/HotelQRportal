import { ReasonField } from '@hotelqr/report-ui';
import { FinanceControl } from '../workspaces/control.js';
import { OwnerOrders, DistributionReport, type DistributionRow } from '@hotelqr/report-ui';
import { saveOwnerStatement } from '../desktop/owner-statement.js';
import { pos } from '../desktop/bridge.js';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChartColumn, SlidersHorizontal, Sparkles, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { Table } from './oversight.js';
import './director-panel.css';

type Money = (n: number | null) => string;
type Totals = Record<
  'sales' | 'orders' | 'outstanding' | 'net' | 'vat' | 'cancelled' | 'credits' | 'refunded',
  number
>;
type Review = {
  id: string;
  number: string;
  outlet: string;
  amount: number;
  reasons: string[];
  review: { revision: number; by: string; note: string; result: string; reviewed: string } | null;
};
type Request = {
  id: string;
  created: string;
  outlet: string;
  purpose: string;
  amount: number;
  number: string | null;
  creator: string;
  state: string;
  decision: boolean;
  within: boolean;
  revision: number;
  lines: { name: string; qty: number }[];
};
type Dashboard = {
  grants: string[];
  sales: number;
  group: string;
  trend: { date: string; sales: number }[];
  target: number | null;
  previous: Totals | null;
  totals: Totals;
  priorStart: string;
  priorEnd: string;
  finance: {
    spent: number;
    cogs: number;
    consumption: number;
    consumptionMissing: number;
    profit: number | null;
    missing: number;
    vat: number;
    revenue: number;
    expenses: { name: string; value: number }[];
  } | null;
  ranks: { name: string; orders: number; sales: number; due: number }[];
  rooms: {
    occupancy: number | null;
    available: number;
    sold: number;
    revenue: number;
    missing: number;
    adr: number | null;
    revpar: number | null;
  } | null;
  stock: {
    name: string;
    location: string;
    units: number;
    unit: string;
    value: number | null;
    waste: number;
    wasteCost: number | null;
  }[];
  statement: Request[];
  exceptions: Review[];
};
const names = {
  overview: 'Revenue',
  finance: 'Profit & loss',
  trade: 'Accounts & stock',
  distribution: 'Paystack distributions',
  ranking: 'Staff performance',
  rooms: 'Hotel performance',
  inventory: 'Inventory & waste',
  exceptions: 'Exceptions',
  statement: 'My Executive orders',
  ai: 'AI analysis',
};
type Tab = keyof typeof names;
type Preferences = { home: Tab; hidden: Tab[] };
const blank: Preferences = { home: 'overview', hidden: [] };
const percent = (n: number | null) => (n === null ? '—' : (n * 100).toFixed(1) + '%');
function read(key: string) {
  try {
    const prefs = JSON.parse(localStorage.getItem(key) ?? 'null') as Preferences | null;
    return prefs && Array.isArray(prefs.hidden) && prefs.home in names ? prefs : blank;
  } catch {
    return blank;
  }
}
export function DirectorPanel({
  base,
  property,
  user,
  filter,
  cash,
  stamp,
}: {
  base: string;
  property: string;
  user: string;
  filter: string;
  cash: Money;
  stamp: (s: string) => string;
}) {
  const query = new URLSearchParams(filter);
  query.delete('area');
  const path = base + '/director';
  const options = Object.fromEntries(query);
  const client = useQueryClient();
  const enabled = !query.has('staff') && !query.has('shift');
  const data = useQuery({
    queryKey: [user, path, filter],
    enabled,
    queryFn: () => api<Dashboard>(path + '?' + query),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  const key = 'hotelqr.director.panels.' + user + '.' + property;
  const [prefs, setPrefs] = useState(() => read(key)),
    [selected, select] = useState<Tab>(),
    [editing, edit] = useState(false);
  const [busy, wait] = useState(false),
    [message, say] = useState(''),
    [brief, show] = useState<{ generated: boolean; answer: string }>();
  const [focus, choose] = useState<Review | Request>(),
    [note, write] = useState(''),
    [action, act] = useState(''),
    [point, highlight] = useState<number>();
  if (!enabled) return <p>Clear the staff and shift filters to see the Director dashboard.</p>;
  if (data.isError)
    return (
      <div role="alert">
        {data.error.message} <button onClick={() => void data.refetch()}>Retry dashboard</button>
      </div>
    );
  const d = data.data;
  if (!d) return <p>Preparing Director dashboard…</p>;
  const has = (grant: string) => d.grants.includes(grant);
  const optionsList = (Object.keys(names) as Tab[]).filter(
    (k) =>
      k === 'overview' ||
      ((k === 'trade'
        ? has('inventory') && has('finance')
        : has(k === 'distribution' ? 'finance' : k)) &&
        (k !== 'rooms' || d.rooms)),
  );
  const available = optionsList.filter(
    (k) => k === 'overview' || !has('customise') || !prefs.hidden.includes(k),
  );
  const initial = has('customise') && available.includes(prefs.home) ? prefs.home : 'overview';
  const tab = selected && available.includes(selected) ? selected : initial;
  function customise(next: Preferences) {
    setPrefs(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      say('Preferences will last for this visit.');
    }
  }
  function open(item: Review | Request) {
    choose(item);
    write('');
    act('reasons' in item ? 'Reviewed' : 'confirm');
    say('');
  }
  async function send() {
    if (!focus || busy) return;
    wait(true);
    say('');
    const review = 'reasons' in focus;
    try {
      await api(review ? path + '/review' : '/api/v1/staff/owner-orders/' + property, {
        method: 'POST',
        body: JSON.stringify(
          review
            ? { order: focus.id, revision: focus.review?.revision ?? 0, result: action, note }
            : {
                action: 'decide',
                id: focus.id,
                revision: focus.revision,
                decision: action,
                reason: note.trim() || undefined,
              },
        ),
      });
      choose(undefined);
      say(
        review ? 'Review recorded. The transaction is unchanged.' : 'Executive decision recorded.',
      );
      await client.invalidateQueries({
        predicate: (q) => q.queryKey[0] === user && String(q.queryKey[1]).startsWith(base),
      });
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  const peak = Math.max(1, ...d.trend.map((v) => v.sales)),
    f = d.finance,
    h = d.rooms;
  const current = d.trend[point ?? -1] ?? d.trend.at(-1);
  const pending = d.statement.filter((r) => r.decision).length;
  const tick = (text?: string) => text?.replace('T', ' ') + (d.group === 'hour' ? ':00' : '');
  const chart = (value: number, max: number) => (
    <span className="dr-meter">
      <i style={{ width: Math.max(0, Math.min(100, (100 * value) / Math.max(max, 1))) + '%' }} />
    </span>
  );
  return (
    <section className="dr" aria-label="Director dashboard">
      <div className="dr-title">
        <h2>
          <ChartColumn size={20} /> Director dashboard
        </h2>
        {has('register') && (
          <OwnerOrders
            key={property}
            propertyId={property}
            operator={user}
            request={api}
            reporting
            save={pos ? (lines) => saveOwnerStatement(lines, user) : undefined}
          />
        )}
        {has('customise') && (
          <button aria-expanded={editing} onClick={() => edit(!editing)}>
            <SlidersHorizontal />
            Customise
          </button>
        )}
      </div>
      {editing && has('customise') && (
        <div className="dr-options">
          <label>
            Open first
            <select
              value={initial}
              onChange={(e) => {
                customise({ ...prefs, home: e.target.value as Tab });
                select(undefined);
              }}
            >
              {available.map((k) => (
                <option value={k} key={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
          {optionsList
            .filter((k) => k !== 'overview')
            .map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={!prefs.hidden.includes(k)}
                  onChange={(e) =>
                    customise({
                      ...prefs,
                      hidden: e.target.checked
                        ? prefs.hidden.filter((v) => v !== k)
                        : [...prefs.hidden, k],
                    })
                  }
                />
                {names[k]}
              </label>
            ))}
          <button
            onClick={() => {
              customise(blank);
              select(undefined);
            }}
          >
            Reset
          </button>
          <small>Saved for your account on this device.</small>
        </div>
      )}
      <div className="ov-row">
        {available.map((k) => (
          <button
            key={k}
            aria-pressed={tab === k}
            onClick={() => {
              select(k);
              say('');
            }}
          >
            {names[k]}
            {k === 'statement' && pending ? ' · ' + pending : ''}
          </button>
        ))}
      </div>
      {tab === 'trade' && <FinanceControl url={path + '/trade-control?' + query} user={user} />}
      {tab === 'distribution' && (
        <DistributionPanel user={user} path={path + '/distributions?' + query} />
      )}
      {tab === 'overview' && (
        <>
          <div className="dr-cols">
            <div className="dr-chart">
              <h3>Sales by {d.group}</h3>
              <strong>
                {current?.date.replace('T', ' ')}
                {d.group === 'hour' ? ':00' : ''} · {cash(current?.sales ?? 0)}
              </strong>
              <div className="dr-bars">
                {d.trend.map((v, i) => (
                  <button
                    key={v.date}
                    aria-label={v.date + ' ' + cash(v.sales)}
                    title={tick(v.date) + ' · ' + cash(v.sales)}
                    onFocus={() => highlight(i)}
                    onMouseEnter={() => highlight(i)}
                    onClick={() => highlight(i)}
                    aria-pressed={v.date === current?.date}
                  >
                    <i style={{ height: Math.max(2, (v.sales * 100) / peak) + '%' }} />
                  </button>
                ))}
              </div>
              <div className="dr-axis">
                <span>{tick(d.trend[0]?.date)}</span>
                <span>{tick(d.trend.at(-1)?.date)}</span>
              </div>
            </div>
            <div className="dr-goal">
              <h3>POS sales</h3>
              <strong>{cash(d.sales)}</strong>
              {d.target ? (
                <>
                  <p>
                    {percent(d.sales / d.target)} of {cash(d.target)}
                  </p>
                  {chart(d.sales, d.target)}
                  <p>
                    {cash(Math.abs(d.sales - d.target))} {d.sales >= d.target ? 'above' : 'to go'}
                  </p>
                  <small>Monthly target prorated by calendar day.</small>
                </>
              ) : (
                <p>
                  {options.outlet
                    ? 'Choose All authorised to view the combined target.'
                    : 'No target set for this assignment.'}
                </p>
              )}
            </div>
          </div>
          <div className="dr-comparison">
            <h3>POS sales compared with last year</h3>
            <div className="dr-bar">
              Selected {chart(d.sales, Math.max(d.sales, d.previous?.sales ?? 0))}
              {cash(d.sales)}
            </div>
            <div className="dr-bar">
              Year earlier{' '}
              {chart(d.previous?.sales ?? 0, Math.max(d.sales, d.previous?.sales ?? 0))}
              {cash(d.previous?.sales ?? null)}
            </div>
          </div>
          <details open>
            <summary>Year-on-year comparison</summary>
            <p>
              Previous window · {stamp(d.priorStart)} – {stamp(d.priorEnd)}
            </p>
            <Table
              columns={['Measure', 'Selected period', 'Year earlier', 'Change']}
              rows={(
                Object.keys({
                  sales: 1,
                  orders: 1,
                  net: 1,
                  outstanding: 1,
                  credits: 1,
                  refunded: 1,
                  cancelled: 1,
                  vat: 1,
                }) as (keyof Totals)[]
              ).map((k) => {
                const v = d.totals[k],
                  prev = d.previous?.[k];
                const fmt = ['orders', 'cancelled'].includes(k) ? String : cash;
                return [
                  k === 'net' ? 'Net collected' : k.toUpperCase(),
                  fmt(v),
                  prev == null ? '—' : fmt(prev),
                  prev ? percent((v - prev) / Math.abs(prev)) : '—',
                ];
              })}
            />
          </details>
        </>
      )}
      {tab === 'finance' && f && (
        <>
          <h3>Management P&amp;L · POS activity</h3>
          <p>
            Trading profit excludes executive orders and their consumption costs.{' '}
            {has('register') && 'Review them separately in Executive analytics.'}
          </p>
          <Table
            columns={['Measure', 'Value']}
            rows={[
              ['Sales after credits', cash(d.sales)],
              ['Less VAT', cash(f.vat)],
              ['Revenue excluding VAT', cash(f.revenue)],
              ['Recorded cost of sales', f.missing ? 'Incomplete' : cash(f.cogs)],
              [
                'Executive cost (excluded)',
                f.consumptionMissing ? 'Incomplete' : cash(f.consumption),
              ],

              ['Approved expenditure', cash(f.spent)],
              ['Estimated operating result', cash(f.profit)],
              [
                'Operating margin',
                percent(f.profit === null || !f.revenue ? null : f.profit / f.revenue),
              ],
            ]}
          />
          {f.missing > 0 && (
            <p role="status">
              {f.missing} units have no saved cost. See Cost coverage in Outlet comparison. Profit
              and margin are unavailable.
            </p>
          )}
          <h3>Revenue vs expenditure</h3>
          {[
            ['Revenue', f.revenue],
            ['Expenses', f.spent],
          ].map(([k, v]) => (
            <div className="dr-bar" key={k}>
              {k}
              {chart(Number(v), Math.max(f.spent, f.revenue))}
              {cash(Number(v))}
            </div>
          ))}
          <Table
            columns={['Expense category', 'Approved']}
            rows={f.expenses.map((x) => [x.name, cash(x.value)])}
          />
          <p>
            Expenses use whole hotel dates. Check for purchases already included in product costs.
            This estimate excludes lodging revenue and separate settlement adjustments. Review
            refunds in Payments.
          </p>
        </>
      )}
      {tab === 'ranking' && (
        <>
          <p>
            Ranked by credited sales after adjustments. Split orders contribute only each staff
            member’s share. Executive consumption is excluded.
          </p>
          <Table
            columns={['Rank', 'Staff', 'Orders', 'Sales', 'Average', 'Outstanding']}
            rows={d.ranks.map((s, i) => [
              i + 1,
              s.name,
              s.orders,
              cash(s.sales),
              cash(Math.round(s.sales / s.orders)),
              cash(s.due),
            ])}
          />
        </>
      )}
      {tab === 'rooms' && h && (
        <>
          <h3>Room nights · entire property</h3>
          <Table
            columns={['Measure', 'Value']}
            rows={[
              ['Available room nights', h.available],
              ['Occupied room nights', h.sold],
              ['Occupancy', percent(h.occupancy)],
              ['Allocated room revenue', cash(h.revenue)],
              ['Average daily rate (ADR)', cash(h.adr)],
              ['Revenue per available room (RevPAR)', cash(h.revpar)],
            ]}
          />
          <p>
            Uses recorded room inventory and stays. Closed stay accommodation is spread over
            occupied nights. A same-day stay counts once.
          </p>
          {!!h.missing && (
            <p>
              {h.missing} open, grouped or incomplete stays. Revenue is partial and rates are
              withheld.
            </p>
          )}
        </>
      )}
      {tab === 'inventory' && (
        <>
          <h3>Current stock and period wastage</h3>
          <p>
            Known stock value {cash(d.stock.reduce((n, v) => n + (v.value ?? 0), 0))} · Waste{' '}
            {cash(d.stock.reduce((n, v) => n + (v.wasteCost ?? 0), 0))} ·{' '}
            {d.stock.filter((v) => v.value === null || v.wasteCost === null).length} missing costs
          </p>
          <Table
            columns={['Product', 'Location', 'On hand', 'Value', 'Wasted', 'Waste cost']}
            rows={d.stock.map((v) => [
              v.name,
              v.location,
              v.units + ' ' + v.unit,
              cash(v.value),
              v.waste,
              cash(v.wasteCost),
            ])}
          />
          <p>
            Valued at current unit costs. Shared inventory is available in the entire property view.
          </p>
        </>
      )}
      {tab === 'exceptions' && (
        <>
          <p>
            These indicators call for review. They do not establish fraud. Reviews leave the
            original transaction intact.
          </p>
          <Table
            columns={['Order', 'Outlet', 'Indicator', 'Net sale', 'Review', 'Note', '']}
            rows={d.exceptions.map((v) => [
              v.number,
              v.outlet,
              v.reasons.join(' · '),
              cash(v.amount),
              v.review
                ? v.review.result + ' · ' + v.review.by + ' · ' + stamp(v.review.reviewed)
                : 'Open',
              v.review?.note,
              has('review') ? <button onClick={() => open(v)}>Review</button> : null,
            ])}
          />
        </>
      )}
      {tab === 'statement' && (
        <>
          <h3>Personal consumption statement</h3>
          <p>
            Approved orders created in this period ·{' '}
            {cash(
              d.statement
                .filter((v) => v.within && v.state === 'approved')
                .reduce((n, v) => n + v.amount, 0),
            )}
            . Pending requests from other periods appear separately marked.
          </p>
          <Table
            columns={[
              'Decision',
              'Created',
              'Order',
              'Outlet',
              'Taken by',
              'Purpose',
              'Items',
              'Amount',
              'State',
            ]}
            rows={d.statement.map((v) => [
              v.decision && has('approve') ? <button onClick={() => open(v)}>Decide</button> : null,
              stamp(v.created) + (v.within ? '' : ' · Outside period'),
              v.number ?? v.id.slice(-8),
              v.outlet,
              v.creator,
              v.purpose,
              v.lines.map((l) => l.qty + ' × ' + l.name).join(', '),
              cash(v.amount),
              v.state,
            ])}
          />
        </>
      )}
      {tab === 'ai' && (
        <>
          <p>
            Uses the hotel’s Payments AI route. Only performance percentages are sent. Always check
            the underlying figures.
          </p>
          <button
            disabled={busy}
            onClick={async () => {
              wait(true);
              say('');
              try {
                show(
                  await api(path + '/analysis', { method: 'POST', body: JSON.stringify(options) }),
                );
              } catch (e) {
                say(String(e));
              } finally {
                wait(false);
              }
            }}
          >
            <Sparkles />
            {busy ? 'Analysing…' : 'Analyse performance'}
          </button>
          {brief && (
            <div className="dr-brief">
              <strong>
                {brief.generated ? 'AI assessment' : 'Built-in assessment · AI unavailable'}
              </strong>
              <p>{brief.answer}</p>
            </div>
          )}
        </>
      )}
      {focus ? (
        <dialog
          className="ov-detail dr-dialog"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) choose(undefined);
          }}
        >
          <h2>
            <ShieldCheck size={20} />{' '}
            {'reasons' in focus ? 'Exception review' : 'Executive decision'}
          </h2>
          <p>
            {focus.number ?? focus.id.slice(-8)} · {focus.outlet} · {cash(focus.amount)}
          </p>
          {'reasons' in focus ? (
            <p>{focus.reasons.join(' · ')}</p>
          ) : (
            <>
              <p>
                {focus.creator} · {focus.purpose}
              </p>
              {focus.lines.map((l, i) => (
                <p key={i}>
                  {l.qty} × {l.name}
                </p>
              ))}
              <p>
                Approving an unplaced request sends it for fulfilment. Rejecting a released order
                flags a dispute.
              </p>
            </>
          )}
          <label>
            Decision
            <select value={action} onChange={(e) => act(e.target.value)}>
              {'reasons' in focus ? (
                ['Reviewed', 'Needs investigation', 'Resolved'].map((k) => (
                  <option key={k}>{k}</option>
                ))
              ) : (
                <>
                  <option value="confirm">Approve</option>
                  <option value="correct">Request correction</option>
                  <option value="reject">Reject</option>
                </>
              )}
            </select>
          </label>
          <label>
            Review note
            <ReasonField
              category="order"
              maxLength={400}
              value={note}
              onValueChange={(reasonText) => write(reasonText)}
              placeholder="Give a reason (5 characters minimum)"
            />
          </label>
          <p role="status">{message}</p>
          <div className="ov-row">
            <button disabled={busy} onClick={() => choose(undefined)}>
              Cancel
            </button>
            <button disabled={busy || note.trim().length < 5} onClick={() => void send()}>
              Confirm decision
            </button>
          </div>
        </dialog>
      ) : (
        <span role="status">{message}</span>
      )}
    </section>
  );
}

function DistributionPanel({ user, path }: { user: string; path: string }) {
  const q = useQuery({
    queryKey: [user, path],
    queryFn: () => api<DistributionRow[]>(path),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  return (
    <div className="dr-chart">
      <h3>Paystack distributions</h3>
      {q.data ? (
        <DistributionReport rows={q.data} />
      ) : (
        <p>{q.isError ? 'Could not load distributions. Check finance access.' : 'Loading…'}</p>
      )}
    </div>
  );
}
