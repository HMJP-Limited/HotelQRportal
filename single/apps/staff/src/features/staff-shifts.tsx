import { requireSync } from './terminal-health.js';
import { SplitTotals } from '../desktop/split-totals.js';
import { EndShift, ReasonField } from '@hotelqr/report-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  ClockPlus,
  Printer,
  RefreshCw,
  Search,
  X,
  FileDown,
  FileSpreadsheet,
  Check,
  CalendarDays,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { localInput } from '../desktop/shift-duty.js';
import { pos } from '../desktop/bridge.js';
import { browserDocument } from './assisted-orders/order-document.js';
import {
  billState,
  documentPdf,
  sheet,
  reportTypes,
  summaryPrintReference,
  rollPaper,
  summaryPrintKind,
  type Report,
  type ReportType,
} from '../desktop/summary-document.js';
import './staff-shifts.css';

const filters = {
  all: 'All shifts',
  active: 'Active',
  upcoming: 'Upcoming',
  ended: 'Ended',
  pending: 'Requests',
};
type Filter = keyof typeof filters;
type Row = {
  id: string;
  staff: string;
  role: string;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  outlet: string;
  state: 'active' | 'ended' | 'upcoming';
  canPrint?: boolean;
  canSpreadsheet?: boolean;
  canManage: boolean;
  canEnd: boolean;
  canBackdate: boolean;
  extension: {
    id: string;
    status: string;
    requestedEnd: string;
    reason: string;
    decisionReason?: string;
  } | null;
  transactions: Record<
    | 'open'
    | 'orders'
    | 'cancelled'
    | 'net'
    | 'sales'
    | 'outstanding'
    | 'paid'
    | 'pending'
    | 'partial'
    | 'payments'
    | 'split'
    | 'refunded'
    | 'other',
    number
  >;
};
type Data = {
  candidates: Candidate[];
  day: string;
  today: string;
  zone: string;
  now: string;
  currency: string;
  page: number;
  pages: number;
  count: number;
  stats: Record<Filter, number>;
  rows: Row[];
};
type Selection = { row: Row; mode: 'end' | 'extend' | 'report'; data: Data };
const stamp = (at: string, zone: string) =>
  new Date(at).toLocaleString('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const money = (currency: string) => {
  const format = new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return (value: number) => format.format(value / 100);
};
const interval = (r: Row, zone: string) => stamp(r.startsAt, zone) + ' – ' + stamp(r.endsAt, zone);
function TransactionLabels({ row }: { row: Row }) {
  const t = row.transactions;
  const labels = [
    ['open', t.open],
    ['paid', t.paid],
    ['pending', t.pending],
    ['partial', t.partial],
    ['split', t.split],
    ['cancelled', t.cancelled],
    ['other', t.other],
  ] as const;
  return (
    <div className="ss-tags">
      {labels.map(
        ([label, n]) =>
          n > 0 && (
            <span data-tone={label} key={label}>
              {n} {label === 'other' ? 'internal / no charge' : label}
            </span>
          ),
      )}
      {!t.orders && !t.cancelled && !t.other && (
        <small>{t.payments ? 'Collections only' : 'No transactions'}</small>
      )}
      {t.refunded > 0 && <span>Refunded</span>}
    </div>
  );
}
function Panel({
  title,
  children,
  close,
  busy,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="ss-panel"
      ref={ref}
      aria-labelledby="ss-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="ss-bar">
        <h2 id="ss-title">{title}</h2>
        <button disabled={busy} onClick={close} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

type Candidate = {
  previousEnd?: string;
  assignment: string;
  outlet: string;
  staff: string;
  number: string | null;
  role: string;
  label: string;
};
type Impact = {
  orders: number;
  sales: number;
  payments: number;
  net: number;
  outstanding: number;
  stock: number;
};
type Point = {
  name: string;
  before: number | null;
  added: number | null;
  after: number | null;
  net: number | null;
};
type Review = {
  before?: Impact;
  after: Impact;
  changed: { before?: Point; after?: Point }[];
  issued: number;
  verified: number;
  pending: boolean;
  review: string;
  staff: string;
};
function CorrectShift({
  data: d,
  row,
  path,
  close,
  saved,
}: {
  data: Data;
  row?: Row;
  path: string;
  close: () => void;
  saved: (day: string, message: string) => void;
}) {
  const title = row ? 'Backdate Shift' : 'Create Missing Shift';
  const [index, pick] = useState(''),
    [start, from] = useState(row ? localInput(new Date(row.startsAt), d.zone) : ''),
    [end, to] = useState(row ? localInput(new Date(row.endsAt), d.zone) : ''),
    [reason, explain] = useState(''),
    [preview, review] = useState<Review>(),
    [busy, lock] = useState(false),
    [error, fail] = useState('');
  const choice = index === '' ? undefined : d.candidates[Number(index)];
  const cash = money(d.currency);
  const metrics: [keyof Impact, string, boolean][] = [
    ['orders', 'Orders', false],
    ['sales', 'Sales', true],
    ['payments', 'Payments', false],
    ['net', 'Net collected', true],
    ['outstanding', 'Outstanding', true],
    ['stock', 'Stock lines', false],
  ];
  async function submit() {
    if (busy || (!row && !choice)) return;
    lock(true);
    fail('');
    try {
      const request = (confirm: boolean) =>
        api<{ preview?: Review; saved?: boolean }>(path + '/corrections/review', {
          method: 'POST',
          body: JSON.stringify({
            target: row
              ? { mode: 'backdate', id: row.id, updatedAt: row.updatedAt }
              : { mode: 'missing', assignment: choice!.assignment, outlet: choice!.outlet },
            startsAt: start,
            endsAt: end,
            reason,
            ...(confirm && preview && { confirm: { review: preview.review, acknowledge: true } }),
          }),
        });
      const result = await request(!!preview).catch(async (e) => {
        if (!preview || !(e instanceof ApiError) || e.status !== 409) throw e;
        const refreshed = await request(false);
        fail('The impact changed. Check the refreshed figures before confirming again.');
        return refreshed;
      });
      if (result.saved)
        saved(
          start.slice(0, 10),
          (row?.staff ?? choice?.staff) + ' · Shift saved. Review the updated report.',
        );
      else review(result.preview);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && preview) {
        fail(
          e.message.startsWith('Request failed')
            ? 'Verification did not complete. Retry with a fresh code or check your shift privileges.'
            : e.message,
        );
        return;
      }
      review(undefined);
      fail(e instanceof Error ? e.message : 'Refresh and try again.');
    } finally {
      lock(false);
    }
  }
  const point = (p?: Point) =>
    p ? [p.before, p.added, p.net, p.after].map((n) => n ?? '—').join(' / ') : '—';
  return (
    <Panel title={title} close={close} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="ss-summary">
          {row ? (
            <>
              <strong>
                {row.staff} · {row.outlet}
              </strong>
              <span>Recorded · {interval(row, d.zone)}</span>
            </>
          ) : (
            <strong>Record a shift that has already started</strong>
          )}
          <span>{d.zone} · End time excluded</span>
        </div>
        <fieldset disabled={busy || !!preview}>
          {!row && (
            <label>
              Staff · role · outlet
              <select required value={index} onChange={(e) => pick(e.target.value)}>
                <option value="">Choose a staff assignment</option>
                {d.candidates.map((c, i) => (
                  <option key={c.assignment + c.outlet} value={i}>
                    {c.staff} {c.number} · {c.role.replaceAll('_', ' ')} · {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choice?.previousEnd &&
            (() => {
              const previous = localInput(new Date(choice.previousEnd), d.zone);
              return (
                <div className="ss-impact">
                  <strong>Last recorded end · {stamp(choice.previousEnd, d.zone)}</strong>
                  <button type="button" onClick={() => from(previous)}>
                    Start at previous end
                  </button>
                  {start && start > previous && (
                    <p>There is a gap before this shift. Confirm the time off.</p>
                  )}
                  {start && start < previous && <p>Check for overlapping shifts before saving.</p>}
                </div>
              );
            })()}
          <label>
            Shift start
            <input
              type="datetime-local"
              required
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            Shift end
            <input
              type="datetime-local"
              required
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          <label>
            Reason
            <textarea
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => explain(e.target.value)}
              placeholder="Explain the missed shift or incorrect time"
            />
          </label>
        </fieldset>
        {preview && (
          <section className="ss-impact" aria-label="Impact preview">
            <h3>Impact preview · {preview.staff}</h3>
            <table>
              <thead>
                <tr>
                  <th>Shift summary</th>
                  <th>Recorded</th>
                  <th>Proposed</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map(([k, label, amount]) => (
                  <tr key={k}>
                    <th scope="row">{label}</th>
                    {[preview.before, preview.after].map((v, i) => (
                      <td key={i}>{v ? (amount ? cash(v[k]) : v[k]) : '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <details>
              <summary>Outlet stock · {preview.changed.length} changed lines</summary>
              <p>Opening / Added / Net movement / Closing</p>
              {preview.changed.map(({ before, after }, i) => (
                <div key={i}>
                  <strong>{(after ?? before)?.name}</strong>
                  <p>
                    {point(before)} → {point(after)}
                  </p>
                </div>
              ))}
            </details>
            <p>
              <strong>Shift reports</strong> · {preview.issued} issued for the old period.{' '}
              {preview.verified > 0 ? 'Prior verification stays with the original period. ' : ''}
              Review and verify the new period after it ends.
            </p>
            <p>
              Only shift hours and reporting coverage change. Orders, payment records and physical
              stock stay unchanged.
            </p>
            {preview.pending && (
              <p role="alert">Saving will supersede the pending extension request.</p>
            )}
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="ss-actions">
          <button type="button" disabled={busy} onClick={preview ? () => review(undefined) : close}>
            {preview ? 'Edit' : 'Cancel'}
          </button>
          <button className="ss-primary" disabled={busy || reason.trim().length < 3} type="submit">
            {busy ? 'Working…' : preview ? 'Confirm and save' : 'Preview impact'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function Extend({
  selection: { row: r, data: d },
  path,
  close,
  saved,
}: {
  selection: Selection;
  path: string;
  close: () => void;
  saved: (msg: string) => void;
}) {
  const request = r.extension?.status === 'pending' ? r.extension : null;
  const later = (minutes: number) =>
    localInput(
      new Date(Math.max(Date.parse(r.endsAt), Date.parse(d.now)) + minutes * 60000),
      d.zone,
    );
  const [end, setEnd] = useState(
    request ? localInput(new Date(request.requestedEnd), d.zone) : later(60),
  );
  const [reason, explain] = useState(''),
    [decline, setDecline] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const invalid = !decline && (!end || end <= localInput(new Date(r.endsAt), d.zone));
  async function submit() {
    if (invalid || reason.trim().length < 3 || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(path + '/' + r.id, {
        method: 'POST',
        body: JSON.stringify({
          updatedAt: r.updatedAt,
          reason,
          decision: request ? (decline ? 'declined' : 'approved') : 'extend',
          requestId: request?.id,
          ...(!decline && { endsAt: end }),
        }),
      });
      saved(
        decline
          ? 'Request declined for ' + r.staff + '.'
          : r.staff + ' · Shift extended to ' + end.replace('T', ' ') + ' (' + d.zone + ').',
      );
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return (
    <Panel title={request ? 'Review extension' : 'Extend shift'} close={close} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="ss-summary">
          <strong>{r.staff}</strong>
          <span>
            {interval(r, d.zone)} · {d.zone}
          </span>
          {request && (
            <>
              <strong>Requested until {stamp(request.requestedEnd, d.zone)}</strong>
              <span>{request.reason}</span>
            </>
          )}
        </div>
        <fieldset disabled={busy}>
          {request && (
            <div className="ss-tags">
              <button type="button" aria-pressed={!decline} onClick={() => setDecline(false)}>
                Approve
              </button>
              <button type="button" aria-pressed={decline} onClick={() => setDecline(true)}>
                Decline
              </button>
            </div>
          )}
          {!decline && (
            <>
              <label>
                New end · {d.zone}
                <input
                  type="datetime-local"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  required
                />
              </label>
              <div className="ss-tags">
                {[30, 60, 120].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={end === later(n)}
                    onClick={() => setEnd(later(n))}
                  >
                    +{n} min
                  </button>
                ))}
              </div>
              <small>
                {invalid
                  ? 'Choose a time later than the current end.'
                  : r.state === 'ended'
                    ? 'Shortcuts add time from the last refresh.'
                    : 'Shortcuts add time to the current end.'}
              </small>
            </>
          )}
          <label>
            Reason
            <ReasonField
              category="shift"

              maxLength={300}
              required
              placeholder="Why is this change needed?"
              value={reason}
              onValueChange={(reasonText) => explain(reasonText)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="ss-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="ss-primary" disabled={busy || invalid || reason.trim().length < 3}>
              <Check size={16} />
              {busy
                ? 'Saving…'
                : decline
                  ? 'Decline request'
                  : request
                    ? 'Approve extension'
                    : 'Confirm extension'}
            </button>
          </div>
        </fieldset>
      </form>
    </Panel>
  );
}
function Reports({
  selection: { row: r, data: d },
  path,
  close,
}: {
  selection: Selection;
  path: string;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [notice, note] = useState(''),
    [variant, choose] = useState<ReportType>('full');
  const user = currentUser()!.id;
  const url = path + '/' + r.id + '?updatedAt=' + encodeURIComponent(r.updatedAt);
  const q = useQuery({
    queryKey: ['shift-preview', url, user],
    queryFn: ({ signal }) => api<Report>(url, { signal }),
    gcTime: 0,
    retry: false,
  });
  const data = q.data,
    cash = money(d.currency);
  async function output(format: 'print' | 'pdf' | 'xlsx', thermal = false) {
    if (busy) return;
    setBusy(true);
    note('');
    try {
      const type = format === 'xlsx' ? 'full' : variant;
      const report = await api<Report>(url + '&issue=' + format + '&variant=' + type);
      const excel = format === 'xlsx';
      const bytes = excel
        ? await sheet(report)
        : await documentPdf(
            report,
            type,
            format !== 'print' || type === 'full' || (type === 'main' && !thermal)
              ? 'a4'
              : thermal
                ? rollPaper(report.paper)
                : report.paper,
            format === 'print',
          );
      const reference = 'Summary-' + r.id + '-' + r.updatedAt.replace(/\D/g, '');
      const file =
        'Shift-' +
        localInput(new Date(r.startsAt), d.zone).slice(0, 10) +
        '-' +
        r.id.slice(0, 8) +
        '-' +
        type;
      if (pos)
        note(
          format === 'print'
            ? ((await pos.print(
                bytes,
                await summaryPrintReference(reference, report.from, type),
                report.outletId,
                user,
                undefined,
                report.zone,
                {
                  kind: summaryPrintKind(type),
                  a4: type === 'full' || (type === 'main' && !thermal),
                  repeat: report.marked,
                  embedded: report.style?.copies,
                },
              )) ?? 'Print status unavailable.')
            : await pos.saveSummary(bytes, format, user, file),
        );
      else
        note(
          browserDocument(
            new Blob([bytes], {
              type: excel
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'application/pdf',
            }),
            file + (excel ? '.xlsx' : '.pdf'),
            format === 'print',
          ),
        );
    } catch (e) {
      note(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="Daily Summary" close={close} busy={busy}>
      <div className="ss-summary">
        <strong>
          {r.staff} · {r.outlet}
        </strong>
        {interval(r, d.zone)} · {d.zone}
      </div>
      {q.isError ? (
        <p role="alert">{String(q.error)}</p>
      ) : !data ? (
        <p>Loading transactions…</p>
      ) : (
        <>
          <fieldset disabled={busy}>
            <label>
              Print report
              <select value={variant} onChange={(e) => choose(e.target.value as ReportType)}>
                {Object.entries(reportTypes).map(([k, v]) => (
                  <option key={k} value={k} disabled={k === 'unsold' && !data.unsoldItems}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="ss-tags">
              {r.canPrint === false ? (
                <small>Team print permission required</small>
              ) : (
                <>
                  <button className="ss-primary" onClick={() => void output('print')}>
                    <Printer size={16} />
                    {variant === 'full' || variant === 'main' ? 'Print A4' : 'Print'}
                  </button>
                  {variant === 'main' && (
                    <button onClick={() => void output('print', true)}>
                      <Printer size={16} />
                      Summary · POS
                    </button>
                  )}
                  <button onClick={() => void output('pdf')}>
                    <FileDown size={16} />
                    Save PDF
                  </button>
                </>
              )}
              {r.canSpreadsheet !== false ? (
                <button onClick={() => void output('xlsx')}>
                  <FileSpreadsheet size={16} />
                  Full Excel
                </button>
              ) : (
                <small>Excel requires team spreadsheet access</small>
              )}
            </div>
            {busy || notice ? (
              <small role="status">{busy ? 'Preparing report…' : notice}</small>
            ) : null}
          </fieldset>
          <SplitTotals bills={data.bills} money={cash} />
          <div className="ss-totals">
            {(
              [
                ['Sales', data.totals.sales],
                ['Net collected', data.totals.net],
                ['Balance due', data.totals.outstanding],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{cash(n)}</strong>
              </div>
            ))}
          </div>
          <details open>
            <summary>Orders ({data.bills.length})</summary>
            {data.bills.map((b, i) => (
              <div key={i} className="ss-line">
                <div>
                  <strong>{b.number}</strong>
                  <small>
                    {[b.outlet, b.destination, b.dailyNumber && 'ID ' + b.dailyNumber]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  <small>
                    {[
                      billState(b),
                      b.status,
                      b.split ? 'Split from ' + (b.splitSource || 'unknown origin') : '',
                      b.breakfast ? 'Breakfast' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div>
                  {cash(b.amount)}
                  {!!b.due && <small>Due {cash(b.due)}</small>}
                </div>
              </div>
            ))}
          </details>
          <details>
            <summary>Payments ({data.receipts.length})</summary>
            {data.receipts.map((c, i) => (
              <div className="ss-line" key={i}>
                <div>
                  {c.number}
                  <small>
                    {stamp(c.at, d.zone)} · {c.method}
                  </small>
                </div>
                {cash(c.amount)}
              </div>
            ))}
          </details>
          <details>
            <summary>Items sold ({data.items.length})</summary>
            {data.items.map((i, k) => (
              <div key={k} className="ss-line">
                <span>
                  {i.qty} × {i.name}
                </span>
                {cash(i.amount)}
              </div>
            ))}
          </details>
        </>
      )}
    </Panel>
  );
}

export function StaffShifts({ property }: { property: string }) {
  const path = '/api/v1/staff/oversight/' + property + '/staff-shifts',
    user = currentUser()!.id;
  const client = useQueryClient();
  const [day, date] = useState(''),
    [filter, select] = useState<Filter>(
      new URLSearchParams(location.search).get('requests') === '1' ? 'pending' : 'all',
    ),
    [input, type] = useState(''),
    [search, find] = useState(''),
    [page, turn] = useState(1);
  const [correction, correct] = useState<{ row?: Row; data: Data }>();
  const [selection, open] = useState<Selection>(),
    [notice, tell] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      find(input.trim());
      turn(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);
  const params = new URLSearchParams({ ...(day && { day }), filter, search, page: String(page) });
  const q = useQuery({
    queryKey: ['staff-shifts', property, user, params.toString()],
    queryFn: ({ signal }) => api<Data>(path + '?' + params, { signal }),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const d = q.data;
  const [last, remember] = useState<Pick<Data, 'day' | 'zone' | 'now' | 'stats' | 'currency'>>();
  useEffect(() => {
    if (d) remember({ day: d.day, zone: d.zone, now: d.now, stats: d.stats, currency: d.currency });
  }, [d]);
  const info = q.isError ? undefined : (d ?? last);
  const cash = money(info?.currency ?? 'NGN');
  function saved(message: string) {
    tell(message);
    open(undefined);
    for (const key of ['staff-shifts', 'shift-reports', 'shift-report', 'shift-approvals'])
      void client.invalidateQueries({ queryKey: [key, property] });
  }
  function change(value: string) {
    date(value);
    turn(1);
    tell('');
  }
  return (
    <div className="staff-shifts">
      <div className="ss-bar">
        <div>
          <h1>Staff shifts</h1>
          <small>
            {info?.zone ?? 'Hotel time'}
            {info &&
              ' · Updated ' +
                new Date(info.now).toLocaleTimeString('en-GB', { timeZone: info.zone })}
          </small>
        </div>
        <div className="ss-tags">
          {d && d.candidates?.length > 0 && (
            <button className="ss-primary" onClick={() => correct({ data: d })}>
              <ClockPlus size={16} />
              Create Missing Shift
            </button>
          )}
          <label className="ss-date">
            <CalendarDays size={17} />
            <input
              type="date"
              aria-label="Shift date"
              value={day || info?.day || ''}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <button onClick={() => change('')} disabled={!day}>
            Today
          </button>
          <button
            disabled={q.isFetching}
            aria-label="Refresh shifts"
            title="Refresh shifts"
            onClick={() => void q.refetch()}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </div>
      <div className="ss-filters">
        {(Object.keys(filters) as Filter[]).map((k) => (
          <button
            key={k}
            aria-pressed={filter === k}
            onClick={() => {
              select(k);
              turn(1);
            }}
          >
            <span>{filters[k]}</span>
            <strong>{info?.stats[k] ?? '–'}</strong>
          </button>
        ))}
      </div>
      {notice && (
        <div className="ss-summary" role="status">
          {notice}
        </div>
      )}
      <section className="ss-table">
        <div className="ss-bar">
          <div>
            <h2>Shift register</h2>
            <small>
              Includes overnight shifts. Orders and collections are credited separately.
            </small>
          </div>
          <label className="ss-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Find staff"
              placeholder="Search by staff or role"
              maxLength={80}
              value={input}
              onChange={(e) => type(e.target.value)}
            />
          </label>
        </div>
        {q.isError ? (
          <p role="alert">
            {String(q.error)} <button onClick={() => void q.refetch()}>Retry</button>
          </p>
        ) : !d ? (
          <p role="status">Loading shifts…</p>
        ) : !d.count ? (
          <p>No shifts match this date and selection.</p>
        ) : (
          <>
            <div className="ss-row ss-head" aria-hidden="true">
              <span>Staff / scope</span>
              <span>Shift hours</span>
              <span>Transactions</span>
              <span>Collections</span>
              <span>Actions</span>
            </div>
            {d.rows.map((r) => {
              const t = r.transactions,
                request = r.extension?.status === 'pending';
              return (
                <article className="ss-row" key={r.id} aria-label={r.staff}>
                  <div className="ss-person">
                    <span aria-hidden="true">
                      {r.staff
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0])
                        .join('')
                        .toUpperCase()}
                    </span>
                    <div>
                      <strong>{r.staff}</strong>
                      <small>
                        {r.role.replaceAll('_', ' ')} · {r.outlet}
                      </small>
                    </div>
                  </div>
                  <div>
                    <div className="ss-tags">
                      <span data-tone={r.state}>
                        <Clock3 size={12} />
                        {filters[r.state]}
                      </span>
                      {r.extension && (
                        <span data-tone={request ? 'pending' : ''}>
                          {request
                            ? 'Requested'
                            : r.extension.status === 'approved'
                              ? 'Extended'
                              : r.extension.status}
                        </span>
                      )}
                    </div>
                    <small>{interval(r, d.zone)}</small>
                    {request && (
                      <small>Requested until {stamp(r.extension!.requestedEnd, d.zone)}</small>
                    )}
                  </div>
                  <div>
                    <strong>
                      {t.orders} {t.orders === 1 ? 'order' : 'orders'} · {cash(t.sales)}
                    </strong>
                    <TransactionLabels row={r} />
                  </div>
                  <div>
                    <strong>{cash(t.net)} net</strong>
                    <small data-due={t.outstanding > 0}>{cash(t.outstanding)} due</small>
                  </div>
                  <div className="ss-actions">
                    <button
                      title="Open Daily Summary"
                      onClick={() => open({ row: r, data: d, mode: 'report' })}
                    >
                      <Printer size={16} />
                      Reports
                    </button>
                    {r.canBackdate && (
                      <button onClick={() => correct({ row: r, data: d })}>
                        <Clock3 size={16} />
                        Backdate Shift
                      </button>
                    )}
                    {r.canEnd && r.state === 'active' && (
                      <button type="button" onClick={() => open({ row: r, data: d, mode: 'end' })}>
                        End Shift Now
                      </button>
                    )}
                    {r.canManage && (
                      <button
                        className="ss-primary"
                        onClick={() => open({ row: r, data: d, mode: 'extend' })}
                      >
                        <ClockPlus size={16} />
                        {request ? 'Review' : 'Extend'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            <div className="ss-bar ss-foot">
              <small>
                {d.count} {d.count === 1 ? 'shift' : 'shifts'} · Page {d.page} of {d.pages}
              </small>
              {d.pages > 1 && (
                <div className="ss-tags">
                  <button
                    aria-label="Previous page"
                    disabled={d.page === 1}
                    onClick={() => turn(d.page - 1)}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    aria-label="Next page"
                    disabled={d.page >= d.pages}
                    onClick={() => turn(d.page + 1)}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
      {correction && (
        <CorrectShift
          {...correction}
          path={path}
          close={() => correct(undefined)}
          saved={(when, message) => {
            correct(undefined);
            change(when);
            select('all');
            type('');
            find('');
            saved(message);
          }}
        />
      )}
      {selection?.mode === 'end' && (
        <Panel title="End Shift Now" busy={true} close={() => open(undefined)}>
          <EndShift
            row={selection.row}
            path={path}
            send={async (...args) => {
              await requireSync(currentUser()!.id);
              return api(...args);
            }}
            close={() => open(undefined)}
            saved={() => saved(selection.row.staff + ' · Shift ended.')}
          />
        </Panel>
      )}
      {selection?.mode === 'extend' && (
        <Extend selection={selection} path={path} close={() => open(undefined)} saved={saved} />
      )}
      {selection?.mode === 'report' && (
        <Reports selection={selection} path={path} close={() => open(undefined)} />
      )}
    </div>
  );
}
