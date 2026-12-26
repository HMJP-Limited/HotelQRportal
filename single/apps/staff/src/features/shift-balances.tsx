import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, ChartColumn, Clock, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { pos } from '../desktop/bridge.js';
import './shift-balances.css';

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
      api<{ verify: boolean; team: boolean }>('/api/v1/staff/shift-balances/' + p + '/rights'),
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
const date = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Lagos' }).format(d);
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
  const [period, setPeriod] = useState({
    from: date(new Date(Date.now() - 6 * 86400000)),
    to: date(new Date()),
  });
  const [search, find] = useState(''),
    [selected, pick] = useState<string | null>(null),
    [review, open] = useState<Row | null>(null),
    [busy, wait] = useState(false),
    [message, tell] = useState('');
  const base = '/api/v1/staff/shift-balances/' + property;
  const query = new URLSearchParams({ view, ...(sales ? period : {}), ...(outlet && { outlet }) });
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ['shift-balances', currentUser()?.id, base, query.toString()],
    queryFn: () => api<Data>(base + '?' + query),
    enabled: !sales || !!(period.from && period.to && period.to >= period.from),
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
  const rank = (data?.ranking ?? []).filter((x) => match(x.name));
  const shares = (data?.rows ?? []).filter((x) =>
    team
      ? (x.staff ?? '') === selected
      : match([x.name, x.outlet, x.number, method(x.method)].join(' ')),
  );
  const bills = verify ? [...new Map(shares.map((r) => [r.id, r])).values()] : shares;
  const sums = (field: 'due' | 'locked' | 'sales') => cash(rank.reduce((n, x) => n + x[field], 0));
  async function settle(row: Row, fields: FormData) {
    if (busy) return;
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
        {sales &&
          (['from', 'to'] as const).map((k) => (
            <label key={k}>
              {k === 'from' ? 'From' : 'Through'}
              <input
                type="date"
                value={period[k]}
                onChange={(e) => {
                  setPeriod({ ...period, [k]: e.target.value });
                  pick(null);
                }}
              />
            </label>
          ))}
        <label>
          Find
          <input
            type="search"
            placeholder={team ? 'Staff name' : 'Order, outlet or method'}
            value={search}
            onChange={(e) => {
              find(e.target.value);
              pick(null);
            }}
          />
        </label>
        {data && (
          <small>
            Updated {stamp(data.now)} · {data.zone}
          </small>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {sales && (!period.from || !period.to || period.to < period.from) ? (
        <p>Choose a valid date range.</p>
      ) : q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : !data ? (
        <p>Loading balances…</p>
      ) : (
        <>
          <div className="sb-stats">
            <div>
              {team ? 'Staff and unassigned groups' : 'Distinct orders'}
              <strong>{team ? rank.length : new Set(shares.map((t) => t.id)).size}</strong>
            </div>
            <div>
              {sales ? 'Sales' : 'Ended shifts'}
              <strong>
                {team
                  ? sums(sales ? 'sales' : 'locked')
                  : cash(shares.reduce((n, x) => n + (x.locked ? x.due : 0), 0))}
              </strong>
            </div>
            <div>
              Balance due
              <strong>{team ? sums('due') : cash(shares.reduce((n, x) => n + x.due, 0))}</strong>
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
          {verify && review && (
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
                            {stamp(r.placed)} · {method(r.method)}
                          </small>
                        </td>
                        <td>
                          {r.outlet}
                          <small>{r.name}</small>
                        </td>
                        <td>
                          {r.end ? stamp(r.end) : 'Unassigned'}
                          {r.locked && (
                            <small>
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
