import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCheck,
  CircleAlert,
  CreditCard,
  Layers3,
  Package,
  QrCode,
  Search,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { OverviewPeriod, SystemOverview } from '@hotelqr/contracts';
import type { OwnerSection } from './navigation-data.js';
import './system-overview.css';

export interface OverviewData {
  system?: SystemOverview;
  generatedAt: string;
  navigation: { staffPortalOrigin: string };
  properties: Array<{ id: string; name: string; baseCurrency: string }>;
  metrics: { pendingManagerActions: number };
  recentAudit: Array<{ id: string; action: string; actorType: string; createdAt: string }>;
}
const periods: Array<[OverviewPeriod, string]> = [
  ['24h', '24 hours'],
  ['7d', '7 days'],
  ['30d', '30 days'],
];
const number = (value: number) => new Intl.NumberFormat('en-GB').format(value);
const words = (value: string) => value.replace(/[_.-]+/g, ' ');
// All currently supported currencies have two decimal places. Keep integers exact.
export function formatOverviewMoney(minor: string, currency: string) {
  const value = BigInt(minor);
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(value / 100n)
    .map((part) =>
      part.type === 'fraction' ? (value % 100n).toString().padStart(2, '0') : part.value,
    )
    .join('');
}

export function SystemOverviewPanel({
  data,
  period,
  onPeriodChange,
  navigate,
  refreshing,
}: {
  data: OverviewData;
  period: OverviewPeriod;
  onPeriodChange: (period: OverviewPeriod) => void;
  navigate: (section: OwnerSection) => void;
  refreshing: boolean;
}) {
  const system = data.system;
  const [chosenCurrency, setCurrency] = useState('');
  const [outletSearch, setOutletSearch] = useState('');
  const [outletPage, setOutletPage] = useState(0);
  if (!system)
    return (
      <div className="owner-page">
        <h1>System overview</h1>
        <p role="status">System reporting is unavailable. Refresh to request a new snapshot.</p>
      </div>
    );
  const { coverage, orders, finance, people, inventory, service, queues } = system;
  const currencies = finance.currencies.map((c) => c.currency);
  const preferred = data.properties[0]?.baseCurrency;
  const currency = currencies.includes(chosenCurrency)
    ? chosenCurrency
    : currencies.includes(preferred ?? '')
      ? preferred!
      : (currencies[0] ?? 'NGN');
  const amounts = finance.currencies.find((c) => c.currency === currency);
  const money = (value = '0') => formatOverviewMoney(value, currency);
  const periodLabel = periods.find(([id]) => id === system.period.key)![1];
  const staff = (path: string) => `${data.navigation.staffPortalOrigin.replace(/\/$/, '')}${path}`;
  const failures = Object.values(queues).reduce((n, q) => n + q.failed, 0);
  const attention: Array<{
    label: string;
    count: number;
    detail: string;
    staffPath?: string;
    section: OwnerSection;
  }> = [
    {
      label: 'Service at risk',
      count: orders.atRiskCurrent,
      detail: 'Current orders nearing or past their lead time',
      section: 'operations',
    },
    {
      label: 'Older open orders',
      count: orders.olderOpen,
      detail: 'Placed over 24 hours ago · review separately',
      section: 'operations',
    },
    {
      label: 'Manager approvals',
      count: data.metrics.pendingManagerActions,
      detail: 'Decisions waiting in the manager workspace',
      staffPath: '/manager',
      section: 'operations',
    },
    {
      label: 'Expense approvals',
      count: finance.expenseApprovals,
      detail: 'Submitted expenses awaiting review',
      staffPath: '/finance',
      section: 'finance',
    },
    {
      label: 'Payment failures',
      count: finance.failedPaymentsInPeriod,
      detail: `Failed payments updated in the last ${periodLabel}`,
      staffPath: '/finance',
      section: 'payments/providers',
    },
    {
      label: 'Delivery exceptions',
      count: failures,
      detail: 'Print, invoice, room charge and webhook queues',
      section: 'configuration',
    },
  ];
  const flaggedAttention = attention.filter((item) => item.count > 0);
  const visibleOutlets = system.outlets.filter((o) =>
    `${o.name} ${data.properties.find((p) => p.id === o.propertyId)?.name ?? ''}`
      .toLowerCase()
      .includes(outletSearch.toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(visibleOutlets.length / 6));
  const page = Math.min(outletPage, pages - 1);
  const maximum = Math.max(1, ...orders.trend.map((p) => p.count));
  const snapshot = new Date(data.generatedAt);
  return (
    <div className="owner-page system-overview" aria-busy={refreshing}>
      <header className="sys-heading">
        <div>
          <span className="sys-eyebrow">
            <span /> ALL PROPERTIES · ALL OUTLETS
          </span>
          <h1>System overview</h1>
          <p>Your hotel, connected. A clear view of service, money, people and system activity.</p>
        </div>
        <div className="sys-report-controls">
          <div className="sys-period" role="group" aria-label="Reporting period">
            {periods.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={period === id}
                onClick={() => onPeriodChange(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="sys-snapshot" role="status">
            {refreshing
              ? `Updating snapshot…${period !== system.period.key ? ` Showing previous ${periodLabel}.` : ''}`
              : `Snapshot ${snapshot.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
          </span>
        </div>
      </header>
      <div className="sys-scope-strip">
        <span>
          <Building2 />
          {number(coverage.properties)} {coverage.properties === 1 ? 'property' : 'properties'}
        </span>
        <span>
          <Layers3 />
          {number(coverage.acceptingOutlets)} of {number(coverage.outlets)} outlets accepting orders
        </span>
        <span>
          <QrCode />
          {number(coverage.activeQrCards)} active QR cards
        </span>
        <label>
          Reporting currency
          <select
            aria-label="Reporting currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {(currencies.length ? currencies : ['NGN']).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <section className="sys-kpis" aria-label="System key figures">
        <Kpi
          icon={Wallet}
          label="Captured payments"
          value={money(amounts?.capturedPaymentsMinor)}
          detail={`Last ${periodLabel} · before refunds`}
          primary
        />
        <Kpi
          icon={ShoppingBag}
          label="Orders placed"
          value={number(orders.placed)}
          detail={`Last ${periodLabel} · ${number(orders.completed)} completed in period`}
        />
        <Kpi
          icon={Activity}
          label="In service now"
          value={number(orders.currentOpen)}
          detail={`Placed in last 24h · ${number(orders.ready)} ready`}
        />
        <Kpi
          icon={Users}
          label="Active guest sessions"
          value={number(coverage.guestSessions15m)}
          detail={`Seen in last 15 min · ${number(coverage.newSessions)} new in period`}
        />
      </section>
      <section className="sys-attention" aria-labelledby="sys-attention-title">
        <div className="sys-section-title">
          <div>
            <span className="sys-small-icon">
              <CircleAlert />
            </span>
            <h2 id="sys-attention-title">Needs attention</h2>
          </div>
          <span>
            {flaggedAttention.length
              ? `${flaggedAttention.length} areas to review`
              : 'No flagged exceptions'}
          </span>
        </div>
        {flaggedAttention.length ? (
          <div className="sys-attention-grid">
            {flaggedAttention.map((item) => {
              const content = (
                <>
                  <span className="sys-attention-count">{number(item.count)}</span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.detail}</small>
                  </span>
                  <ArrowRight />
                </>
              );
              return item.staffPath ? (
                <a key={item.label} href={staff(item.staffPath)}>
                  {content}
                </a>
              ) : (
                <button type="button" key={item.label} onClick={() => navigate(item.section)}>
                  {content}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="sys-clear">
            <CheckCheck /> No delayed current orders, older open orders, pending approvals or
            recorded delivery failures.
          </p>
        )}
      </section>
      <div className="sys-analytics-grid">
        <Card
          title="Order activity"
          subtitle={`Orders placed · last ${periodLabel}`}
          icon={Activity}
          action={<NavButton onClick={() => navigate('operations')}>Live operations</NavButton>}
        >
          <div className="sys-chart-summary">
            <strong>{number(orders.placed)}</strong>
            <span>orders placed across every outlet</span>
          </div>
          <figure className="sys-chart" aria-label="Order volume over the reporting period">
            <div className="sys-chart-bars">
              {orders.trend.map((bucket, i) => {
                const date = new Date(bucket.from);
                const label = date.toLocaleString(
                  'en-GB',
                  system.period.key === '24h'
                    ? { hour: '2-digit', minute: '2-digit' }
                    : { day: 'numeric', month: 'short' },
                );
                return (
                  <div className="sys-chart-column" key={bucket.from}>
                    <span>{number(bucket.count)}</span>
                    <div className="sys-chart-track">
                      <div
                        className="sys-chart-bar"
                        style={{ height: `${(bucket.count / maximum) * 100}%` }}
                      />
                    </div>
                    <small>
                      {i === 0 || i === orders.trend.length - 1 || i % 2 === 0 ? label : ''}
                    </small>
                  </div>
                );
              })}
            </div>
            <figcaption>
              {new Date(system.period.from).toLocaleString('en-GB')} –{' '}
              {new Date(system.period.to).toLocaleString('en-GB')} · chart times in your browser’s
              time zone.
            </figcaption>
            <details className="sys-chart-data">
              <summary>View chart data</summary>
              <table>
                <caption>Orders placed by interval</caption>
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th>Orders</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.trend.map((b) => (
                    <tr key={b.from}>
                      <td>{new Date(b.from).toLocaleString('en-GB')}</td>
                      <td>{new Date(b.to).toLocaleString('en-GB')}</td>
                      <td>{b.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </figure>
        </Card>
        <Card
          title="Money at a glance"
          subtitle={`${currency} only · last ${periodLabel}`}
          icon={CreditCard}
          action={<NavButton onClick={() => navigate('finance')}>Finance</NavButton>}
        >
          <dl className="sys-money">
            <div>
              <dt>
                Captured payments <small>Before refunds</small>
              </dt>
              <dd>{money(amounts?.capturedPaymentsMinor)}</dd>
            </div>
            <div>
              <dt>
                Completed order value <small>Delivered in the reporting period</small>
              </dt>
              <dd>{money(amounts?.completedOrderValueMinor)}</dd>
            </div>
            <div>
              <dt>
                Approved expenses <small>Incurred on UTC calendar dates in period</small>
              </dt>
              <dd>{money(amounts?.approvedExpensesMinor)}</dd>
            </div>
          </dl>
          <div className="sys-money-footer">
            <span>
              <strong>{number(finance.pendingPayments)}</strong> pending payments
            </span>
            <span>
              <strong>{number(finance.openCashDays)}</strong> open cash days
            </span>
          </div>
          <p className="sys-fine-print">
            Order value and captured payments measure different events. Currencies are never
            combined.
          </p>
        </Card>
      </div>
      <Card
        title="Outlet performance"
        subtitle="Current service and reporting-period activity, side by side"
        icon={Building2}
        action={
          <a className="sys-text-link" href={staff('/management/outlets')}>
            Manage outlets <ArrowUpRight />
          </a>
        }
      >
        <div className="sys-outlet-tools">
          <label className="sys-search">
            <Search />
            <input
              aria-label="Find an outlet"
              placeholder="Find an outlet or property…"
              value={outletSearch}
              onChange={(e) => {
                setOutletSearch(e.target.value);
                setOutletPage(0);
              }}
            />
          </label>
          <span>
            {number(visibleOutlets.length)} outlets · {currency}
          </span>
        </div>
        <div
          className="sys-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Outlet performance table"
        >
          <table className="sys-outlet-table">
            <thead>
              <tr>
                <th>Outlet / property</th>
                <th>Availability</th>
                <th>
                  In service <small>Last 24h</small>
                </th>
                <th>
                  Older open <small>Over 24h</small>
                </th>
                <th>
                  Orders placed <small>Last {periodLabel}</small>
                </th>
                <th>
                  Completed value <small>{currency} · reporting period</small>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleOutlets.slice(page * 6, page * 6 + 6).map((o) => (
                <tr key={o.id}>
                  <td>
                    <strong>{o.name}</strong>
                    <small>
                      {data.properties.find((p) => p.id === o.propertyId)?.name} · {words(o.type)}
                    </small>
                  </td>
                  <td>
                    <span
                      className={`sys-badge ${o.accepting ? 'sys-badge--good' : 'sys-badge--muted'}`}
                    >
                      <i />
                      {o.accepting ? 'Accepting orders' : 'Not accepting'}
                    </span>
                  </td>
                  <td>{number(o.currentOpen)}</td>
                  <td>
                    <span className={o.olderOpen ? 'sys-backlog' : ''}>{number(o.olderOpen)}</span>
                  </td>
                  <td>{number(o.ordersInPeriod)}</td>
                  <td>
                    {money(o.completedValue.find((c) => c.currency === currency)?.amountMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visibleOutlets.length && (
          <p className="sys-empty">
            {system.outlets.length
              ? 'No outlets match your search.'
              : 'No outlets have been created. Add an outlet to begin tracking service.'}
          </p>
        )}
        <div className="sys-table-footer">
          <span>
            Current service always covers the last 24 hours. Older unresolved orders remain visible
            for review.
          </span>
          {pages > 1 && (
            <div>
              <button type="button" disabled={page === 0} onClick={() => setOutletPage(page - 1)}>
                Previous
              </button>
              <span>
                {page + 1} / {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages - 1}
                onClick={() => setOutletPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </Card>
      <section className="sys-modules" aria-label="System areas">
        <Card
          title="People & access"
          subtitle="Account and scheduled shift coverage"
          icon={ShieldCheck}
          action={<NavButton onClick={() => navigate('access/staff')}>Manage staff</NavButton>}
        >
          <Stats
            rows={[
              [people.active, 'Active accounts'],
              [people.onShift, 'Scheduled on shift now'],
              [people.signedIn24h, 'Signed in · last 24h'],
              [people.mfaEnabled, 'Active accounts with MFA'],
            ]}
          />
          <div className="sys-module-footer">
            {people.byStatus
              .filter((s) => s.status !== 'active')
              .map((s) => (
                <span key={s.status}>
                  {number(s.count)} {words(s.status)}
                </span>
              ))}
            <span>{people.ssoEnabledProperties} properties with SSO enabled</span>
          </div>
        </Card>
        <Card
          title="Catalog & destinations"
          subtitle="Your guest ordering footprint"
          icon={QrCode}
          action={
            <a className="sys-text-link" href={staff('/management/dishes')}>
              Dish library <ArrowUpRight />
            </a>
          }
        >
          <Stats
            rows={[
              [coverage.activeProducts, 'Active products'],
              [coverage.availableMenuEntries, 'Available menu entries'],
              [coverage.rooms, 'Registered rooms'],
              [coverage.tables, 'Registered tables'],
            ]}
          />
          <div className="sys-module-footer">
            <span>{number(coverage.unavailableMenuEntries)} unavailable menu entries</span>
            <a href={staff('/management/qr-cards')}>
              {number(coverage.activeQrCards)} active QR cards <ArrowUpRight />
            </a>
          </div>
        </Card>
        <Card
          title="Guest service"
          subtitle="Open requests across all properties"
          icon={CheckCheck}
          action={
            <a className="sys-text-link" href={staff('/manager')}>
              Manager <ArrowUpRight />
            </a>
          }
        >
          <Stats
            rows={[
              [service.open, 'Awaiting response'],
              [service.claimed, 'Claimed by staff'],
              [service.completedInPeriod, `Completed · ${periodLabel}`],
              [orders.cancelled, `Orders cancelled · ${periodLabel}`],
            ]}
          />
          <div className="sys-module-footer">
            <span>Requests and orders are tracked separately.</span>
          </div>
        </Card>
        <Card
          title="Stock control"
          subtitle="Active products with tracked inventory"
          icon={Package}
          action={
            <a className="sys-text-link" href={staff('/management/dishes')}>
              Review products <ArrowUpRight />
            </a>
          }
        >
          <Stats
            rows={[
              [inventory.trackedProducts, 'Stock-tracked products'],
              [inventory.locations, 'Stock locations'],
              [inventory.outOfStockLocations, 'Out-of-stock locations'],
              [inventory.reviewRequired, 'Products requiring review'],
            ]}
          />
          <div className="sys-module-footer">
            <span>Out of stock means on-hand stock is fully reserved or exhausted.</span>
          </div>
        </Card>
        <Card
          title="Order status"
          subtitle={`Current status of orders placed in the last ${periodLabel}`}
          icon={ShoppingBag}
          action={<NavButton onClick={() => navigate('operations')}>View orders</NavButton>}
        >
          <div className="sys-status-list">
            {orders.byStatus.length ? (
              orders.byStatus.map((s) => (
                <div key={s.status}>
                  <span>{words(s.status)}</span>
                  <div>
                    <i
                      style={{ width: `${orders.placed ? (s.count / orders.placed) * 100 : 0}%` }}
                    />
                  </div>
                  <strong>{number(s.count)}</strong>
                </div>
              ))
            ) : (
              <p className="sys-empty">No orders were placed in this reporting period.</p>
            )}
          </div>
        </Card>
        <Card
          title="Delivery queues"
          subtitle="Recorded processing work · all ages"
          icon={Layers3}
          action={<NavButton onClick={() => navigate('configuration')}>Configuration</NavButton>}
        >
          <div className="sys-queues">
            <div className="sys-queue-heading">
              <span>Queue</span>
              <span>Pending</span>
              <span>Exceptions</span>
            </div>
            {(
              [
                ['printing', 'Kitchen printing'],
                ['invoices', 'FIRS eInvoicing'],
                ['roomCharges', 'Room charges'],
                ['webhooks', 'Webhooks'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <strong>{label}</strong>
                <span>{number(queues[key].pending)}</span>
                <span className={queues[key].failed ? 'sys-backlog' : ''}>
                  {number(queues[key].failed)}
                </span>
              </div>
            ))}
          </div>
          <p className="sys-fine-print">
            Queue counts reflect saved jobs, not external provider uptime.
          </p>
        </Card>
      </section>
      <div className="sys-bottom-grid">
        <Card
          title="Integration setup"
          subtitle="Saved configuration across your properties"
          icon={Layers3}
          action={
            <NavButton onClick={() => navigate('payments/providers')}>Payment settings</NavButton>
          }
        >
          <div className="sys-integration-list">
            {system.integrations.map((i) => (
              <details key={i.propertyId}>
                <summary>
                  <span>{i.propertyName}</span>
                  <span>View setup</span>
                </summary>
                <dl>
                  <div>
                    <dt>Payments</dt>
                    <dd>{words(i.payments ?? 'Not configured')}</dd>
                  </div>
                  <div>
                    <dt>Room charges</dt>
                    <dd>{words(i.roomCharges ?? 'Not configured')}</dd>
                  </div>
                  <div>
                    <dt>Printing</dt>
                    <dd>{words(i.printing ?? 'Not configured')}</dd>
                  </div>
                  <div>
                    <dt>FIRS mode</dt>
                    <dd>{i.invoicing}</dd>
                  </div>
                  <div>
                    <dt>Corporate SSO</dt>
                    <dd>{i.sso ? 'Enabled' : 'Disabled'}</dd>
                  </div>
                </dl>
              </details>
            ))}
          </div>
          <p className="sys-fine-print">
            Configured providers and enabled options are shown here. Connection health must be
            checked in their settings.
          </p>
        </Card>
        <Card
          title="Recent system activity"
          subtitle="Latest changes across the hotel"
          icon={Activity}
          action={<NavButton onClick={() => navigate('access/audit')}>Audit history</NavButton>}
        >
          <ol className="sys-activity">
            {data.recentAudit.slice(0, 5).map((a) => (
              <li key={a.id}>
                <span className="sys-activity-dot" />
                <div>
                  <strong>{words(a.action)}</strong>
                  <span>
                    {words(a.actorType)} ·{' '}
                    <time dateTime={a.createdAt}>
                      {new Date(a.createdAt).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </span>
                </div>
              </li>
            ))}
          </ol>
          {!data.recentAudit.length && <p className="sys-empty">No recorded activity yet.</p>}
        </Card>
      </div>
      <p className="sys-report-note">
        Scope: every property and outlet available to your hotel owner account. Financial and order
        totals use the selected rolling period; service, access, stock and queue counts show the
        current snapshot. Test orders are excluded from orders, payments, printing, invoice and
        room-charge totals. Guest sessions represent browsing activity, not occupancy.
      </p>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  detail,
  primary,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  primary?: boolean;
}) {
  return (
    <article className={`sys-kpi ${primary ? 'sys-kpi--primary' : ''}`}>
      <div>
        <span>{label}</span>
        <Icon />
      </div>
      <strong className={primary ? 'sys-money-value' : undefined} title={value}>
        {primary ? (
          <>
            <span>{value.slice(0, 3)}</span>{' '}
            <span style={{ '--sys-amount-length': value.slice(4).length } as CSSProperties}>
              {value.slice(4).trim()}
            </span>
          </>
        ) : (
          value
        )}
      </strong>
      <p>{detail}</p>
    </article>
  );
}
function Card({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sys-card">
      <header>
        <div>
          <div className="sys-card-title">
            <Icon />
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
function Stats({ rows }: { rows: Array<[number, string]> }) {
  return (
    <dl className="sys-stats">
      {rows.map(([value, label]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{number(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
function NavButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="sys-text-link" onClick={onClick}>
      {children}
      <ArrowRight />
    </button>
  );
}
