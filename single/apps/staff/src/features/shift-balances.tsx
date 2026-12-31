import { OrderTimes } from './order-times';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, ChartColumn, Clock, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { pos } from '../desktop/bridge.js';
import './shift-balances.css';
import { bounds, PeriodPicker, rangeTimes, type Selection } from '../desktop/report-period.js';

export const balancePages = [
  ['my-balances', 'My outstanding balances', Wallet, 'mine'],
  ['payment-verification', 'Verify late payments', BadgeCheck, 'verify'],
  ['balance-ranking', 'Staff balances due', Receipt, 'due'],
  ['sales-ranking', 'Staff sales ranking', ChartColumn, 'sales'],
] as const;
export function useBalanceRights(p: string, enabled = true) {
  const user = currentUser();
  return useQuery({
    queryKey: ['balance-rights', p, user?.id],
    queryFn: () =>
      api<{ zone: string; mine: boolean; verify: boolean; team: boolean }>(
        '/api/v1/staff/shift-balances/' + p + '/rights',
      ),
    enabled: !!p && !!user && !pos?.practice && enabled,
    retry: false,
    staleTime: 60000,
    gcTime: 0,
  }).data;
}
type Row = {
  id: string;
  name: string;
  number: string;
  outlet: string;
  method: string;
  staff: string | null;
  placed: string;
  end: string | null;
  revision: number;
  due: number;
  locked: boolean;
  sales: number;
  source?: string;
  remaining?: number;
  reason?: string;
};
type Rank = {
  name: string;
  staff: string;
  orders: number;
  due: number;
  locked: number;
  sales: number;
};
type Data = {
  rows: Row[];
  ranking: Rank[];
  currency: string;
  zone: string;
  now: string;
  tills: { id: string; outlet: string; name: string }[];
};
const method = (s: string) =>
  (
    ({ manual_pos: 'POS', manual_transfer: 'Bank transfer', cash_on_delivery: 'Cash' }) as Record<
      string,
      string
    >
  )[s] ?? s.replaceAll('_', ' ');

export function ShiftBalances({
  property,
  page,
  outlet = '',
}: {
  property: string;
  page: string;
  outlet?: string;
}) {
  const [, title, Icon, view] = balancePages.find(([id]) => id === page)!;
  const sales = view === 'sales',
    team = view === 'due' || sales,
    verify = view === 'verify';
  const [period, setPeriod] = useState<Selection>({ kind: 'month' });
  const rights = useBalanceRights(property);
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: rights?.zone ?? 'Africa/Lagos',
  }).format(new Date());
  const { start: from, end: to, error } = bounds(period, today);
  const [sort, sortBy] = useState('due');
  const [filter, filterBy] = useState('all');
  const [search, find] = useState(''),
    [selected, pick] = useState<string | null>(null),
    [review, open] = useState<Row | null>(null),
    [busy, wait] = useState(false),
    [message, tell] = useState('');
  const base = '/api/v1/staff/shift-balances/' + property;
  const query = new URLSearchParams({
    view,
    ...(period.kind === 'last_shift'
      ? { period: 'last_shift' }
      : sales
        ? { from, to, ...rangeTimes(period) }
        : {}),
    ...(outlet && { outlet }),
  });
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ['shift-balances', currentUser()?.id, base, query.toString()],
    queryFn: () => api<Data>(base + '?' + query),
    enabled: !sales || !error,
    refetchInterval: 30000,
    gcTime: 0,
    retry: false,
  });
  const data = q.data;
  const cash = (v: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: data?.currency ?? 'NGN' }).format(
      v / 100,
    );
  const stamp = (d: string) =>
    new Date(d).toLocaleString('en-GB', {
      timeZone: data?.zone,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const match = (s: string) => s.toLowerCase().includes(search.toLowerCase().trim());
  const rank = (data?.ranking ?? []).filter(
    (x) => match(x.name) && (sales || filter === 'all' || x.locked > 0),
  );
  const shares = (data?.rows ?? []).filter((x) =>
    team
      ? (x.staff ?? '') === selected
      : match([x.name, x.outlet, x.number, method(x.method)].join(' ')),
  );
  const grouped = new Map<string, Row>();
  if (verify)
    for (const share of shares) {
      const prev = grouped.get(share.id);
      if (prev) prev.due += share.due;
      else grouped.set(share.id, { ...share });
    }
  const bills = (
    verify
      ? [...grouped.values()].filter(
          (r) => filter === 'all' || (filter === 'ready' ? !r.reason : !!r.reason),
        )
      : shares
  ).sort((a, b) =>
    sort === 'old'
      ? a.placed.localeCompare(b.placed)
      : sort === 'new'
        ? b.placed.localeCompare(a.placed)
        : (b.remaining ?? b.due) - (a.remaining ?? a.due),
  );
  const validReview =
    review &&
    bills.some(
      (x) =>
        x.id === review.id &&
        x.revision === review.revision &&
        x.method === review.method &&
        x.remaining === review.remaining &&
        !x.reason,
    );
  const max = Math.max(1, ...rank.map((x) => (sales ? x.sales : x.due)));
  const sharesFor = (r: Row) => data?.rows.filter((x) => x.id === r.id) ?? [];
  const sums = (field: 'due' | 'locked' | 'sales') => cash(rank.reduce((n, x) => n + x[field], 0));
  async function settle(row: Row, fields: FormData) {
    if (busy || !validReview) return;
    wait(true);
    tell('');
    try {
      const payment = await api<{ number: string }>(base + '/verify', {
        method: 'POST',
        body: JSON.stringify({
          order: row.id,
          amount: row.remaining,
          method: row.method,
          revision: row.revision,
          requestId: crypto.randomUUID(),
          reference: String(fields.get('reference') ?? '').trim(),
          note: String(fields.get('note') ?? '').trim() || undefined,
          verified: fields.has('verified'),
          shift: fields.get('shift') || undefined,
        }),
      });
      open(null);
      tell(
        'Payment recorded for ' + payment.number + '. The shift report will refresh automatically.',
      );
      await client.invalidateQueries();
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Check the balance and reference before trying again.');
    } finally {
      wait(false);
    }
  }
  return (
    <main className="shift-bal" aria-label={title}>
      <header>
        <h1>
          <Icon />
          {title}
        </h1>
        <button onClick={() => void q.refetch()} disabled={q.isFetching || busy}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>
      <p>
        {sales
          ? 'Ranked by credited sales after bill credits. Executive orders and cancellations are excluded. Split portions follow their assigned staff.'
          : verify
            ? 'Only ended shifts appear here. Check the original payment evidence before recording the full remaining bill.'
            : team
              ? 'Highest balance first. Open a staff record to see the orders behind the total.'
              : 'Your unpaid orders across shifts. Ask Accounts or a manager to verify any payment after shift end.'}
      </p>
      <div className="sb-filters">
        {!sales && (
          <label>
            Order period
            <select
              value={period.kind === 'last_shift' ? 'last_shift' : 'all'}
              onChange={(e) => {
                setPeriod({ kind: e.target.value === 'last_shift' ? 'last_shift' : 'all' });
                pick(null);
                open(null);
              }}
            >
              <option value="all">All shifts</option>
              <option value="last_shift">My Last Shift</option>
            </select>
          </label>
        )}
        {sales ? (
          <PeriodPicker
            times
            label="Staff sales"
            value={period}
            today={today}
            options={['last_shift', 'today', 'day', 'week', 'month', 'quarter', 'year', 'range']}
            change={(v) => {
              setPeriod(v);
              pick(null);
            }}
          />
        ) : team || verify ? (
          <label>
            Show
            <select
              value={filter}
              onChange={(e) => {
                filterBy(e.target.value);
                pick(null);
                open(null);
              }}
            >
              <option value="all">All balances</option>
              {team ? (
                <option value="late">Staff with overdue orders</option>
              ) : (
                <>
                  <option value="ready">Ready to verify</option>
                  <option value="blocked">Needs attention</option>
                </>
              )}
            </select>
          </label>
        ) : null}
        {!team && (
          <label>
            Sort by
            <select value={sort} onChange={(e) => sortBy(e.target.value)}>
              <option value="due">Highest balance</option>
              <option value="old">Oldest order</option>
              <option value="new">Newest order</option>
            </select>
          </label>
        )}
        <label>
          Find
          <input
            type="search"
            placeholder={team ? 'Staff name' : 'Order, outlet or method'}
            value={search}
            onChange={(e) => {
              find(e.target.value);
              open(null);
              pick(null);
            }}
          />
        </label>
        {data && (
          <small>
            {sales && (
              <>
                {from} {period.fromTime} – {to} {period.untilTime}
                <br />
              </>
            )}
            Updated {stamp(data.now)} · {data.zone}
          </small>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {sales && error ? (
        <p role="alert">{error}</p>
      ) : q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : !data ? (
        <p>Loading balances…</p>
      ) : (
        <>
          <div className="sb-stats">
            <div>
              {team ? 'Staff and unassigned groups' : 'Distinct orders'}
              <strong>{team ? rank.length : new Set(bills.map((t) => t.id)).size}</strong>
            </div>
            <div>
              {sales ? 'Credited sales' : verify ? 'Ready to verify' : 'Due after shift end'}
              <strong>
                {team
                  ? sums(sales ? 'sales' : 'locked')
                  : verify
                    ? bills.filter((r) => !r.reason).length
                    : cash(shares.reduce((n, x) => n + (x.locked ? x.due : 0), 0))}
              </strong>
            </div>
            <div>
              Balance due
              <strong>
                {team ? sums('due') : cash(bills.reduce((n, x) => n + (x.remaining ?? x.due), 0))}
              </strong>
            </div>
          </div>
          {team && (
            <div className="sb-table">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Staff</th>
                    <th>Orders</th>
                    <th>{sales ? 'Sales' : 'After shift end'}</th>
                    <th>Balance due</th>
                  </tr>
                </thead>
                <tbody>
                  {rank.map((x) => (
                    <tr key={x.staff} data-active={x.staff === selected}>
                      <td>{data.ranking.indexOf(x) + 1}</td>
                      <td>
                        <button
                          aria-expanded={selected === x.staff}
                          onClick={() => pick(selected === x.staff ? null : x.staff)}
                        >
                          {x.name}
                        </button>
                        <span className="sb-bar">
                          <span style={{ width: (100 * (sales ? x.sales : x.due)) / max + '%' }} />
                        </span>
                      </td>
                      <td>{x.orders}</td>
                      <td>{cash(sales ? x.sales : x.locked)}</td>
                      <td>{cash(x.due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rank.length && <p>No matching records.</p>}
            </div>
          )}
          {verify && review && !validReview && (
            <p role="alert">This bill has changed. Review the latest details before verifying.</p>
          )}
          {verify && review && validReview && (
            <form
              className="sb-review"
              key={review.id}
              onSubmit={(e) => {
                e.preventDefault();
                void settle(review, new FormData(e.currentTarget));
              }}
            >
              <h2>
                Verify {review.number} · {cash(review.remaining!)}
              </h2>
              <p>
                {method(review.method)} · This payment covers the entire remaining bill, including
                any other split portions.
              </p>
              <div className="sb-portions">
                {sharesFor(review).map((s, i) => (
                  <div key={i}>
                    {s.outlet} · {s.name} <strong>{cash(s.due)}</strong>
                  </div>
                ))}
              </div>
              <label>
                Receipt or transfer reference
                <input
                  name="reference"
                  required
                  minLength={4}
                  maxLength={80}
                  autoComplete="off"
                  aria-describedby="sb-ref-help"
                  onInput={(e) => {
                    const input = e.currentTarget;
                    const value = input.value.trim().toUpperCase();
                    input.setCustomValidity(
                      !value ||
                        (/^[A-Z0-9][A-Z0-9.|/_-]{3,79}$/.test(value) &&
                          !/^\d{13,19}$/.test(value) &&
                          !value.includes('//'))
                        ? ''
                        : 'Use the unique receipt or transfer ID without spaces. Put comments in Verification note. Never enter a card number.',
                    );
                  }}
                />
              </label>
              <label>
                Verification note (optional)
                <input
                  name="note"
                  maxLength={200}
                  autoComplete="off"
                  placeholder="Matched record in book"
                />
              </label>
              <p id="sb-ref-help">
                Use the unique POS slip, transfer or cash receipt ID (4–80 characters, no spaces).
                Never enter a card number.
              </p>
              {review.method === 'cash_on_delivery' && (
                <label>
                  Receiving till
                  <select name="shift" required defaultValue="">
                    <option value="">Choose open till</option>
                    {data.tills
                      .filter((t) => t.outlet === review.source)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                <input type="checkbox" name="verified" required /> I verified the amount, payment
                method and original evidence.
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  open(null);
                  tell('');
                }}
              >
                Back
              </button>
              <button className="sb-verify" disabled={busy}>
                Confirm verified payment
              </button>
            </form>
          )}
          {(!team || selected !== null) && (
            <>
              <h2>{team ? rank.find((t) => t.staff === selected)?.name : 'Order details'}</h2>
              <div className="sb-table">
                <table>
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Outlet</th>
                      <th>Shift end</th>
                      {sales && <th>Sales</th>}
                      <th>Balance due</th>
                      {verify && <th>Review</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {bills.map((r, i) => (
                      <tr key={r.id + i}>
                        <td>
                          <strong>{r.number}</strong>
                          <small>
                            <OrderTimes order={{ ...r, placedAt: r.placed }} zone={data?.zone} />{' '}
                            {method(r.method)}
                          </small>
                        </td>
                        <td>
                          {(verify ? sharesFor(r) : [r]).map((s, index) => (
                            <div key={index}>
                              {s.outlet}
                              <small>
                                {s.name}
                                {verify && sharesFor(r).length > 1 ? ' · ' + cash(s.due) : ''}
                              </small>
                            </div>
                          ))}
                        </td>
                        <td>
                          {r.end ? stamp(r.end) : 'Unassigned'}
                          {r.locked && (
                            <small className="sb-late">
                              <Clock size={12} /> Verification required
                            </small>
                          )}
                        </td>
                        {sales && <td>{cash(r.sales)}</td>}
                        <td>{cash(r.remaining ?? r.due)}</td>
                        {verify && (
                          <td>
                            {r.reason || (
                              <button
                                className="sb-verify"
                                disabled={busy}
                                onClick={() => {
                                  tell('');
                                  open(r);
                                  requestAnimationFrame(() =>
                                    document
                                      .querySelector<HTMLElement>('.sb-review input')
                                      ?.focus(),
                                  );
                                }}
                              >
                                Verify
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!bills.length && <p>No matching orders.</p>}
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
