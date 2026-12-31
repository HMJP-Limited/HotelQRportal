import { requireSync } from './terminal-health.js';
import { StaffShifts } from './staff-shifts.js';
import { canSee } from '../lib/portal-policy.js';
import { pos } from '../desktop/bridge.js';
import {
  rollPaper,
  documentPdf,
  summaryPrintReference,
  stamp,
  type Report,
} from '../desktop/summary-document.js';
import { browserDocument } from './assisted-orders/order-document.js';
import { DailyLink } from '../workspaces/daily-review.js';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Clock3,
  Mail,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  CalendarDays,
  Wallet,
  Receipt,
  ClipboardList,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import './oversight.css';
import './shift-reports.css';
import { shiftRows, type ShiftCell } from './shift-table.js';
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
    firstRun?: string;
    lastRun?: string;
    outstanding?: number;
    role: string;
    startsAt: string;
    endsAt: string;
    outlet?: { nameI18n: { en: string } };
    extensions: { status: string }[];
  }[];
};
type Detail = Pick<Report, 'totals' | 'items' | 'zone' | 'outlet' | 'paper' | 'outletId'> & {
  ended: boolean;
  canPrint?: boolean;
  canVerify: boolean;
  version: string;
  verified: { at: string; name: string } | null;
  completion?: { completed: number; remaining: number; checked: string } | null;
  operator: string;
  property: string;
  live: boolean;
  firstRun: string | null;
  lastRun: string | null;
  issued: string;
  starts: string;
  ends: string;
  currency: string;
  totals: Report['totals'] & Record<string, number>;
  parties?: { number: string; sellers: string[]; collectors: string[] }[];
  bills: {
    paidAt?: string | null;
    postedAt?: string | null;
    clockState?: string;
    number: string;
    at: string;
    status: string;
    amount: number;
    due: number;
    method?: string;
    dailyNumber?: string;
    destination?: string;
    outlet: string;
  }[];

  receipts: { number: string; at: string; amount: number; method: string }[];
  losses?: {
    at: string;
    outlet: string;
    name: string;
    sku: string;
    unit: string;
    quantity: number;
    reason: string;
    actor: string;
    deducted: boolean;
  }[];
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
const breakdowns = [
  {
    title: 'Payment methods',
    icon: Wallet,
    keys: ['cash', 'terminal', 'transfer', 'online', 'room'],
  },
  {
    title: 'Adjustments and tax',
    icon: Receipt,
    keys: ['payout', 'refunded', 'credits', 'service', 'vat'],
  },
  {
    title: 'Exceptions and internal use',
    icon: ClipboardList,
    keys: ['cancelled', 'covered', 'review', 'disputed', 'waste'],
  },
];

function ShiftPrint({
  d,
  id,
  path,
  refresh,
}: {
  d: Detail;
  id: string;
  path: string;
  refresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false),
    [message, tell] = useState('');
  const user = currentUser()!.id;
  async function issue(action: 'verify' | 'full' | 'main' | 'pos' | 'pdf') {
    if (busy) return;
    if (
      action === 'verify' &&
      !window.confirm(
        'I independently checked the shift orders, collections and outstanding balances against the supporting records. Record my verification?',
      )
    )
      return;
    setBusy(true);
    tell('');
    try {
      const url = path + '/' + encodeURIComponent(id);
      if (action === 'verify') {
        await requireSync(user);
        await api(url + '/verify', {
          method: 'POST',
          body: JSON.stringify({ confirmed: true, version: d.version }),
        });
        await refresh();
        tell('Verification recorded.');
        return;
      }
      const current = await api<Detail>(url + '?live=1');
      if (current.canPrint === false) throw new Error('Team print permission required.');
      if (!current.version || current.version !== d.version || current.ended !== d.ended) {
        await refresh();
        throw new Error('Shift changed. Review the refreshed figures before printing.');
      }
      const variant = action === 'main' || action === 'pos' ? 'main' : 'full';
      const paper = action === 'pos' ? rollPaper(current.paper) : 'a4';
      const doc: Report = {
        ...current,
        kind: 'X',
        id,
        scope: 'staff_shift',
        timed: true,
        from: current.starts,
        to: current.ends,
        title:
          (current.ended ? 'Closing' : 'Live') +
          ' shift ' +
          (variant === 'full' ? 'report' : 'summary'),
        verification: current.verified
          ? current.verified.name + ' · ' + stamp(current.verified.at, current.zone)
          : current.ended
            ? 'Awaiting independent verification'
            : 'Shift in progress',
      };
      const bytes = await documentPdf(doc, variant, paper, action !== 'pdf');
      const file = 'Shift-' + id + '-' + variant;
      if (!pos)
        tell(
          browserDocument(
            new Blob([bytes], { type: 'application/pdf' }),
            file + '.pdf',
            action !== 'pdf',
          ),
        );
      else if (action === 'pdf') tell(await pos.saveSummary(bytes, 'pdf', user, file));
      else if (!doc.outletId) throw new Error('No active outlet printer. Save the A4 PDF instead.');
      else
        tell(
          (await pos.print(
            bytes,
            await summaryPrintReference(
              'Shift-' + id + '-' + current.version.slice(0, 16),
              doc.from,
              variant,
            ),
            doc.outletId,
            user,
            undefined,
            doc.zone,
            { kind: 'summary', a4: paper === 'a4' },
          )) ?? 'Check the printer.',
        );
    } catch (e) {
      tell(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Print shift report">
      <p>
        {d.verified
          ? 'Verified by ' + d.verified.name + ' · ' + stamp(d.verified.at, d.zone)
          : d.ended
            ? 'Closing shift · Awaiting independent verification'
            : 'Live shift · Verification opens after shift end'}
      </p>
      <div className="ov-row">
        {d.canVerify && !d.verified && (
          <button disabled={busy} onClick={() => void issue('verify')}>
            Verify closing shift
          </button>
        )}
        {d.canPrint === false ? (
          <small>Team print permission required</small>
        ) : (
          <>
            <button disabled={busy} onClick={() => void issue('full')}>
              Full report · A4
            </button>
            <button disabled={busy} onClick={() => void issue('main')}>
              Summary · A4
            </button>
            <button disabled={busy} onClick={() => void issue('pos')}>
              Summary · POS
            </button>
            <button disabled={busy} onClick={() => void issue('pdf')}>
              Save full PDF
            </button>
          </>
        )}
      </div>
      <div role="status">{message}</div>
    </section>
  );
}
function SettlementSummary({ d, money }: { d: Detail; money: (v: number) => string }) {
  const amounts = new Map<string, { covered: number; receipts: number }>();
  function row(number: string) {
    const value = amounts.get(number) ?? { covered: 0, receipts: 0 };
    amounts.set(number, value);
    return value;
  }
  for (const bill of d.bills) {
    if (bill.method !== 'owner_internal' && !bill.status.startsWith('Internal ·'))
      row(bill.number).covered += bill.amount - bill.due;
  }
  for (const receipt of d.receipts) row(receipt.number).receipts += receipt.amount;
  const differences = [...amounts].filter(([, v]) => v.covered !== v.receipts);
  const outstanding = d.totals.outstanding ?? 0;
  const covered = (d.totals.sales ?? 0) - outstanding;
  const net = d.totals.net ?? 0;
  const diff = net - covered;
  const due = d.bills.filter((b) => b.due > 0);
  const parties = new Map(d.parties?.map((entry) => [entry.number, entry]));
  const sales = d.totals.sales ?? 0;
  const cancelled = d.totals.cancelled ?? 0;
  const mismatched =
    due.reduce((n, b) => n + b.due, 0) !== outstanding ||
    [...amounts.values()].reduce((n, v) => n + v.covered, 0) !== covered;
  return (
    <section className="shift-settlement" aria-label="Shift reconciliation">
      <article>
        <h3>
          <Wallet size={18} />
          Sales and collections
        </h3>
        <strong>
          {money(Math.abs(net - sales))}{' '}
          {net === sales ? 'difference' : net > sales ? 'above sales' : 'below sales'}
        </strong>
        <p>
          Sales follow the staff credited for each order. Collections follow who took payment and
          when.
        </p>
        <dl>
          <div>
            <dt>Credited sales</dt>
            <dd>{money(sales)}</dd>
          </div>
          <div>
            <dt>Less unpaid</dt>
            <dd>{money(outstanding)}</dd>
          </div>
          <div>
            <dt>Covered here</dt>
            <dd>{money(covered)}</dd>
          </div>
          <div>
            <dt>{diff >= 0 ? 'Extra collections' : 'Covered outside these collections'}</dt>
            <dd>{money(Math.abs(diff))}</dd>
          </div>
          <div>
            <dt>Net collected</dt>
            <dd>{money(net)}</dd>
          </div>
        </dl>
        {!!differences.length && (
          <details open={differences.length <= 4}>
            <summary>Explain by order ({differences.length})</summary>
            <ul>
              {differences.map(([number, v]) => {
                const people = parties.get(number);
                const extra = v.receipts > v.covered;
                const names = extra ? people?.sellers : people?.collectors;
                return (
                  <li key={number}>
                    <b>
                      {number} · {money(Math.abs(v.receipts - v.covered))}
                    </b>
                    <span>
                      {extra
                        ? 'Collected above credited coverage'
                        : 'Covered outside this employee’s receipts'}
                      {names?.length
                        ? ' · ' + (extra ? 'Sales credit to ' : 'Collected by ') + names.join(', ')
                        : ''}
                    </span>
                    <small>
                      Covered {money(v.covered)} · Collected here {money(v.receipts)}
                    </small>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </article>
      <article>
        <h3>
          <ClipboardList size={18} />
          {mismatched
            ? 'Check balance details'
            : outstanding
              ? 'Why this shift is open'
              : d.live
                ? 'Customer balances so far'
                : 'Why this shift is balanced'}
        </h3>
        <strong>{money(outstanding)} due</strong>
        <p>
          {money(sales)} sales − {money(covered)} covered = {money(outstanding)} due.
        </p>
        {mismatched ? (
          <p role="alert">
            The order breakdown differs from this summary. Refresh and review the report before
            closing.
          </p>
        ) : due.length ? (
          <>
            <p>
              {due.length} {due.length === 1 ? 'order still has' : 'orders still have'} an unpaid
              balance. Collections on other orders do not clear it.
            </p>
            <ul>
              {due.map((b) => (
                <li key={b.number}>
                  <b>
                    {b.number} · {money(b.due)}
                  </b>
                  <span>{b.outlet}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            {sales
              ? 'All credited customer sales are covered, including payments taken by other staff.'
              : 'There are no outstanding customer sales in this report.'}
          </p>
        )}
        {!d.live &&
          !outstanding &&
          (d.completion ? (
            <p>
              Automatically completed after balance · {d.completion.completed}{' '}
              {d.completion.remaining > 0 && (
                <strong> · {d.completion.remaining} awaiting clearance</strong>
              )}
            </p>
          ) : (
            <p>Eligible paid orders will complete on the next shift check.</p>
          ))}
        {!!cancelled && <p>Cancelled or voided entries excluded from sales · {cancelled}</p>}
        {!!d.totals.review && (
          <p>
            Internal orders under review · {money(d.totals.review)}. Tracked separately from
            customer balances.
          </p>
        )}
        <small>
          This status checks customer bills only. Cash counts and bank settlements have separate
          checks.
        </small>
      </article>
    </section>
  );
}

function ReportTable({
  tab,
  d,
  format,
  money,
}: {
  tab: string;
  d: Detail;
  format: (s: string) => string;
  money: (n: number) => string;
}) {
  const orders = tab === 'Orders' || tab === 'Not Paid';
  const columns = orders
    ? ['Order', 'Outlet', 'Order time', 'Paid time', 'Status', 'Amount', 'Due']
    : tab === 'Items'
      ? ['Item', 'Type', 'Qty', 'Value']
      : ['Order', 'Time', 'Method', 'Amount'];
  const [query, setQuery] = useState('');
  const [sort, change] = useState({
    column: tab === 'Not Paid' ? 5 : orders ? 2 : tab === 'Items' ? 0 : 1,
    desc: tab === 'Not Paid',
  });
  type Row = { cells: ShiftCell[]; search?: string; due?: number };
  const rows: Row[] = orders
    ? d.bills
        .filter((b) => tab !== 'Not Paid' || b.due > 0)
        .map((b) => ({
          cells: [
            b.number + (b.dailyNumber ? ' · ' + b.dailyNumber : ''),
            b.outlet,
            Date.parse(b.at),
            b.paidAt
              ? (b.clockState === 'Partial' ? 'Partial · ' : '') + format(b.paidAt)
              : b.postedAt
                ? 'Room posting · ' + format(b.postedAt)
                : b.clockState === 'Paid'
                  ? 'Unavailable'
                  : (b.clockState ?? 'Unavailable'),
            b.status +
              (b.due > 0
                ? b.amount > b.due
                  ? ' · Part paid'
                  : ' · Not Paid'
                : b.amount > 0 && !b.status.startsWith('Internal')
                  ? ' · Paid'
                  : ''),
            b.amount / 100,
            b.due / 100,
          ],
          search: [
            format(b.at),
            b.method,
            b.dailyNumber,
            b.destination,
            b.due > 0 ? 'Not Paid outstanding' + (b.amount > b.due ? ' partial' : '') : '',
            money(b.amount),
            money(b.due),
          ].join(' '),
          due: b.due,
        }))
    : tab === 'Items'
      ? d.items.map((b) => ({
          cells: [b.name, b.executive ? 'Executive' : 'Sale', b.qty, b.amount / 100],
          search: money(b.amount),
        }))
      : d.receipts.map((b) => ({
          cells: [b.number, Date.parse(b.at), b.method, b.amount / 100],
          search: format(b.at) + ' ' + money(b.amount),
        }));
  const matches = shiftRows(rows, query, sort.column, sort.desc);
  return (
    <>
      <div className="ov-row ov-controls shift-search">
        <input
          type="search"
          aria-label={'Search ' + tab}
          value={query}
          placeholder={
            orders
              ? 'Search order, outlet, status or amount'
              : tab === 'Items'
                ? 'Search item, type, quantity or value'
                : 'Search order, time, method or amount'
          }
          onChange={(e) => setQuery(e.target.value)}
        />
        <span role="status">
          {matches.length} of {rows.length}
          {orders && (
            <>
              {' '}
              · Balance due{' '}
              <strong>{money(matches.reduce((sum, r) => sum + (r.due ?? 0), 0))}</strong>
            </>
          )}
        </span>
        {query && (
          <button type="button" onClick={() => setQuery('')}>
            Clear
          </button>
        )}
      </div>
      <Grid
        columns={columns}
        sort={sort}
        toggle={(column) =>
          change({
            column,
            desc:
              column === sort.column
                ? !sort.desc
                : ['Due', 'Amount', 'Value', 'Qty'].includes(columns[column]!),
          })
        }
        empty={
          query
            ? 'No matches. Try another search.'
            : tab === 'Not Paid'
              ? 'No outstanding orders for this shift.'
              : undefined
        }
        rows={matches.map((r) =>
          r.cells.map((v, i) =>
            typeof v === 'string' || columns[i] === 'Qty' ? (
              v
            ) : ['Time', 'Order time'].includes(columns[i]!) ? (
              format(new Date(v).toISOString())
            ) : columns[i] === 'Due' && v > 0 ? (
              <strong>{money(Math.round(v * 100))}</strong>
            ) : (
              money(Math.round(v * 100))
            ),
          ),
        )}
      />
    </>
  );
}
function Grid({
  columns,
  rows,
  sort,
  toggle,
  empty,
}: {
  columns: string[];
  rows: ReactNode[][];
  sort?: { column: number; desc: boolean };
  toggle?: (i: number) => void;
  empty?: ReactNode;
}) {
  return rows.length ? (
    <div className="shift-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th
                key={c}
                scope="col"
                aria-sort={
                  !sort
                    ? undefined
                    : sort.column !== i
                      ? 'none'
                      : sort.desc
                        ? 'descending'
                        : 'ascending'
                }
              >
                {toggle ? (
                  <button type="button" className="shift-sort" onClick={() => toggle(i)}>
                    {c}{' '}
                    <span aria-hidden="true">
                      {sort?.column === i ? (sort.desc ? '↓' : '↑') : '↕'}
                    </span>
                  </button>
                ) : (
                  c
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} data-column={columns[j]}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>{empty ?? 'No records for this period.'}</p>
  );
}
export function ShiftReports({
  property,
  initialId = '',
  outlet = '',
  initialFrom = '',
  initialTo = '',
}: {
  property: string;
  initialId?: string;
  outlet?: string;
  initialFrom?: string;
  initialTo?: string;
}) {
  const [manage, setManage] = useState(false);
  const path = '/api/v1/staff/oversight/' + property + '/shift-reports',
    staff = currentUser()!.id;
  const [id, pick] = useState(initialId),
    [page, turn] = useState(1),
    [params, search] = useState(() =>
      new URLSearchParams({
        ...(initialFrom && { from: initialFrom }),
        ...(initialTo && { to: initialTo }),
      }).toString(),
    ),
    [tab, show] = useState('Summary');
  const [draft, edit] = useState<Policy>(),
    [busy, lock] = useState(false),
    [notice, tell] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (id) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'nearest' });
    } else {
      opener.current?.focus();
    }
  }, [id]);
  const history = useQuery({
    queryKey: ['shift-reports', property, staff, params, page, outlet],
    queryFn: () =>
      api<History>(
        path +
          '?page=' +
          page +
          '&' +
          params +
          (outlet ? '&outlet=' + encodeURIComponent(outlet) : ''),
      ),
    refetchInterval: 60000,
  });
  const report = useQuery({
    queryKey: ['shift-report', property, staff, id],
    queryFn: () => api<Detail>(path + '/' + encodeURIComponent(id) + '?live=1'),
    refetchInterval: (q) =>
      q.state.data?.live || (q.state.data?.totals.outstanding ?? 0) > 0 ? 30000 : false,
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
  const allowed = canSee(currentUser()!, '/staff-shifts', property);
  if (manage && allowed)
    return (
      <>
        <button className="ops-button" onClick={() => setManage(false)}>
          ← Shift reports
        </button>
        <StaffShifts property={property} />
      </>
    );
  return (
    <main className="ov shift-reports">
      <header>
        <h1 ref={heading} tabIndex={-1}>
          <Clock3 size={24} /> Shift reports
        </h1>
        {allowed && <button onClick={() => setManage(true)}>Manage shifts</button>}
        {id && (
          <button onClick={() => pick('')}>
            <ChevronLeft /> Shift history
          </button>
        )}
        <button
          title="Refresh"
          aria-label="Refresh"
          onClick={() => {
            void history.refetch();
            if (id) void report.refetch();
          }}
        >
          <RefreshCw size={16} /> <span>Refresh</span>
        </button>
      </header>
      {!id && !outlet && <DailyLink p={property} user={staff} />}
      {!id && (
        <p className="shift-note">
          View live activity now. Scheduled reports start one hour after shift end and refresh until
          balanced. All times use {h?.timeZone ?? 'hotel time'}.
        </p>
      )}
      {h?.settings && policy && (
        <details className="ov-box">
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
      <section className="shift-history" hidden={!!id}>
        <form
          className="ov-row ov-controls"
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
            <input type="date" name="from" defaultValue={initialFrom} />
          </label>
          <label>
            Through
            <input type="date" name="to" defaultValue={initialTo} />
          </label>
          <button type="submit" className="shift-apply">
            Apply filters
          </button>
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
          <div className="shift-list">
            <Grid
              empty={
                <span className="shift-empty">
                  <CalendarDays size={28} aria-hidden="true" />
                  <strong>No shifts match these filters</strong>
                  <span>Try a wider date range or reset the employee filter.</span>
                </span>
              }
              columns={[
                'Employee',
                'Outlet',
                'Shift start',
                'Shift end',
                'Status',
                'First run',
                'Last run',
                'Report',
              ]}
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
                    {r.extensions.some((a) => a.status === 'approved') && <small>Extended</small>}
                  </>,
                  Date.parse(r.startsAt) > Date.now()
                    ? 'Scheduled'
                    : Date.parse(r.endsAt) > Date.now()
                      ? 'Active'
                      : !r.firstRun
                        ? 'Awaiting report'
                        : r.outstanding
                          ? 'Processing'
                          : 'Balanced',
                  r.firstRun ? format(r.firstRun) : '—',
                  r.lastRun ? format(r.lastRun) : '—',
                  Date.parse(r.startsAt) <= Date.now() ? (
                    <button
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        pick(r.id);
                        show('Summary');
                      }}
                    >
                      {due > Date.now() ? 'Live report' : 'View report'} <ArrowRight />
                    </button>
                  ) : (
                    <span className="shift-pending">
                      <Clock3 size={15} /> Starts {format(r.startsAt)}
                    </span>
                  ),
                ];
              })}
            />
            <footer>
              <span>
                {h.count} {h.count === 1 ? 'shift' : 'shifts'}
              </span>
              Page {page} of {Math.max(1, Math.ceil(h.count / 30))}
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
          </div>
        )}
      </section>
      {id && (
        <section className="shift-detail">
          {report.isError ? (
            <p role="alert">{String(report.error)}</p>
          ) : !d ? (
            <p>Preparing report…</p>
          ) : (
            <>
              <div className="shift-info">
                <div>
                  <h2>{d.operator}</h2>
                  <p>
                    <CalendarDays size={16} />
                    {format(d.starts)} – {format(d.ends)} · {h?.timeZone}
                  </p>
                </div>
                <div>
                  <p>
                    {d.property} ·{' '}
                    {d.live
                      ? 'Live as of'
                      : d.totals.outstanding
                        ? 'Processing · Updated'
                        : 'Balanced · Updated'}{' '}
                    {format(d.issued)}
                    {d.firstRun && d.lastRun && (
                      <small style={{ display: 'block' }}>
                        First run {format(d.firstRun)} · Last run {format(d.lastRun)}
                      </small>
                    )}
                  </p>
                  <p>Report ID {id}</p>
                </div>
              </div>
              <ShiftPrint key={id} d={d} id={id} path={path} refresh={() => report.refetch()} />
              <nav aria-label="Shift report sections" className="ov-row">
                {['Summary', 'Orders', 'Not Paid', 'Items', 'Collections'].map((t) => (
                  <button key={t} aria-pressed={tab === t} onClick={() => show(t)}>
                    {t}
                    {t === 'Not Paid' && <> · {d.bills.filter((b) => b.due > 0).length}</>}
                  </button>
                ))}
              </nav>
              {tab === 'Summary' && (
                <>
                  <div className="shift-highlights">
                    {['orders', 'sales', 'net', 'outstanding'].map((key) => (
                      <article key={key} data-metric={key}>
                        <span>{labels[key]}</span>
                        <strong>
                          {key === 'orders' ? d.totals.orders : money(d.totals[key] ?? 0)}
                        </strong>
                      </article>
                    ))}
                  </div>
                  <div className="shift-breakdowns">
                    {breakdowns.map(({ title, icon: Icon, keys }) => (
                      <article key={title}>
                        <h3>
                          <Icon size={18} /> {title}
                        </h3>
                        <dl>
                          {keys.map((key) => (
                            <div key={key}>
                              <dt>{labels[key]}</dt>
                              <dd>
                                {key === 'cancelled'
                                  ? d.totals.cancelled
                                  : money(d.totals[key] ?? 0)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </article>
                    ))}
                  </div>
                  <SettlementSummary d={d} money={money} />
                  {!!d.losses?.length && (
                    <>
                      <h3>Destroyed items · {d.losses.length} incidents</h3>
                      <Grid
                        columns={[
                          'Time',
                          'Outlet',
                          'Item',
                          'Quantity',
                          'Stock',
                          'Reason',
                          'Recorded by',
                        ]}
                        rows={d.losses.map((l) => [
                          format(l.at),
                          l.outlet,
                          l.name + ' · ' + l.sku,
                          l.quantity + ' ' + l.unit,
                          l.deducted ? 'Waste posted' : 'Incident only',
                          l.reason,
                          l.actor,
                        ])}
                      />
                    </>
                  )}
                  {!!d.deliveries.length && (
                    <Grid
                      columns={['Email recipient', 'Delivery']}
                      rows={d.deliveries.map((r) => [r.name, r.state])}
                    />
                  )}
                </>
              )}
              {tab !== 'Summary' && (
                <ReportTable key={id + tab} tab={tab} d={d} money={money} format={format} />
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
