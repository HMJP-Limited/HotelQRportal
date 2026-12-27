import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CircleAlert,
  CreditCard,
  Download,
  Info,
  Package,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import type { CurrencyCode, SystemFinanceQuery, SystemFinanceReport } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { AdminDialog } from './dialog.js';
import { formatOverviewMoney } from './system-overview.js';
import './system-finance.css';

type Property = {
  id: string;
  name: string;
  baseCurrency: string;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
};
export const financeDay = (ago = 0) =>
  new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
export function financeMoney(value: string, currency: string) {
  const amount = BigInt(value);
  return `${amount < 0n ? '−' : ''}${formatOverviewMoney((amount < 0n ? -amount : amount).toString(), currency)}`;
}
const count = (value: number) => value.toLocaleString('en-GB');
const name = (names: Record<string, string>) =>
  names.en ?? names['en-NG'] ?? Object.values(names)[0] ?? 'Outlet';
const human = (value: string) => value.replaceAll('_', ' ');
const date = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
export function financeCsv(report: SystemFinanceReport) {
  const rows: Array<Array<string | number>> = [
    ['HotelQR financial summary'],
    ['From (UTC)', report.from],
    ['To (UTC, inclusive)', report.to],
    ['Currency', report.currency],
    ['Snapshot', report.generatedAt],
    ['Properties', report.scope.propertyCount],
    ['Outlets', report.scope.outletCount],
    ['Metric', 'Amount (minor units)'],
    ['Completed order value', report.totals.completedOrderValueMinor],
    ['Captured payments before refund adjustments', report.totals.capturedMinor],
    [
      'Recorded refund adjustments on selected captures (including pending)',
      report.totals.refundAdjustmentsMinor,
    ],
    ['Capture balance after recorded adjustments', report.totals.retainedCaptureMinor],
    ['Approved expenses incurred in period', report.totals.approvedExpenseMinor],
    ['Verified item-cost subtotal', report.totals.knownItemCostMinor],
    ['Missing cost lines', report.totals.missingCostLines],
    ['Unverified cost-currency lines', report.totals.unverifiedCostCurrencyLines],
    ['Unallocated property expenses', report.unallocatedExpenseMinor],
    [],
    [
      'Outlet',
      'Property',
      'Completed orders',
      'Completed value (minor)',
      'Captured (minor)',
      'Approved expenses (minor)',
    ],
    ...report.outlets.map((o) => [
      o.name,
      o.propertyName,
      o.completedOrders,
      o.completedOrderValueMinor,
      o.capturedMinor,
      o.expenseMinor,
    ]),
    [],
    ['Expense category', 'Property', 'Entries', 'Amount (minor)'],
    ...report.categories.map((c) => [c.name, c.propertyName, c.count, c.amountMinor]),
    [],
    ['Payment method', 'Captures', 'Captured (minor)', 'Recorded refund adjustments (minor)'],
    ...report.paymentMethods.map((m) => [
      m.method,
      m.count,
      m.capturedMinor,
      m.refundAdjustmentsMinor,
    ]),
    [],
    [
      'Date (UTC)',
      'Captured (minor)',
      'Completed order value (minor)',
      'Approved expenses (minor)',
    ],
    ...report.daily.map((d) => [
      d.date,
      d.capturedMinor,
      d.completedOrderValueMinor,
      d.expenseMinor,
    ]),
    [],
    ['Cash closeout metric', 'Value'],
    ['Closeouts in period', report.cash.closeoutCount],
    ['Closeouts with variance', report.cash.varianceCount],
    ['Net variance (minor)', report.cash.varianceMinor],
    ['Shortages (minor)', report.cash.shortagesMinor],
    ['Surpluses (minor)', report.cash.surplusesMinor],
    [],
    [
      'Notes',
      'Currencies are not combined. Captured payments and completed order value measure different events. Refund adjustments reflect the current recorded balance of payments captured in the period, including pending refunds. This is not a net-profit statement. Budget details are not included in this summary export.',
    ],
  ];
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            let cell = String(value);
            if (
              (/^[=+\-@]/.test(cell.trimStart()) || /^[\t\r\n]/.test(cell)) &&
              !/^-?\d+$/.test(cell)
            )
              cell = "'" + cell;
            return '"' + cell.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
async function fetchReport(path: string, signal: AbortSignal) {
  const controller = new AbortController(),
    abort = () => controller.abort();
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 18000);
  try {
    return await ownerApi<
      SystemFinanceReport & {
        checks?: { number: string; issues: string[]; count: number }[];
        hotelDay?: {
          timeZone: string;
          netRevenueMinor: number;
          grossProfitMinor: number | null;
          operatingEstimateMinor: number | null;
          salesMinor: number;
        };
      }
    >(path, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export function SystemFinancePage({
  properties,
  staffOrigin,
}: {
  properties: Property[];
  staffOrigin: string;
}) {
  const [query, setQuery] = useState<SystemFinanceQuery>({
    from: financeDay(29),
    to: financeDay(),
    currency: (properties[0]?.baseCurrency ?? 'NGN') as CurrencyCode,
    budgetPage: 1,
  });
  const [preset, setPreset] = useState('30');
  const [draftFrom, setFrom] = useState(query.from),
    [draftTo, setTo] = useState(query.to),
    [rangeError, setRangeError] = useState('');
  const [basis, setBasis] = useState(false),
    [search, setSearch] = useState(''),
    [outletPage, setOutletPage] = useState(0);
  const params = new URLSearchParams(
    Object.entries(query)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
  const report = useQuery({
    queryKey: ['owner-system-finance', query],
    queryFn: ({ signal }) => fetchReport(`/api/v1/superadmin/finance?${params}`, signal),
    placeholderData: (previous) => previous,
    retry: 1,
    refetchInterval: 60000,
  });
  const data = report.data,
    currency = data?.currency ?? query.currency;
  const money = (value = '0') => financeMoney(value, currency);
  const patch = (values: Partial<SystemFinanceQuery>) => {
    setOutletPage(0);
    setQuery((current) => ({ ...current, ...values, budgetPage: values.budgetPage ?? 1 }));
  };
  const staff = (path: string) => `${staffOrigin.replace(/\/$/, '')}${path}`;
  function choosePreset(days: string) {
    setPreset(days);
    setRangeError('');
    if (days !== 'custom') {
      const from = financeDay(Number(days) - 1),
        to = financeDay();
      setFrom(from);
      setTo(to);
      patch({ from, to });
    }
  }
  function applyRange(event: FormEvent) {
    event.preventDefault();
    if (
      !draftFrom ||
      !draftTo ||
      draftFrom > draftTo ||
      draftTo > financeDay() ||
      Date.parse(draftTo) - Date.parse(draftFrom) >= 366 * 86400000
    ) {
      setRangeError('Choose an ordered range of at most 366 days, ending today or earlier.');
      return;
    }
    setRangeError('');
    setPreset('custom');
    patch({ from: draftFrom, to: draftTo });
  }
  const scopedOutlets = properties.find((p) => p.id === query.propertyId)?.outlets ?? [];
  const visibleOutlets = (data?.outlets ?? []).filter((o) =>
    `${o.name} ${o.propertyName}`.toLowerCase().includes(search.toLowerCase()),
  );
  const outletPages = Math.max(1, Math.ceil(visibleOutlets.length / 8)),
    currentOutletPage = Math.min(outletPage, outletPages - 1);
  const costGaps =
    (data?.totals.missingCostLines ?? 0) + (data?.totals.unverifiedCostCurrencyLines ?? 0);
  const ready = Boolean(data) && !report.isPlaceholderData && !report.isError;
  function download() {
    if (!data || !ready) return;
    const url = URL.createObjectURL(
      new Blob([financeCsv(data)], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `hotelqr-finance-${data.from}-${data.to}-${data.currency}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="owner-page system-overview system-finance" aria-busy={report.isFetching}>
      <header className="sys-heading">
        <div>
          <span className="sys-eyebrow">
            <span /> FINANCIAL CONTROL ·{' '}
            {data?.scope.propertyId ? 'PROPERTY REPORT' : 'ENTIRE HOTEL SYSTEM'}
          </span>
          <h1>Finance overview</h1>
          <p>A clear financial picture across your properties, outlets and payment channels.</p>
        </div>
        <div className="fin-heading-actions">
          <button type="button" onClick={() => setBasis(true)}>
            <Info />
            Report basis
          </button>
          <button type="button" disabled={!ready || report.isFetching} onClick={download}>
            <Download />
            Export summary
          </button>
          <button
            type="button"
            aria-label="Refresh financial report"
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
          >
            <RefreshCw />
          </button>
        </div>
      </header>
      <section className="fin-report-controls" aria-label="Financial report filters">
        <div className="fin-scope-controls">
          <label>
            Property
            <select
              aria-label="Financial property"
              value={query.propertyId ?? ''}
              onChange={(event) =>
                patch({ propertyId: event.target.value || undefined, outletId: undefined })
              }
            >
              <option value="">All properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Outlet
            <select
              aria-label="Financial outlet"
              disabled={!query.propertyId}
              value={query.outletId ?? ''}
              onChange={(event) => patch({ outletId: event.target.value || undefined })}
            >
              <option value="">All outlets</option>
              {scopedOutlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {name(o.nameI18n)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Currency
            <select
              aria-label="Financial currency"
              value={query.currency}
              onChange={(event) => patch({ currency: event.target.value as CurrencyCode })}
            >
              {[
                ...new Set([
                  query.currency,
                  ...(data?.availableCurrencies ?? properties.map((p) => p.baseCurrency)),
                ]),
              ]
                .sort()
                .map((code) => (
                  <option key={code}>{code}</option>
                ))}
            </select>
          </label>
        </div>
        <div className="fin-period-row">
          <div className="sys-period" role="group" aria-label="Financial period">
            {[
              ['7', '7 days'],
              ['30', '30 days'],
              ['90', '90 days'],
              ['custom', 'Custom'],
            ].map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={preset === id}
                onClick={() => choosePreset(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <form onSubmit={applyRange} className="fin-date-form">
              <label>
                From
                <input
                  aria-label="Financial start date"
                  type="date"
                  required
                  max={financeDay()}
                  value={draftFrom}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </label>
              <label>
                To
                <input
                  aria-label="Financial end date"
                  type="date"
                  required
                  max={financeDay()}
                  value={draftTo}
                  onChange={(event) => setTo(event.target.value)}
                />
              </label>
              <button type="submit">Apply dates</button>
            </form>
          )}
          <span className="fin-time-basis">
            <CalendarDays />
            Reporting days: UTC · inclusive
          </span>
        </div>
        {rangeError && (
          <p className="fin-error" role="alert">
            {rangeError}
          </p>
        )}
      </section>
      {report.isError && (
        <div className="fin-error-banner" role="alert">
          <CircleAlert />
          <div>
            <strong>The financial report could not load.</strong>
            <p>
              {data
                ? 'The previous snapshot remains visible and may be out of date.'
                : 'Financial figures are unavailable; no zero totals have been assumed.'}
            </p>
          </div>
          <button type="button" onClick={() => void report.refetch()}>
            Retry report
          </button>
        </div>
      )}
      <div className="sys-scope-strip fin-snapshot" role="status">
        <span>
          <Building2 />
          {data
            ? `${data.scope.propertyCount} ${data.scope.propertyCount === 1 ? 'property' : 'properties'} · ${data.scope.outletCount} outlets · ${date(data.from)} – ${date(data.to)}`
            : 'Preparing the system-wide report…'}
        </span>
        <span>
          {report.isPlaceholderData
            ? 'Updating filters · showing the previous report'
            : report.isFetching
              ? 'Refreshing financial snapshot…'
              : data
                ? `${currency} only · snapshot ${new Date(data.generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
                : 'Awaiting data'}
        </span>
      </div>
      {!data && !report.isError && <LoadingSkeleton label="Loading finance overview…" />}
      {data && (
        <>
          {data.checks && (
            <details className="sys-reconciliation">
              <summary>Order reconciliation · {data.checks[0]?.count ?? 0} to review</summary>
              <p>
                Orders placed in this period and currency. Checks cover active items, adjustments,
                VAT and payment balances. Original records are preserved.
              </p>
              {data.checks.length > 0 && (
                <>
                  <p>Most recent 25 exceptions</p>
                  <ul>
                    {data.checks.map((c, i) => (
                      <li key={i}>
                        <strong>{c.number}</strong> · {c.issues.join(' · ')}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </details>
          )}
          {data.hotelDay && (
            <>
              <h2>Hotel day · {data.hotelDay.timeZone}</h2>
              <section className="sys-kpis" aria-label="Hotel trading results">
                <FinanceKpi
                  label="Delivered sales"
                  amount={String(data.hotelDay.salesMinor)}
                  currency={currency}
                  detail="Local delivery date"
                />
                <FinanceKpi
                  label="Net revenue"
                  amount={String(data.hotelDay.netRevenueMinor)}
                  currency={currency}
                  detail="Excludes VAT, service and tips"
                />
                <FinanceKpi
                  label="Gross profit"
                  amount={String(data.hotelDay.grossProfitMinor ?? 0)}
                  unavailable={data.hotelDay.grossProfitMinor == null}
                  currency={currency}
                  detail="Requires verified item costs"
                />
                <FinanceKpi
                  label="Operating contribution"
                  amount={String(data.hotelDay.operatingEstimateMinor ?? 0)}
                  unavailable={data.hotelDay.operatingEstimateMinor == null}
                  currency={currency}
                  detail="After approved expenses"
                />
              </section>
              <h2>Financial statement · UTC</h2>
            </>
          )}
          <section className="sys-kpis" aria-label="System financial totals">
            <FinanceKpi
              label="Completed order value"
              amount={data.totals.completedOrderValueMinor}
              currency={currency}
              detail={`${count(data.totals.completedOrders)} completed orders · delivery date`}
              primary
            />
            <FinanceKpi
              label="Captured payments"
              amount={data.totals.capturedMinor}
              currency={currency}
              detail={`${count(data.totals.captureCount)} captures · before refund adjustments`}
            />
            <FinanceKpi
              label="Approved expenses"
              amount={data.totals.approvedExpenseMinor}
              currency={currency}
              detail={`${count(data.totals.expenseCount)} approved entries · incurred date`}
            />
            <FinanceKpi
              label="Verified item costs"
              amount={data.totals.knownItemCostMinor}
              currency={currency}
              detail={
                costGaps
                  ? `${count(costGaps)} item lines have incomplete cost data`
                  : `${count(data.totals.costedLines)} lines with a matched cost currency`
              }
              unavailable={costGaps > 0 && data.totals.costedLines === 0}
            />
          </section>
          {(costGaps > 0 ||
            data.exceptions.refundPending > 0 ||
            data.exceptions.compensatedOrders > 0) && (
            <div className="fin-review-banner">
              <CircleAlert />
              <div>
                <strong>Keep these figures in context</strong>
                <p>
                  {costGaps > 0 &&
                    `${count(costGaps)} item-cost ${costGaps === 1 ? 'line needs' : 'lines need'} review. `}
                  {data.exceptions.refundPending > 0 &&
                    `${count(data.exceptions.refundPending)} ${data.exceptions.refundPending === 1 ? 'refund is' : 'refunds are'} pending or awaiting confirmation. `}
                  {data.exceptions.compensatedOrders > 0 &&
                    `${count(data.exceptions.compensatedOrders)} completed ${data.exceptions.compensatedOrders === 1 ? 'order has' : 'orders have'} compensation or adjustments. `}
                  Order value and captured payments measure different events.
                </p>
              </div>
              <button type="button" onClick={() => setBasis(true)}>
                View report basis <ArrowRight />
              </button>
            </div>
          )}
          <div className="sys-analytics-grid fin-analytics">
            <FinanceCard
              title="Financial activity"
              subtitle={`${currency} · payments captured and approved expenses incurred`}
            >
              <FinancialChart daily={data.daily} currency={currency} />
            </FinanceCard>
            <FinanceCard
              title="Payment position"
              subtitle="Payments captured in the selected reporting period"
            >
              <dl className="sys-money">
                <div>
                  <dt>
                    Captured before adjustments
                    <small>{count(data.totals.captureCount)} payment captures</small>
                  </dt>
                  <dd>{money(data.totals.capturedMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Recorded refund adjustments
                    <small>Current recorded amounts on these captures</small>
                  </dt>
                  <dd>{money(data.totals.refundAdjustmentsMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Balance after adjustments<small>Capture cohort balance at this snapshot</small>
                  </dt>
                  <dd>{money(data.totals.retainedCaptureMinor)}</dd>
                </div>
              </dl>
              <p className="sys-fine-print fin-panel-note">
                Refund adjustments can include pending refunds and changes recorded after the
                selected dates. This balance is neither period cash flow nor net profit.
              </p>
            </FinanceCard>
          </div>
          <FinanceCard
            title="Outlet financial performance"
            subtitle={`${currency} only · all matching outlets, including those with no activity`}
            action={
              <a className="sys-text-link" href={staff('/finance')}>
                Open finance workspace <ArrowUpRight />
              </a>
            }
          >
            <div className="sys-outlet-tools">
              <label className="sys-search">
                <Search />
                <input
                  aria-label="Find a financial outlet"
                  placeholder="Find an outlet or property…"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setOutletPage(0);
                  }}
                />
              </label>
              <span>{count(visibleOutlets.length)} outlets</span>
            </div>
            <div
              className="sys-table-scroll"
              role="region"
              aria-label="Outlet financial performance table"
              tabIndex={0}
            >
              <table className="sys-outlet-table fin-outlet-table">
                <thead>
                  <tr>
                    <th>Outlet / property</th>
                    <th>Completed orders</th>
                    <th>
                      Completed value<small>By delivery date</small>
                    </th>
                    <th>
                      Captured payments<small>Before refund adjustments</small>
                    </th>
                    <th>
                      Approved expenses<small>By incurred date</small>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOutlets
                    .slice(currentOutletPage * 8, currentOutletPage * 8 + 8)
                    .map((o) => (
                      <tr key={o.id}>
                        <td>
                          <strong>{o.name}</strong>
                          <small>{o.propertyName}</small>
                        </td>
                        <td>{count(o.completedOrders)}</td>
                        <td>{money(o.completedOrderValueMinor)}</td>
                        <td>{money(o.capturedMinor)}</td>
                        <td>{money(o.expenseMinor)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {!visibleOutlets.length && (
              <p className="sys-empty">
                {data.outlets.length
                  ? 'No outlets match this search.'
                  : 'There are no outlets in this scope.'}
              </p>
            )}
            <div className="sys-table-footer">
              <span>
                Property-level expenses without an outlet:{' '}
                <strong>{money(data.unallocatedExpenseMinor)}</strong>. These are included in
                approved expenses above.
              </span>
              {outletPages > 1 && (
                <div>
                  <button
                    type="button"
                    aria-label="Previous financial outlets"
                    disabled={currentOutletPage === 0}
                    onClick={() => setOutletPage(currentOutletPage - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    {currentOutletPage + 1} / {outletPages}
                  </span>
                  <button
                    type="button"
                    aria-label="Next financial outlets"
                    disabled={currentOutletPage === outletPages - 1}
                    onClick={() => setOutletPage(currentOutletPage + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </FinanceCard>
          <div className="sys-bottom-grid">
            <FinanceCard
              title="Payment channels"
              subtitle="Captured payments by recorded payment method"
            >
              <div className="fin-channel-list">
                {data.paymentMethods.map((m) => (
                  <div key={m.method}>
                    <span className="fin-channel-icon">
                      <CreditCard />
                    </span>
                    <div>
                      <strong>{human(m.method)}</strong>
                      <small>
                        {count(m.count)} captures · {money(m.refundAdjustmentsMinor)} in recorded
                        refund adjustments
                      </small>
                    </div>
                    <strong>{money(m.capturedMinor)}</strong>
                  </div>
                ))}
              </div>
              {!data.paymentMethods.length && (
                <p className="sys-empty">
                  No payments were captured in this currency during the selected period.
                </p>
              )}
            </FinanceCard>
            <FinanceCard
              title="Expense categories"
              subtitle="Approved expenses incurred in the reporting period"
            >
              <div className="fin-category-list">
                {data.categories.map((c) => (
                  <div key={c.id}>
                    <div>
                      <span>
                        <strong>{c.name}</strong>
                        <small>
                          {c.propertyName} · {count(c.count)} entries
                        </small>
                      </span>
                      <strong>{money(c.amountMinor)}</strong>
                    </div>
                    <div className="fin-progress">
                      <i
                        style={{
                          width:
                            BigInt(data.totals.approvedExpenseMinor) > 0n
                              ? `${Number((BigInt(c.amountMinor) * 10000n) / BigInt(data.totals.approvedExpenseMinor)) / 100}%`
                              : '0%',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {!data.categories.length && (
                <p className="sys-empty">
                  No approved expenses in this currency during the selected period.
                </p>
              )}
            </FinanceCard>
          </div>
          <div className="sys-bottom-grid">
            <FinanceCard
              title="Item-cost coverage"
              subtitle="Recorded costs for items on completed orders"
            >
              <div className="fin-cost-total">
                <Package />
                <div>
                  <span>Verified cost subtotal</span>
                  <strong>{money(data.totals.knownItemCostMinor)}</strong>
                </div>
              </div>
              <dl className="sys-stats fin-cost-stats">
                <div>
                  <dt>Verified cost-currency lines</dt>
                  <dd>{count(data.totals.costedLines)}</dd>
                </div>
                <div>
                  <dt>Missing or invalid cost lines</dt>
                  <dd>{count(data.totals.missingCostLines)}</dd>
                </div>
                <div>
                  <dt>Unverified cost currency</dt>
                  <dd>{count(data.totals.unverifiedCostCurrencyLines)}</dd>
                </div>
              </dl>
              <p className="sys-fine-print">
                Legacy costs without a currency stamp stay unverified. New orders preserve the cost
                currency. Voided, cancelled, rejected and unavailable item lines are excluded. No
                profit estimate is derived from incomplete costs.
              </p>
            </FinanceCard>
            <FinanceCard
              title="Cash reconciliation"
              subtitle="Cash days closed during the selected UTC dates"
            >
              <dl className="sys-money">
                <div>
                  <dt>
                    Recorded shortages
                    <small>
                      {count(data.cash.varianceCount)} closeouts with a non-zero variance
                    </small>
                  </dt>
                  <dd>{money(data.cash.shortagesMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Recorded surpluses
                    <small>{count(data.cash.closeoutCount)} closeouts in the selected period</small>
                  </dt>
                  <dd>{money(data.cash.surplusesMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Net closeout variance<small>Surpluses less shortages</small>
                  </dt>
                  <dd className={BigInt(data.cash.varianceMinor) < 0n ? 'fin-negative' : ''}>
                    {money(data.cash.varianceMinor)}
                  </dd>
                </div>
              </dl>
              <p className="sys-fine-print fin-panel-note">
                {count(data.exceptions.openCashDays)} cash days are currently open in this currency,
                across all dates.
              </p>
            </FinanceCard>
          </div>
          <FinanceCard
            title="Budget position"
            subtitle="Overlapping budgets · each measured over its full own period"
            action={
              <a className="sys-text-link" href={staff('/finance')}>
                Manage budgets <ArrowUpRight />
              </a>
            }
          >
            <div className="fin-budget-grid">
              {data.budgets.items.map((b) => {
                const limit = BigInt(b.amountMinor),
                  spent = BigInt(b.spentMinor),
                  percent = limit > 0n ? Number((spent * 100n) / limit) : null;
                return (
                  <article key={b.id} className="fin-budget">
                    <div className="fin-budget-heading">
                      <h3>{b.name}</h3>
                      <span className={BigInt(b.remainingMinor) < 0n ? 'fin-negative' : ''}>
                        {percent === null ? 'No limit' : `${percent}% used`}
                      </span>
                    </div>
                    <p>
                      {b.propertyName} · {b.outletName ?? 'All property outlets'} ·{' '}
                      {b.categoryName ?? 'All categories'}
                    </p>
                    <span className="fin-budget-dates">
                      {date(b.from)} – {date(b.to)}
                    </span>
                    <div className="fin-progress">
                      <i
                        className={spent > limit ? 'is-over' : ''}
                        style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }}
                      />
                    </div>
                    <div className="fin-budget-values">
                      <span>
                        <small>Approved spend</small>
                        <strong>{money(b.spentMinor)}</strong>
                      </span>
                      <span>
                        <small>Budget</small>
                        <strong>{money(b.amountMinor)}</strong>
                      </span>
                    </div>
                    <span className="fin-budget-remaining">
                      {BigInt(b.remainingMinor) < 0n ? 'Over budget' : 'Remaining'}:{' '}
                      {money(
                        BigInt(b.remainingMinor) < 0n
                          ? (-BigInt(b.remainingMinor)).toString()
                          : b.remainingMinor,
                      )}
                    </span>
                  </article>
                );
              })}
            </div>
            {!data.budgets.items.length && (
              <p className="sys-empty">No budgets in this currency overlap the selected dates.</p>
            )}
            <div className="sys-table-footer">
              <span>
                Property budgets include all their outlets, even when this report filters one
                outlet. Overlapping budgets are shown individually and are not added together.
              </span>
              {data.budgets.pageCount > 1 && (
                <div>
                  <button
                    type="button"
                    aria-label="Previous budgets"
                    disabled={data.budgets.page === 1 || report.isFetching}
                    onClick={() => patch({ budgetPage: data.budgets.page - 1 })}
                  >
                    Previous
                  </button>
                  <span>
                    {data.budgets.page} / {data.budgets.pageCount}
                  </span>
                  <button
                    type="button"
                    aria-label="Next budgets"
                    disabled={data.budgets.page >= data.budgets.pageCount || report.isFetching}
                    onClick={() => patch({ budgetPage: data.budgets.page + 1 })}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </FinanceCard>
          <FinanceCard
            title="Financial follow-up"
            subtitle={`${currency} · outstanding items across all dates, except failed payments in the reporting period`}
          >
            <div className="fin-follow-up">
              {[
                [
                  data.exceptions.pendingPayments,
                  'Pending / authorised payments',
                  money(data.exceptions.pendingPaymentMinor),
                ],
                [
                  data.exceptions.expenseApprovals,
                  'Expense approvals',
                  money(data.exceptions.expenseApprovalMinor),
                ],
                [
                  data.exceptions.refundPending,
                  'Refunds awaiting confirmation',
                  'Current payment status',
                ],
                [
                  data.exceptions.failedPayments,
                  'Failed payments',
                  'Updated within the reporting period',
                ],
              ].map(([n, label, detail]) => (
                <a key={String(label)} href={staff('/finance')}>
                  <strong>{count(Number(n))}</strong>
                  <span>
                    {label}
                    <small>{detail}</small>
                  </span>
                  <ArrowUpRight />
                </a>
              ))}
            </div>
          </FinanceCard>
          <p className="sys-report-note">
            Scope includes only properties and outlets authorized to your hotel owner account.
            Monetary totals stay in {currency}; no exchange-rate conversion or mixed-currency total
            is applied. UTC dates are inclusive. Completed order value can include taxes, service
            charges and tips; it is not net sales or profit. Test orders and their linked payment
            captures are excluded. Approved expenses are grouped by incurred date. The summary is
            read-only; transactions and approvals are managed in the finance workspace.
          </p>
        </>
      )}
      {basis && (
        <AdminDialog title="Financial report basis" drawer close={() => setBasis(false)}>
          <div className="fin-basis">
            <p>
              This report uses one currency at a time and inclusive UTC calendar dates so properties
              can be compared on the same basis.
            </p>
            <section>
              <h3>Completed order value</h3>
              <p>
                Orders currently marked delivered, completed or completed with compensation,
                selected by delivery timestamp. The recorded total can include taxes, service
                charges and tips. Compensation does not necessarily rewrite the order total.
              </p>
            </section>
            <section>
              <h3>Payments and refunds</h3>
              <p>
                Captured payments are selected by capture timestamp. Recorded refund adjustments are
                the current amounts attached to those same payments, including pending adjustments
                and changes recorded later. Their remaining balance is not a period cash-flow or
                net-profit measure.
              </p>
            </section>
            <section>
              <h3>Expenses and budgets</h3>
              <p>
                Only approved expenses are included, by incurred date. Budgets are shown when they
                overlap the report dates, but each budget is compared against approved spend for its
                complete own period, outlet scope, category and currency. Overlapping budgets must
                not be summed.
              </p>
            </section>
            <section>
              <h3>Item costs</h3>
              <p>
                Costs are counted only when the recorded cost currency matches the order currency
                and the recorded cost amount is valid. Legacy currency-free costs remain unverified.
                Incomplete cost data is not treated as zero cost. No net-profit calculation is
                provided.
              </p>
            </section>
            <section>
              <h3>Cash closeouts</h3>
              <p>
                Recorded shortages and surpluses come from cash days closed within the selected
                dates. Open cash days and outstanding approvals show the current snapshot across all
                dates.
              </p>
            </section>
            <section>
              <h3>Summary export</h3>
              <p>
                The CSV includes the report’s complete monetary summary, all matching outlets,
                expense categories, payment methods, daily values and cash closeout totals. Budget
                detail pages and individual transactions are not included.
              </p>
            </section>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
function FinanceCard({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sys-card">
      <header>
        <div>
          <div className="sys-card-title">
            <h2>{title}</h2>
          </div>
          <p>{subtitle}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
function FinanceKpi({
  label,
  amount,
  currency,
  detail,
  primary,
  unavailable,
}: {
  label: string;
  amount: string;
  currency: string;
  detail: string;
  primary?: boolean;
  unavailable?: boolean;
}) {
  const value = financeMoney(amount, currency).replace(currency, '').trim();
  return (
    <article className={`sys-kpi ${primary ? 'sys-kpi--primary' : ''}`}>
      <div>
        <span>{label}</span>
        <Wallet />
      </div>
      {unavailable ? (
        <strong className="fin-unverified">Unverified</strong>
      ) : (
        <strong className="fin-kpi-money" title={financeMoney(amount, currency)}>
          <span>{currency}</span>{' '}
          <span style={{ '--fin-money-length': value.length } as CSSProperties}>{value}</span>
        </strong>
      )}
      <p>{detail}</p>
    </article>
  );
}
function FinancialChart({
  daily,
  currency,
}: {
  daily: SystemFinanceReport['daily'];
  currency: string;
}) {
  const size = Math.max(1, Math.ceil(daily.length / 12));
  const buckets = Array.from({ length: Math.ceil(daily.length / size) }, (_, i) => {
    const rows = daily.slice(i * size, (i + 1) * size);
    return {
      from: rows[0]!.date,
      to: rows.at(-1)!.date,
      captured: rows.reduce((n, r) => n + BigInt(r.capturedMinor), 0n),
      expense: rows.reduce((n, r) => n + BigInt(r.expenseMinor), 0n),
    };
  });
  const maximum = buckets.reduce(
    (max, b) => [max, b.captured, b.expense].reduce((a, v) => (a > v ? a : v)),
    0n,
  );
  return (
    <figure className="fin-chart">
      <div className="fin-chart-legend">
        <span>
          <i />
          Captured payments
        </span>
        <span>
          <i />
          Approved expenses
        </span>
      </div>
      <span className="fin-chart-scale">
        Largest grouped amount: {financeMoney(maximum.toString(), currency)}
      </span>
      <div className="fin-chart-bars">
        {buckets.map((b) => (
          <div
            key={b.from}
            title={`${date(b.from)} – ${date(b.to)}: captured ${financeMoney(b.captured.toString(), currency)}, expenses ${financeMoney(b.expense.toString(), currency)}`}
          >
            <div className="fin-chart-track">
              <i style={{ height: `${Number((b.captured * 10000n) / (maximum || 1n)) / 100}%` }} />
              <i style={{ height: `${Number((b.expense * 10000n) / (maximum || 1n)) / 100}%` }} />
            </div>
            <small>
              {b.from.slice(8)}/{b.from.slice(5, 7)}
            </small>
          </div>
        ))}
      </div>
      <figcaption>Grouped reporting days · UTC · before refund adjustments.</figcaption>
      <details className="sys-chart-data">
        <summary>View daily financial data</summary>
        <div className="sys-table-scroll">
          <table>
            <caption>Daily financial values in {currency}</caption>
            <thead>
              <tr>
                <th>Date (UTC)</th>
                <th>Captured payments</th>
                <th>Completed order value</th>
                <th>Approved expenses</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <td>{d.date}</td>
                  <td>{financeMoney(d.capturedMinor, currency)}</td>
                  <td>{financeMoney(d.completedOrderValueMinor, currency)}</td>
                  <td>{financeMoney(d.expenseMinor, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
