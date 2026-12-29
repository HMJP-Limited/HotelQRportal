import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  CircleAlert,
  ClipboardList,
  FileCheck2,
  ListFilter,
  MessageSquareText,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';

export type SupportMode = 'chat' | 'requests' | 'reminders';
export type Reminder = {
  id: string;
  number: string;
  outletId: string;
  outlet: string;
  amountMinor: number;
  currency: string;
  cashier: boolean;
  cash: boolean;
  placedAt: string;
};

const sections = {
  chat: {
    path: '/support',
    label: 'Live chat & tickets',
    description: 'Ask the assistant, reach a supervisor or follow up on a ticket.',
    icon: MessageSquareText,
  },
  requests: {
    path: '/support-requests',
    label: 'Support requests',
    description: 'Submit order requests, review assigned work and track decisions.',
    icon: ClipboardList,
  },
  reminders: {
    path: '/support-reminders',
    label: 'Balance follow-up',
    description: 'Review outstanding balances for the orders in your scope.',
    icon: Wallet,
  },
} as const;

export function SupportWorkspace({
  mode,
  property,
  chat,
  reminders,
  reloading,
  refresh,
  children,
}: {
  mode: SupportMode;
  property: string;
  chat: boolean;
  reminders: boolean;
  reloading: boolean;
  refresh?: () => void;
  children: ReactNode;
}) {
  const section = sections[mode];
  const Icon = section.icon;
  return (
    <section className="staff-support staff-support-page" aria-labelledby="support-page-title">
      <header className="support-workspace-banner">
        <span className="support-workspace-symbol">
          <Icon aria-hidden size={27} />
        </span>
        <div>
          <h1 id="support-page-title">{section.label}</h1>
          <p>{section.description}</p>
        </div>
        {refresh && (
          <button
            type="button"
            className="ops-button support-refresh"
            disabled={reloading}
            onClick={refresh}
          >
            <RefreshCw size={16} aria-hidden /> {reloading ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </header>
      <nav className="support-workspace-nav" aria-label="Support sections">
        {Object.entries(sections)
          .filter(([id]) => id === mode || id === 'requests' || (id === 'chat' ? chat : reminders))
          .map(([id, { path, label, icon: TabIcon }]) => (
            <Link
              key={path}
              to={path}
              search={{ propertyId: property }}
              aria-current={mode === id ? 'page' : undefined}
              activeOptions={{ includeSearch: false }}
            >
              <TabIcon size={16} aria-hidden /> {label}
            </Link>
          ))}
      </nav>
      {children}
    </section>
  );
}

export function SupportNotice({
  title,
  children,
  error = false,
}: {
  title: string;
  children?: ReactNode;
  error?: boolean;
}) {
  const Icon = error ? CircleAlert : ListFilter;
  return (
    <div
      className="support-notice"
      data-tone={error ? 'error' : undefined}
      role={error ? 'alert' : 'status'}
    >
      <span className="support-notice-icon">
        <Icon size={21} aria-hidden />
      </span>
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function RequestMetrics({
  open,
  review,
  closed,
}: {
  open: number;
  review: number | undefined;
  closed: number;
}) {
  return (
    <dl className="support-metrics" aria-label="Request totals">
      <div>
        <ListFilter size={18} aria-hidden />
        <dt>Open</dt>
        <dd>{open}</dd>
      </div>
      {review !== undefined && (
        <div>
          <ClipboardList size={18} aria-hidden />
          <dt>Needs my review</dt>
          <dd>{review}</dd>
        </div>
      )}
      <div>
        <FileCheck2 size={18} aria-hidden />
        <dt>Closed</dt>
        <dd>{closed}</dd>
      </div>
    </dl>
  );
}

const formatAmount = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount / 100);

export function BalanceWorkspace({
  rows,
  pending,
  error,
  retry,
}: {
  rows: Reminder[];
  pending: boolean;
  error: boolean;
  retry: () => void;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(
    ({ number, outlet }) =>
      number.toLowerCase().includes(query) || outlet.toLowerCase().includes(query),
  );
  const totals = new Map<string, number>();
  for (const { currency, amountMinor } of rows)
    totals.set(currency, (totals.get(currency) ?? 0) + amountMinor);

  if (error)
    return (
      <SupportNotice title="Could not load balances" error>
        <button className="ops-button" onClick={retry}>
          Retry
        </button>
      </SupportNotice>
    );
  if (pending) return <SupportNotice title="Checking balances…" />;
  if (!rows.length) return <SupportNotice title="No balances to follow up" />;

  return (
    <>
      <dl className="support-metrics" aria-label="Balance totals">
        <div>
          <ClipboardList size={18} aria-hidden />
          <dt>Orders to follow up</dt>
          <dd>{rows.length}</dd>
        </div>
        <div>
          <Wallet size={18} aria-hidden />
          <dt>Outstanding balance</dt>
          <dd>
            {Array.from(totals, ([currency, total]) => (
              <span key={currency}>{formatAmount(total, currency)}</span>
            ))}
          </dd>
        </div>
      </dl>
      <section className="support-balance-panel" aria-label="Outstanding orders">
        <header className="support-list-header">
          <div>
            <h2>Outstanding orders</h2>
            <span>
              {filtered.length} of {rows.length}
            </span>
          </div>
          <label className="support-search">
            <Search size={17} aria-hidden />
            <input
              type="search"
              aria-label="Find a balance"
              placeholder="Find an order or outlet"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </header>
        {filtered.length ? (
          <ul className="support-balance-list">
            {filtered.map((row) => (
              <li key={row.id} className="support-balance-row">
                <div className="support-balance-order">
                  <span className="support-row-symbol">
                    <Wallet size={17} aria-hidden />
                  </span>
                  <div>
                    <strong>{row.number}</strong>
                    <small>
                      {row.outlet} ·{' '}
                      <time dateTime={row.placedAt}>
                        {new Date(row.placedAt).toLocaleString([], {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </time>
                    </small>
                  </div>
                </div>
                <span className="support-balance-method">
                  {row.cash ? 'Cash' : 'POS or transfer'}
                </span>
                <strong className="support-balance-amount">
                  {formatAmount(row.amountMinor, row.currency)}
                </strong>
                {row.cashier && (
                  <Link
                    className="ops-button"
                    to="/assisted-orders/cashier"
                    search={{
                      outletId: row.outletId,
                      bill: row.number,
                      collection: row.cash ? 'cash' : 'manual',
                    }}
                  >
                    Open in Till <ArrowUpRight size={15} aria-hidden />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <SupportNotice title="No matching balances">
            <button className="ops-button" onClick={() => setSearch('')}>
              Clear search
            </button>
          </SupportNotice>
        )}
      </section>
    </>
  );
}
