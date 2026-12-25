import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Archive } from 'lucide-react';

type Person = { id: string; name: string };
type Change = {
  id: string;
  at: string;
  name: string;
  target: string;
  actor: string;
  toTest: boolean;
  reason: string;
};
type Sale = {
  id: string;
  number: string;
  record: string;
  placed: string;
  outlet: string;
  destination: string;
  tester: string;
  testerName: string;
  staff: string;
  gross: number;
  paid: number;
  due: number;
  discount: number;
  currency: string;
  status: string;
  batch: string | null;
  method: string;
  items: { name: string; qty: number; value: number }[] | null;
  payments: { method: string; amount: number; status: string }[] | null;
};
type Props = {
  view: 'history' | 'sales';
  api: <T>(path: string) => Promise<T>;
  actor: string;
  root: string;
  admin: boolean;
  property: string;
  focus: string;
  time: (s: string) => string;
  outlets: Person[];
  staff: Person[];
};
const statuses: Record<string, string> = {
  paid: 'Paid',
  due: 'Not paid',
  executive: 'Executive',
  inactive: 'Inactive',
};
export function TestActivity({
  view,
  api,
  actor,
  root,
  admin,
  property,
  focus,
  time,
  outlets,
  staff,
}: Props) {
  const history = view === 'history';
  const [filters, setFilters] = useState<Record<string, string>>(focus ? { tester: focus } : {});
  const [search, find] = useState('');
  const [state, setState] = useState('all');
  const [detail, open] = useState('');
  const path =
    root +
    (history ? '/conversions' : '/test-orders?' + new URLSearchParams({ ...filters, state }));
  const changes = useQuery({
    queryKey: [actor, path, 'history'],
    queryFn: () => api<Change[]>(path),
    enabled: history,
    gcTime: 0,
    retry: false,
  });
  const orders = useQuery({
    queryKey: [actor, path, 'sales'],
    queryFn: () => api<Sale[]>(path),
    enabled: !history,
    gcTime: 0,
    retry: false,
  });
  const q = history ? changes : orders;
  const rows = orders.data ?? [];
  const logs = (changes.data ?? []).filter((c) =>
    [c.name, c.actor, c.reason, c.toTest ? 'LIVE TEST' : 'regular staff']
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const field = (key: string) => ({
    value: filters[key] ?? '',
    onChange: (e: { target: { value: string } }) => {
      const next = { ...filters };
      if (e.target.value) next[key] = e.target.value;
      else delete next[key];
      setFilters(next);
      open('');
    },
  });
  const money = (v: number, currency = 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(v / 100);
  const selected = rows.find((r) => r.id === detail);
  const sums = (key: 'gross' | 'paid' | 'due') =>
    Array.from(new Set(rows.map((r) => r.currency)))
      .map((c) =>
        money(
          rows.reduce((v, r) => v + (r.currency === c ? r[key] : 0), 0),
          c,
        ),
      )
      .join(' · ');
  const name = staff.find((s) => s.id === filters.tester)?.name;
  return (
    <section className="ov-box test-activity">
      <div className="team-head">
        <h2>{history ? 'Conversion history' : 'LIVE TEST transactions'}</h2>
        <button onClick={() => q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      <p>
        {history
          ? 'Permanent record of account type changes.'
          : 'Orders placed during live testing stay here after an account returns to regular staff. Amounts include real sales. The end time is excluded.'}
      </p>
      <div className="ov-row">
        {history ? (
          <label>
            Search history
            <input
              value={search}
              onChange={(e) => find(e.target.value)}
              placeholder="Staff, administrator or reason"
            />
          </label>
        ) : (
          <>
            {filters.tester && (
              <button
                onClick={() => {
                  const next = { ...filters };
                  delete next.tester;
                  setFilters(next);
                }}
              >
                {name || 'Selected operator'} ×
              </button>
            )}
            <label>
              From
              <input type="datetime-local" {...field('from')} />
            </label>
            <label>
              Before
              <input type="datetime-local" {...field('until')} />
            </label>
            <label>
              Outlet
              <select {...field('outlet')}>
                <option value="">All outlets</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Payment status
              <select {...field('status')}>
                <option value="">All statuses</option>
                {Object.entries(statuses).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Records
              <select value={state} onChange={(e) => setState(e.target.value)}>
                <option value="all">All records</option>
                <option value="active">Active</option>
                <option value="archive">Archived</option>
              </select>
            </label>
            <label>
              Find order
              <input
                type="search"
                maxLength={80}
                placeholder="ID, staff or room"
                {...field('search')}
              />
            </label>
            <button
              onClick={() => {
                setFilters({});
                setState('all');
                open('');
              }}
            >
              Clear filters
            </button>
          </>
        )}
      </div>
      {q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : q.isLoading ? (
        <p>Loading records…</p>
      ) : history ? (
        <div className="ov-scroll">
          <table>
            <thead>
              <tr>
                {['When', 'Staff member', 'Changed to', 'Administrator', 'Reason'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((c) => (
                <tr key={c.id}>
                  <td>{time(c.at)}</td>
                  <td>{c.name}</td>
                  <td>{c.toTest ? 'LIVE TEST' : 'Regular staff'}</td>
                  <td>{c.actor}</td>
                  <td className="test-reason">{c.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logs.length && <p>No matching conversions.</p>}
        </div>
      ) : rows.length > 1000 ? (
        <p role="alert">Narrow the dates or filters to review up to 1,000 orders.</p>
      ) : !rows.length ? (
        <p>No matching test orders.</p>
      ) : (
        <>
          <div className="test-totals">
            {[
              ['Orders', rows.length],
              ['Gross value', sums('gross')],
              ['Collected', sums('paid')],
              ['Balance due', sums('due')],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          {admin && rows.some((r) => !r.batch) && (
            <a
              href={'/data/retire?' + new URLSearchParams({ ...filters, origin: 'test', property })}
            >
              <Archive size={16} /> Review active test orders for archiving
            </a>
          )}
          {selected && (
            <section className="ov-controls">
              <div className="team-head">
                <h3>
                  {selected.number} · {selected.destination}
                </h3>
                <button onClick={() => open('')}>Close details</button>
              </div>
              <p>
                Credited to {selected.staff || 'Guest'} · {selected.method.replaceAll('_', ' ')} ·
                Discount {money(selected.discount, selected.currency)}
              </p>
              {selected.items?.map((item, i) => (
                <p key={i}>
                  {item.qty} × {item.name} · {money(item.value, selected.currency)}
                </p>
              ))}
              {selected.payments?.map((pay, i) => (
                <p key={i}>
                  {pay.method} · {pay.status} · {money(pay.amount, selected.currency)}
                </p>
              ))}
            </section>
          )}
          <div className="ov-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    'Order / Record ID',
                    'Placed',
                    'Test operator',
                    'Outlet',
                    'Status',
                    'Gross',
                    'Paid',
                    'Due',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button onClick={() => open(r.id)}>{r.number}</button> {r.record}
                    </td>
                    <td>{time(r.placed)}</td>
                    <td>{r.testerName}</td>
                    <td>{r.outlet}</td>
                    <td>
                      {statuses[r.status]}
                      {r.batch ? ' · Archived' : ''}
                    </td>
                    {[r.gross, r.paid, r.due].map((v, i) => (
                      <td key={i}>{money(v, r.currency)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
