import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock3, Mail, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import './shift-reports.css';
type Person = { name: string; id: string };
type Policy = { employee: boolean; recipients: string[]; revision: number };
type History = {
  count: number;
  team: Person[];
  settings?: Policy;
  people?: Person[];
  timeZone: string;
  rows: {
    id: string;
    user: Person;
    role: string;
    startsAt: string;
    endsAt: string;
    outlet?: { nameI18n: { en: string } };
    extensions: { status: string }[];
  }[];
};
type Detail = {
  operator: string;
  property: string;
  issued: string;
  starts: string;
  ends: string;
  currency: string;
  totals: Record<string, number>;
  bills: {
    number: string;
    at: string;
    status: string;
    amount: number;
    due: number;
    outlet: string;
  }[];
  items: { name: string; qty: number; amount: number; executive: boolean }[];
  receipts: { number: string; at: string; amount: number; method: string }[];
  deliveries: { name: string; state: string }[];
};
const labels: Record<string, string> = {
  orders: 'Orders',
  cancelled: 'Cancelled',
  sales: 'Sales',
  net: 'Net collected',
  outstanding: 'Balance due',
  cash: 'Cash',
  terminal: 'POS',
  transfer: 'Transfer',
  online: 'Online',
  room: 'Room charge',
  payout: 'Cash out',
  refunded: 'Refunded',
  credits: 'Credits',
  service: 'Service',
  vat: 'VAT',
  covered: 'Internal · covered',
  review: 'Internal · review',
  disputed: 'Internal · disputed',
  waste: 'Waste',
};
function Grid({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  return rows.length ? (
    <div className="shift-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No records for this period.</p>
  );
}
export function ShiftReports({ property }: { property: string }) {
  const path = '/api/v1/staff/oversight/' + property + '/shift-reports',
    staff = currentUser()!.id;
  const [id, pick] = useState(''),
    [page, turn] = useState(1),
    [params, search] = useState(''),
    [tab, show] = useState('Summary');
  const [draft, edit] = useState<Policy>(),
    [busy, lock] = useState(false),
    [notice, tell] = useState('');
  const history = useQuery({
    queryKey: ['shift-reports', property, staff, params, page],
    queryFn: () => api<History>(path + '?page=' + page + '&' + params),
    refetchInterval: 60000,
  });
  const report = useQuery({
    queryKey: ['shift-report', property, staff, id],
    queryFn: () => api<Detail>(path + '/' + id),
    enabled: !!id,
    retry: false,
  });
  const h = history.data,
    d = report.data,
    policy = draft ?? h?.settings;
  const format = (x: string | number) =>
    new Date(x).toLocaleString('en-GB', {
      timeZone: h?.timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const money = (n: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: d?.currency ?? 'NGN' }).format(
      n / 100,
    );
  async function save() {
    lock(true);
    tell('');
    try {
      await api(path, { method: 'PUT', body: JSON.stringify(draft) });
      await history.refetch();
      edit(undefined);
      tell('Delivery settings saved.');
    } catch (e) {
      tell(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="shift-reports">
      <header>
        <Clock3 />
        <h1>Shift reports</h1>
        <button
          onClick={() => {
            void history.refetch();
            if (id) void report.refetch();
          }}
        >
          <RefreshCw size={16} /> Refresh
        </button>
      </header>
      <p>
        Reports close one hour after the actual end of each shift. Dates use{' '}
        {h?.timeZone ?? 'hotel time'}. Orders and collections are attributed separately.
      </p>
      {h?.settings && policy && (
        <details>
          <summary>
            <Mail size={16} /> Email delivery
          </summary>
          <p>
            Property administrators can select recipients. Each person needs an active, verified
            report email address. Director email and staff performance privileges apply. Only future
            reports will be sent.
          </p>
          <label>
            <input
              type="checkbox"
              checked={policy.employee}
              onChange={(e) => edit({ ...policy, employee: e.target.checked })}
            />{' '}
            Email each employee their own shift summary
          </label>
          <h3>Send copies within assigned outlets</h3>
          <div className="shift-values">
            {h.people?.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  checked={policy.recipients.includes(a.id)}
                  onChange={(e) =>
                    edit({
                      ...policy,
                      recipients: e.target.checked
                        ? [...policy.recipients, a.id]
                        : policy.recipients.filter((x) => x !== a.id),
                    })
                  }
                />
                {a.name}
              </label>
            ))}
          </div>
          <button disabled={busy || !draft} onClick={() => void save()}>
            Save email settings
          </button>{' '}
          <span role="status">{notice}</span>
        </details>
      )}
      <section hidden={!!id}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams();
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) q.set(k, String(v));
            });
            turn(1);
            search(q.toString());
          }}
        >
          <label>
            Employee
            <select name="employee">
              <option value="">All permitted staff</option>
              {h?.team.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Starts from
            <input type="date" name="from" />
          </label>
          <label>
            Through
            <input type="date" name="to" />
          </label>
          <button>Apply filters</button>
          <button
            type="reset"
            onClick={() => {
              turn(1);
              search('');
            }}
          >
            Reset
          </button>
        </form>
        {history.isError ? (
          <p role="alert">{String(history.error)}</p>
        ) : !h ? (
          <p>Loading shifts…</p>
        ) : (
          <>
            <Grid
              columns={['Employee', 'Outlet', 'Shift start', 'Shift end', 'Report']}
              rows={h.rows.map((r) => {
                const due = Date.parse(r.endsAt) + 3600000;
                return [
                  <>
                    <strong>{r.user.name}</strong>
                    <small>{r.role}</small>
                  </>,
                  r.outlet?.nameI18n.en ?? 'All outlets',
                  format(r.startsAt),
                  <>
                    {format(r.endsAt)}
                    <small>
                      {r.extensions.some((a) => a.status === 'approved') ? 'Extended' : ''}
                    </small>
                  </>,
                  due <= Date.now() ? (
                    <button
                      onClick={() => {
                        pick(r.id);
                        show('Summary');
                      }}
                    >
                      View report
                    </button>
                  ) : (
                    <>Available {format(due)}</>
                  ),
                ];
              })}
            />
            <footer>
              {h.count} shifts · Page {page} of {Math.max(1, Math.ceil(h.count / 30))}
              <button
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => turn(page - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next page"
                disabled={page * 30 >= h.count}
                onClick={() => turn(page + 1)}
              >
                <ChevronRight />
              </button>
            </footer>
          </>
        )}
      </section>
      {id && (
        <section>
          <button onClick={() => pick('')}>
            <ChevronLeft size={16} />
            Shift history
          </button>
          {report.isError ? (
            <p role="alert">{String(report.error)}</p>
          ) : !d ? (
            <p>Preparing report…</p>
          ) : (
            <>
              <h2>
                {d.operator} · {format(d.starts)} — {format(d.ends)}
              </h2>
              <p>
                {d.property} · Generated {format(d.issued)} · Report ID {id}
              </p>
              <nav>
                {['Summary', 'Orders', 'Items', 'Collections'].map((t) => (
                  <button key={t} aria-pressed={tab === t} onClick={() => show(t)}>
                    {t}
                  </button>
                ))}
              </nav>
              {tab === 'Summary' && (
                <>
                  <div className="shift-values">
                    {Object.entries(labels).map(([key, label]) => (
                      <article key={key}>
                        {label}
                        <strong>
                          {['orders', 'cancelled'].includes(key)
                            ? d.totals[key]
                            : money(d.totals[key] ?? 0)}
                        </strong>
                      </article>
                    ))}
                  </div>
                  {!!d.deliveries.length && (
                    <Grid
                      columns={['Email recipient', 'Delivery']}
                      rows={d.deliveries.map((r) => [r.name, r.state])}
                    />
                  )}
                </>
              )}
              {tab === 'Orders' && (
                <Grid
                  columns={['Order', 'Outlet', 'Placed', 'Status', 'Amount', 'Due']}
                  rows={d.bills.map((b) => [
                    b.number,
                    b.outlet,
                    format(b.at),
                    b.status,
                    money(b.amount),
                    money(b.due),
                  ])}
                />
              )}
              {tab === 'Collections' && (
                <Grid
                  columns={['Order', 'Time', 'Method', 'Amount']}
                  rows={d.receipts.map((b) => [b.number, format(b.at), b.method, money(b.amount)])}
                />
              )}
              {tab === 'Items' && (
                <Grid
                  columns={['Item', 'Type', 'Qty', 'Value']}
                  rows={d.items.map((b) => [
                    b.name,
                    b.executive ? 'Executive' : 'Sale',
                    b.qty,
                    money(b.amount),
                  ])}
                />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
