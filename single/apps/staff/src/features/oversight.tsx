import { OrderTimes } from './order-times';
import { OrderOrigins } from './order-origins.js';
import { SplitTotals } from '../desktop/split-totals.js';
import { PrintOrder } from './assisted-orders/print-order.js';
import { godPeriods } from './god-periods.js';
import { Link } from '@tanstack/react-router';
import { transactionLabel } from '@hotelqr/contracts';
import { ItemCountTable } from '../desktop/item-count-table.js';
import { DirectorPanel } from './director-panel.js';
import { Nrs, type Queue } from './oversight-nrs.js';
import { TaxPanel, taxRows, type Entry } from './oversight-tax.js';
import { PulsePanel } from './oversight-pulse.js';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ClipboardList,
  Wallet,
  Banknote,
  Clock3,
  BadgePercent,
  ReceiptText,
  ChartNoAxesCombined,
  RefreshCw,
  Printer,
  FileDown,
  FileSpreadsheet,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { pos } from '../desktop/bridge.js';
import {
  rollPaper,
  billState,
  summaryPrintReference,
  documentPdf,
  sheet,
  type Report,
} from '../desktop/summary-document.js';
import { browserDocument } from './assisted-orders/order-document.js';
import { TransactionPanel } from './transactions.js';
import './oversight.css';

type Area = 'transactions' | 'god' | 'tax';
const names = { transactions: 'Transaction Centre', god: 'God View', tax: 'Tax & Compliance' };
type Person = { id: string; name: string };
export type Options = {
  canPrint?: boolean;
  lastShiftId?: string;
  readOnly?: boolean;
  zone: string;
  full: boolean;
  staff: Person[];
  outlets: Person[];
  rights: string[];
  shifts: {
    id: string;
    userId: string;
    outletId: string | null;
    startsAt: string;
    endsAt: string;
  }[];
};
import { PaidReversals } from './paid-reversals';
type Bill = Report['bills'][number] & {
  canViewChanges?: boolean;
  financialRevision?: number;
  currency?: string;
  clockState?: string;
  printOutletId?: string | null;
  parts?: { outlet: string; staff: string; code: string; net: number; due: number }[];
  ref?: string;
  staff?: string;
  vat: number;
  credit: number;
  lines?: { qty: number; product: string; promotion: string; amount: number; status: string }[];
};
export type Data = Omit<Report, 'bills' | 'receipts'> & {
  collections?: { channel: string; count: number; gross: number; fees: number; reported: number }[];
  nrs?: Queue;
  register?: Entry[] | null;
  pulse?: React.ComponentProps<typeof PulsePanel>['x'];
  receipts: (Report['receipts'][number] & { collector?: string; refunded?: number })[];
  bills: Bill[];
  shifts: {
    cashierId: string;
    registerName: string;
    openedAt: string;
    closedAt: string | null;
    openingMinor: number;
    expectedMinor: number | null;
    countedMinor: number | null;
    businessDay: { outletId: string; status: string };
  }[];
};
const periodTitles: Record<string, string> = {
  Today: 'Daily',
  'This week': 'Weekly',
  'This month': 'Monthly',
  'This quarter': 'Quarterly',
  'Half year': 'Semi-annual',
  'This year': 'Yearly',
};
export const choices = [
  'Today',
  'Yesterday',
  'This week',
  'This month',
  'This quarter',
  'Half year',
  'This year',
  'Financial year',
  'Custom',
];
import { interval } from './god-periods.js';
export { interval };
export function Oversight({
  property,
  area,
  initialPeriod,
  initialOutlet,
  initialStaff,
}: {
  initialOutlet?: string | undefined;
  initialStaff?: string | undefined;
  property: string;
  area: Area;
  initialPeriod?: string;
}) {
  const base = '/api/v1/staff/oversight/' + property,
    user = currentUser()!.id;
  const options = useQuery({
    queryKey: [base, user, area],
    queryFn: () => api<Options>(base + '/options/' + area),
    retry: false,
    gcTime: 0,
  });
  return (
    <main className={area === 'god' ? 'ov ov-god' : 'ov'}>
      <h1>
        {area === 'god' && <ChartNoAxesCombined size={24} />}
        {initialOutlet !== undefined ? 'Full reports & summaries' : names[area]}
        {initialPeriod && ' · ' + initialPeriod}
      </h1>
      {options.isError ? (
        <p role="alert">{options.error.message}</p>
      ) : options.data ? (
        initialStaff && !options.data.staff.some((s) => s.id === initialStaff) ? (
          <p role="alert">This profile is unavailable for transaction reporting.</p>
        ) : (
          <Workspace
            {...{ property, base, user, area, initialPeriod, initialStaff, initialOutlet }}
            o={options.data}
          />
        )
      ) : (
        <p>Checking access…</p>
      )}
    </main>
  );
}
function Workspace({
  initialOutlet,
  property,
  base,
  user,
  area,
  o,
  initialPeriod,
  initialStaff,
}: {
  initialStaff?: string | undefined;
  initialPeriod?: string;
  property: string;
  initialOutlet?: string | undefined;
  base: string;
  user: string;
  area: Area;
  o: Options;
}) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: o.zone }).format(new Date());
  const stamp = (v: string) =>
    new Date(v).toLocaleString('en-GB', {
      timeZone: o.zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const [period, choose] = useState(initialPeriod ?? 'Today'),
    [custom, range] = useState(interval(today, 'Today')),
    [fiscal, month] = useState(1),
    [staff, person] = useState(initialStaff ?? ''),
    [outlet, location] = useState(initialOutlet || ''),
    [shift, duty] = useState('');
  const [anchor, setAnchor] = useState(today);
  const calendar = [
    'Today',
    'This week',
    'This month',
    'This quarter',
    'Half year',
    'This year',
  ].includes(period);
  const dates = period === 'Custom' ? custom : interval(calendar ? anchor : today, period, fiscal);
  const [history, setHistory] = useState(false);
  const allowHistory =
    area !== 'tax' &&
    currentUser()?.roles.some(
      (r) => r.role === 'group_admin' && r.propertyId === property && !r.outletId,
    );
  const q = new URLSearchParams({
    area,
    ...(allowHistory && history && { archived: 'yes' }),
    ...dates,
    ...(staff && { staff }),
    ...(outlet && { outlet }),
    ...(shift && { shift }),
  });
  const lifetime = period === 'All time';
  const path = base + '/report?' + q.toString();
  const report = useQuery({
    queryKey: [user, path],
    enabled: !lifetime,
    queryFn: () => api<Data>(path),
    retry: false,
    gcTime: 0,
    refetchInterval: area === 'god' ? 30000 : false,
  });
  const r = report.data;
  const title =
    o.outlets.find((s) => s.id === outlet)?.name ?? (o.full ? 'All outlets' : 'My outlets');
  return (
    <>
      {area === 'god' && initialOutlet === undefined && (
        <nav aria-label="God View periods" className="god-period-links">
          <Link
            to="/god-view"
            search={{ propertyId: property }}
            activeOptions={{ exact: true }}
            data-current={!initialPeriod}
          >
            Overview
          </Link>
          {godPeriods.map(({ id, period: kind, label, icon: Icon }) => (
            <Link
              key={id}
              to="/god-view"
              search={{ propertyId: property, period: id }}
              activeOptions={{ exact: true }}
              data-current={initialPeriod === kind}
            >
              <Icon size={15} />
              {label}
            </Link>
          ))}
        </nav>
      )}
      <div className="ov-row ov-controls">
        {!initialPeriod && (
          <label>
            Period
            <select
              value={period}
              onChange={(e) => {
                choose(e.target.value);
                range(dates);
                duty('');
              }}
            >
              {choices.map((k) => (
                <option key={k} value={k}>
                  {periodTitles[k] ?? k}
                </option>
              ))}
            </select>
          </label>
        )}
        {calendar && !shift && (
          <label>
            Period containing
            <input
              type="date"
              value={anchor}
              max={today}
              onChange={(e) => {
                if (e.target.value && e.target.value <= today) setAnchor(e.target.value);
              }}
            />
          </label>
        )}
        {period === 'Financial year' && (
          <label>
            Start month
            <select value={fiscal} onChange={(e) => month(+e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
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
          Outlet
          <select
            value={outlet}
            onChange={(e) => {
              location(e.target.value);
              duty('');
            }}
          >
            <option value="">All authorised</option>
            {o.outlets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {area !== 'tax' && !lifetime && (
          <>
            <label>
              Staff
              <select
                value={staff}
                onChange={(e) => {
                  person(e.target.value);
                  duty('');
                }}
              >
                <option value="">All staff</option>
                {o.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Actual shift
              <select
                value={shift}
                onChange={(e) => {
                  const s = o.shifts.find((x) => x.id === e.target.value);
                  duty(e.target.value);
                  if (s) {
                    person(s.userId);
                    location(s.outletId ?? '');
                  }
                }}
              >
                <option value="">Use period</option>
                <option disabled={!o.lastShiftId} value={o.lastShiftId ?? 'missing'}>
                  My Last Shift{o.lastShiftId ? '' : ' (none recorded)'}
                </option>
                {o.shifts
                  .filter((s) => s.id !== o.lastShiftId && (!staff || staff === s.userId))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {+new Date(s.endsAt) > Date.now()
                        ? 'Current · '
                        : o.shifts.find(
                              (v) => v.userId === s.userId && +new Date(v.endsAt) <= Date.now(),
                            )?.id === s.id
                          ? 'Previous · '
                          : ''}
                      {o.staff.find((x) => x.id === s.userId)?.name} · {stamp(s.startsAt)} –{' '}
                      {stamp(s.endsAt)}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {allowHistory && !lifetime && (
          <label>
            <input
              type="checkbox"
              checked={history}
              onChange={(e) => setHistory(e.target.checked)}
            />
            Include archived transactions
          </label>
        )}
        {!lifetime && (
          <button onClick={() => void report.refetch()} disabled={report.isFetching}>
            <RefreshCw />
            Refresh
          </button>
        )}
      </div>
      {lifetime ? (
        <AllTime base={base} outlet={outlet} user={user} zone={o.zone} />
      ) : report.isError ? (
        <p role="alert">{report.error.message}</p>
      ) : r ? (
        <Results
          filter={q.toString()}
          key={path}
          {...{ base, user, area, o, property, stamp }}
          r={{
            ...r,
            outlet: title,
            scope: 'selected',
            title: shift ? 'Shift report' : (periodTitles[period] ?? period) + ' report',
          }}
        />
      ) : (
        <p>Preparing report…</p>
      )}
    </>
  );
}
function Results({
  base,
  user,
  area,
  o,
  property,
  stamp,
  r,
  filter,
}: {
  filter: string;
  base: string;
  user: string;
  area: Area;
  o: Options;
  property: string;
  stamp: (s: string) => string;
  r: Data;
}) {
  const [tab, select] = useState('Orders'),
    [query, find] = useState(''),
    [detail, view] = useState<Bill>(),
    [manage, act] = useState(false),
    [note, say] = useState(''),
    [page, more] = useState(1);
  const history = useQuery({
    queryKey: [base, user, detail?.ref, page],
    enabled: area === 'transactions' && !!detail?.ref && !!detail.canViewChanges,
    queryFn: () =>
      api<{
        entries: {
          title: string;
          by: string;
          at: string;
          reason: string;
          changes: { label: string; before?: string; after?: string }[];
        }[];
        next?: number;
      }>(base + '/history/' + detail?.ref + '?page=' + page),
    retry: false,
    gcTime: 0,
  });
  const cash = (n?: number | null) =>
    n == null
      ? '—'
      : new Intl.NumberFormat('en-NG', { currency: r.currency, style: 'currency' }).format(n / 100);
  const staff = (id?: string) => o.staff.find((x) => x.id === id)?.name ?? '—';
  const tabs = [
    'Orders',
    'Outstanding',
    'Payments',
    'Items sold',
    'Split',
    'Breakfast',
    'Executive',
    'Discounts',
    'Voids & cancellations',
    'Tills & handover',
    'Summary',
  ];
  const labels = (b: Bill) =>
    [
      billState(b),
      b.split && 'Split from ' + (b.splitSource || 'unknown origin'),
      b.breakfast && 'Breakfast',
      b.credit && 'Discount / credit',
      b.lines?.some((i) => i.promotion) && 'Promo',
    ]
      .filter(Boolean)
      .join(' · ');
  const rows = r.bills.filter(
    (b) =>
      (
        ({
          Outstanding: !!b.due,
          Split: b.split,
          Breakfast: b.breakfast,
          Executive: b.method === 'owner_internal' || b.status.startsWith('Internal'),
          Discounts: !!b.credit || b.lines?.some((i) => i.promotion),
          'Voids & cancellations': /cancel|void|expired/i.test(b.status),
          Orders: true,
        }) as Record<string, unknown>
      )[tab] &&
      [
        b.number,
        b.dailyNumber,
        b.outlet,
        b.destination,
        b.status,
        labels(b),
        b.orderedBy,
        b.splitSource,
        staff(b.staff),
        b.parts?.map((p) => p.staff),
        b.lines?.map((i) => i.product),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const [printing, setPrinting] = useState(false);
  async function output(
    format: 'print' | 'pdf' | 'xlsx',
    variant: 'full' | 'main' = 'full',
    thermal = false,
  ) {
    if (printing) return;
    setPrinting(true);
    const paper = thermal ? rollPaper(r.paper) : 'a4';
    try {
      const bytes =
        format === 'xlsx'
          ? await sheet(
              r,
              r.register
                ? [
                    ...taxRows(r.register),
                    [],
                    ['Invoice', 'Revision', 'State', 'Sandbox', 'Reference'],
                    ...(r.nrs?.orders.flatMap((v) =>
                      v.firsRecords.map((f) => [
                        f.invoiceNumber,
                        f.invoiceRevision,
                        f.status,
                        String(f.sandbox),
                        f.firsReference ?? '',
                      ]),
                    ) ?? []),
                    [],
                    ['Order', 'Sale', 'Tax', 'Status'],
                    ...r.bills.map((b) => [b.number, b.amount / 100, (b.vat ?? 0) / 100, b.status]),
                  ]
                : [],
            )
          : await documentPdf(
              {
                ...r,
                title: r.title?.replace(
                  / report$/,
                  variant === 'main' ? ' summary' : ' full report',
                ),
              },
              variant,
              paper,
              format === 'print',
            );
      if (!pos)
        say(
          browserDocument(
            new Blob([bytes], {
              type:
                format === 'xlsx'
                  ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                  : 'application/pdf',
            }),
            'Summary-' + r.from.slice(0, 10) + (format === 'xlsx' ? '.xlsx' : '.pdf'),
            format === 'print',
          ),
        );
      else
        say(
          format === 'print'
            ? ((await pos.print(
                bytes,
                await summaryPrintReference(
                  'Summary-' +
                    r.from +
                    '-' +
                    r.to +
                    '-' +
                    user +
                    '-' +
                    r.outletId +
                    '-' +
                    r.outlet +
                    '-' +
                    (r.operator ?? 'all') +
                    '-' +
                    area,
                  r.from,
                  variant,
                ),
                r.outletId,
                user,
                undefined,
                r.zone,
                { kind: 'summary', a4: !thermal, repeat: r.marked, embedded: r.style?.copies },
              )) ?? 'Check printer')
            : await pos.saveSummary(bytes, format, user),
        );
    } catch (e) {
      say(String(e));
    } finally {
      setPrinting(false);
    }
  }
  const t = r.totals;
  const icons = [ClipboardList, Banknote, Wallet, Clock3, BadgePercent, ReceiptText];
  return (
    <>
      <div className="ov-row ov-summary">
        {area === 'god' ? (
          <div className="god-context">
            <strong>
              {r.outlet} · {r.operator ?? 'All staff'}
            </strong>
            <span>
              {stamp(r.from)} – {stamp(r.to)} · {o.zone}
            </span>
            <small>Updated {stamp(r.issued)}</small>
          </div>
        ) : (
          <p>
            {r.outlet} · {r.operator ?? 'All staff'} · {stamp(r.from)} – {stamp(r.to)} · {o.zone}
            <br />
            Updated {stamp(r.issued)} · Sales by order credit, collections by collector. Balances
            reflect current settlements.
          </p>
        )}
        {area === 'transactions' && <PaidReversals property={property} onSuccess={say} />}
        {(o.canPrint || o.rights.includes('export')) && (
          <>
            <button disabled={printing} onClick={() => void output('print')}>
              <Printer />
              Full report · A4
            </button>
            <button disabled={printing} onClick={() => void output('print', 'main')}>
              <Printer />
              Summary · A4
            </button>
            <button disabled={printing} onClick={() => void output('print', 'main', true)}>
              <Printer />
              Summary · POS
            </button>
            <button disabled={printing} onClick={() => void output('pdf')}>
              <FileDown />
              Save full PDF
            </button>
          </>
        )}
        {o.rights.includes('export') && (
          <>
            <button onClick={() => void output('xlsx')}>
              <FileSpreadsheet />
              Excel
            </button>
          </>
        )}
      </div>
      <div role="status">{note}</div>
      <div className="ov-report-grid">
        {area === 'god' ? (
          <OrderOrigins bills={r.bills} money={cash} />
        ) : (
          <SplitTotals bills={r.bills} money={cash} />
        )}
        <div className="ov-kpis">
          <h3>Combined sales</h3>
          <div className="ov-stats">
            {[
              ['Orders', t.orders, 'Orders'],
              ['Sales', cash(t.sales), 'Summary'],
              ['Net collected', cash(t.net), 'Payments'],
              ['Outstanding', cash(t.outstanding), 'Outstanding'],
              ['Credits', cash(t.credits), 'Discounts'],
              ['VAT', cash(t.vat), 'Summary'],
            ].map(([label, value, target], i) => {
              const Icon = icons[i]!;
              return (
                <button key={label} onClick={() => select(String(target))}>
                  <span>
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </span>
                  <strong>{value}</strong>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {area === 'god' && (
        <>
          {' '}
          <SplitTotals bills={r.bills} money={cash} />
          <p className="god-key">
            Sales follow order credit. Collections follow the collector. Outstanding amounts reflect
            current settlements.
          </p>
        </>
      )}
      {!!r.collections?.length && (
        <section className="ov-card">
          <h3>Paystack collections · payment date</h3>
          <table>
            <thead>
              <tr>
                <th>Channel</th>
                <th>Payments</th>
                <th>Gross</th>
                <th>Fees</th>
                <th>After fees</th>
              </tr>
            </thead>
            <tbody>
              {r.collections.map((c) => (
                <tr key={c.channel}>
                  <td>{c.channel.replaceAll('_', ' ')}</td>
                  <td>{c.count}</td>
                  <td>{cash(c.gross)}</td>
                  <td>{c.count === c.reported ? cash(c.fees) : 'Pending'}</td>
                  <td>{c.count === c.reported ? cash(c.gross - c.fees) : 'Pending'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            Verified credits before refunds, grouped by the collecting order’s outlet. Payouts are
            reconciled separately.
          </small>
        </section>
      )}
      {r.nrs && <Nrs base={base} x={r.nrs} operate={o.rights.includes('nrs')} />}
      {area === 'tax' && <TaxPanel {...{ r, o, base, cash }} />}
      {area === 'god' && (
        <Breakdown totals={r.totals} currency={r.currency} types={typesFor(r.bills)} />
      )}
      {o.readOnly && area === 'god' && (
        <DirectorPanel {...{ base, user, property, cash, stamp, filter }} />
      )}
      {r.pulse && <PulsePanel readOnly={o.readOnly} {...{ base, r, cash, stamp }} x={r.pulse} />}
      <div className="ov-row ov-tabs">
        {tabs.map((k) => (
          <button
            key={k}
            aria-pressed={tab === k}
            onClick={() => {
              select(k);
              view(undefined);
              find('');
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="ov-box">
        {tab === 'Payments' ? (
          <Table
            columns={['Received', 'Order', 'Record', 'Method', 'Collector', 'Amount', 'Refunded']}
            rows={r.receipts.map((x) => [
              stamp(x.at),
              x.number,
              x.dailyNumber,
              x.method,
              staff(x.collector),
              cash(x.amount),
              cash(x.refunded),
            ])}
          />
        ) : tab === 'Items sold' ? (
          <ItemCountTable zone={r.zone} items={r.items} money={cash} />
        ) : tab === 'Summary' ? (
          <Table
            columns={['Measure', 'Value']}
            rows={Object.entries(t).map(([k, v]) => [
              k,
              ['orders', 'cancelled'].includes(k) ? v : cash(v),
            ])}
          />
        ) : tab === 'Tills & handover' ? (
          <Table
            columns={[
              'Till',
              'Cashier',
              'Opened',
              'Closed',
              'Float',
              'Expected',
              'Counted',
              'Variance',
              'Day',
            ]}
            rows={r.shifts.map((x) => [
              x.registerName,
              staff(x.cashierId),
              stamp(x.openedAt),
              x.closedAt ? stamp(x.closedAt) : 'Open',
              cash(x.openingMinor),
              cash(x.expectedMinor),
              cash(x.countedMinor),
              cash(
                x.countedMinor == null || x.expectedMinor == null
                  ? null
                  : x.countedMinor - x.expectedMinor,
              ),
              x.businessDay.status,
            ])}
          />
        ) : (
          <>
            <input
              type="search"
              placeholder="Search order, staff, label or item"
              aria-label="Search orders"
              value={query}
              onChange={(e) => find(e.target.value)}
            />{' '}
            {rows.length} orders
            <Table
              columns={[
                'Order / record',
                'Order and payment',
                'Outlet',
                'Destination',
                'Staff',
                'State',
                'Total',
                'Due',
              ]}
              rows={rows.map((b) => [
                <button
                  onClick={() => {
                    view(b);
                    more(1);
                  }}
                >
                  {b.number} · {b.dailyNumber}
                </button>,
                <OrderTimes order={{ ...b, placedAt: b.at }} zone={o.zone} />,
                b.outlet,
                b.destination,
                b.split ? (
                  <div>
                    <strong>
                      Ordered by {b.orderedBy || 'Unknown'} · {b.splitSource}
                    </strong>
                    {b.parts?.length ? (
                      b.parts.map((p) => (
                        <div key={p.code}>
                          {p.outlet} · {p.staff ? 'Credited to ' + p.staff : 'Awaiting assignment'}
                        </div>
                      ))
                    ) : (
                      <div>
                        {b.outlet} · {staff(b.staff)}
                      </div>
                    )}
                  </div>
                ) : (
                  staff(b.staff)
                ),
                b.status + ' ' + labels(b),
                cash(b.amount),
                cash(b.due),
              ])}
            />
          </>
        )}
      </div>
      {detail && (
        <dialog
          className="ov-detail"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => view(undefined)}
        >
          <button onClick={() => view(undefined)}>Close</button>
          <h2>
            {detail.number} · {labels(detail)}
          </h2>
          <p>
            {detail.destination} · {detail.method} · {cash(detail.amount)} · VAT {cash(detail.vat)}{' '}
            · Credits {cash(detail.credit)}
          </p>
          <OrderTimes order={{ ...detail, placedAt: detail.at }} zone={o.zone} />
          {detail.split && (
            <p>
              Ordered by {detail.orderedBy || 'Unknown'} · {detail.splitSource}
            </p>
          )}
          {detail.parts && (
            <Table
              columns={['Outlet', 'Credited to', 'Record', 'Sale', 'Due']}
              rows={detail.parts.map((p) => [
                p.outlet,
                p.staff || 'Awaiting assignment',
                p.code,
                cash(p.net),
                cash(p.due),
              ])}
            />
          )}
          <Table
            columns={['Item', 'Promo', 'Qty', 'Status', 'Price']}
            rows={(detail.lines ?? []).map((i) => [
              i.product,
              i.promotion,
              i.qty,
              i.status,
              cash(i.amount),
            ])}
          />
          {area === 'transactions' && detail.ref && (
            <>
              {new URLSearchParams(filter).get('archived') !== 'yes' &&
                !detail.split &&
                detail.method &&
                detail.printOutletId &&
                detail.currency && (
                  <PaidReversals
                    key={detail.ref}
                    property={property}
                    onSuccess={say}
                    order={{
                      id: detail.ref,
                      number: detail.number,
                      status: detail.status,
                      paymentState: detail.clockState === 'Paid' ? 'paid' : null,
                      paymentMethod: detail.method,
                      totalMinor: detail.amount,
                      financialRevision: detail.financialRevision,
                      currency: detail.currency,
                      outletId: detail.printOutletId,
                    }}
                  />
                )}
              {new URLSearchParams(filter).get('archived') !== 'yes' && !o.readOnly && (
                <>
                  {pos && detail.printOutletId && (
                    <PrintOrder
                      key={detail.ref}
                      outletId={detail.printOutletId}
                      reference={detail.ref}
                      label="Print transaction"
                    />
                  )}
                  <button onClick={() => act(true)}>Manage order</button>
                </>
              )}
            </>
          )}
          {area === 'transactions' && detail.ref && detail.canViewChanges && (
            <>
              <h3>Change history</h3>
              {history.error?.message}
              {history.data?.entries.length === 0 && 'No recorded changes.'}
              {history.data?.entries.map((x, i) => (
                <section key={i}>
                  <b>
                    {x.title} · {x.by}
                  </b>{' '}
                  · {stamp(x.at)}
                  <p>{x.reason}</p>
                  {x.changes.map((c, j) => (
                    <div key={j}>
                      {c.label} · {c.before ?? '—'} → {c.after ?? '—'}
                    </div>
                  ))}
                </section>
              ))}
              {page > 1 && <button onClick={() => more(page - 1)}>Previous</button>}
              {history.data?.next && <button onClick={() => more(page + 1)}>Next</button>}
            </>
          )}
          {manage && !o.readOnly && (
            <TransactionPanel
              property={property}
              sites={
                o.outlets.filter((s) => s.name === detail.outlet).length
                  ? o.outlets.filter((s) => s.name === detail.outlet)
                  : o.outlets
              }
              operator={user}
              initialNumber={detail.number}
              close={() => act(false)}
              onSaved={() => window.location.reload()}
            />
          )}
        </dialog>
      )}
    </>
  );
}
export function Table({ columns, rows }: { columns: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="ov-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{v ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>No matching records.</p>}
    </div>
  );
}

type Totals = Record<string, number>;
type BreakdownRow = { label: string; count: number; amount: number };
function typesFor(bills: Data['bills']) {
  const groups = new Map<string, BreakdownRow>();
  for (const b of bills) {
    const label = transactionLabel({ ...b, method: b.method ?? 'Unknown', due: b.due ?? 0 });
    const row = groups.get(label) ?? { label, count: 0, amount: 0 };
    row.count++;
    row.amount += b.amount;
    groups.set(label, row);
  }
  return [...groups.values()];
}
function Breakdown({
  totals,
  currency,
  types,
  expanded = false,
}: {
  totals: Totals;
  currency: string;
  types: BreakdownRow[];
  expanded?: boolean;
}) {
  const names: Record<string, string> = {
    orders: 'Orders',
    cancelled: 'Voided, cancelled or expired',
    sales: 'Sales after credits',
    cash: 'Cash collected',
    terminal: 'POS terminal',
    transfer: 'Bank transfers',
    online: 'Online payments',
    room: 'Room postings',
    payout: 'Cash paid out',
    refunded: 'Refunds',
    net: 'Net collected',
    outstanding: 'Outstanding',
    vat: 'VAT',
    service: 'Service charge',
    credits: 'Credits and discounts',
    covered: 'Executive · covered',
    review: 'Executive · pending review',
    disputed: 'Executive · disputed',
    waste: 'Executive · waste',
  };
  const cash = (n: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(n / 100);
  return (
    <details className="ov-card god-ledger" open={expanded}>
      <summary>Transaction breakdown · sales, collections and Executive orders</summary>
      <p>
        Collections follow the receipt date. Room postings and Executive orders are separate from
        cash collected. Split bills use the outlet’s share.
      </p>
      <Table
        columns={['Transaction', 'Count or amount']}
        rows={Object.keys(names).map((k) => [
          names[k],
          ['orders', 'cancelled'].includes(k) ? (totals[k] ?? 0) : cash(totals[k] ?? 0),
        ])}
      />
      <h3>Orders by type, method and status</h3>
      <Table
        columns={['Type · method · status', 'Records', 'Order value']}
        rows={types.map((t) => [t.label.replaceAll('_', ' '), t.count, cash(t.amount)])}
      />
    </details>
  );
}
function AllTime({
  base,
  outlet,
  user,
  zone,
}: {
  base: string;
  outlet: string;
  user: string;
  zone: string;
}) {
  const url = base + '/lifetime' + (outlet ? '?outlet=' + encodeURIComponent(outlet) : '');
  const q = useQuery({
    queryKey: [user, url],
    queryFn: () =>
      api<{
        start: string;
        end: string;
        totals: Totals;
        currency: string;
        types: BreakdownRow[];
        years: { year: number; totals: Totals }[];
      }>(url),
    retry: false,
    gcTime: 0,
  });
  const d = q.data;
  const cash = (v?: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: d?.currency ?? 'NGN' }).format(
      (v ?? 0) / 100,
    );
  const date = (s: string) => new Date(s).toLocaleString('en-GB', { timeZone: zone });
  return (
    <>
      <div className="god-years">
        <strong>Annual totals · {zone}</strong>
        <button onClick={() => void q.refetch()} disabled={q.isFetching}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : !d ? (
        <p>Preparing all years…</p>
      ) : !d.years.length ? (
        <p>No live transactions for this selection.</p>
      ) : (
        <>
          <p>
            {date(d.start)} – {date(d.end)} · {zone} · Live records only
          </p>
          <Table
            columns={['Year', 'Orders', 'Sales', 'Net collected', 'Outstanding', 'VAT']}
            rows={d.years.map(({ year, totals: t }) => [
              year,
              t.orders,
              cash(t.sales),
              cash(t.net),
              cash(t.outstanding),
              cash(t.vat),
            ])}
          />
          <Breakdown {...d} expanded />
        </>
      )}
    </>
  );
}
