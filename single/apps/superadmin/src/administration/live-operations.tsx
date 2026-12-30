import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Filter,
  Layers3,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShoppingBag,
} from 'lucide-react';
import type { OperationsBoard, OperationsOrder, OperationsQuery } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { AdminDialog } from './dialog.js';
import { formatOverviewMoney } from './system-overview.js';
import './live-operations.css';

type Outlet = OperationsBoard['outlets'][number];
const statuses = [
  ['all', 'All statuses'],
  ['placed', 'Placed'],
  ['accepted', 'Accepted'],
  ['preparing', 'Preparing'],
  ['ready', 'Ready'],
  ['out_for_delivery', 'Out for delivery'],
] as const;
const name = (names: Record<string, string>) =>
  names.en ?? names['en-NG'] ?? Object.values(names)[0] ?? 'Outlet';
const human = (value: string) => value.replaceAll('_', ' ');
const count = (value: number | undefined) =>
  value === undefined ? '—' : value.toLocaleString('en-GB');
function elapsed(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 1440)
    return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}
const slaLabels = {
  on_track: 'On track',
  at_risk: 'At risk',
  breached: 'Over target',
  scheduled: 'Scheduled',
};

async function requestBoard(path: string, signal: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 12_000);
  try {
    return await ownerApi<OperationsBoard>(path, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export function LiveOperationsPage({
  propertyId,
  propertyName,
  timeZone,
  staffOrigin,
}: {
  propertyId: string;
  propertyName: string;
  timeZone: string;
  staffOrigin: string;
}) {
  const queryClient = useQueryClient();
  const date = (value: string) =>
    new Date(value).toLocaleString('en-GB', {
      timeZone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  const [filters, setFilters] = useState<OperationsQuery>({
    propertyId,
    window: 'current',
    status: 'all',
    risk: 'all',
    search: '',
    sort: 'oldest',
    page: 1,
  });
  const [search, setSearch] = useState('');
  const [automatic, setAutomatic] = useState(true);
  const [selected, setSelected] = useState<OperationsOrder | null>(null);
  const [confirmation, setConfirmation] = useState<Outlet | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilters((current) =>
          current.search === search.trim()
            ? current
            : { ...current, search: search.trim(), page: 1 },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [search]);
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
  const live = useQuery({
    queryKey: ['owner-operations', propertyId, filters],
    queryFn: ({ signal }) => requestBoard(`/api/v1/superadmin/operations?${params}`, signal),
    enabled: Boolean(propertyId),
    refetchInterval: automatic ? 10_000 : false,
    placeholderData: (previous) => previous,
    retry: 1,
    staleTime: 3_000,
  });
  const board = live.data;
  const patch = (value: Partial<OperationsQuery>) =>
    setFilters((current) => ({ ...current, ...value, page: value.page ?? 1 }));
  const switchWindow = (window: OperationsQuery['window']) =>
    patch({ window, status: 'all', risk: 'all' });
  const mutation = useMutation({
    mutationFn: ({ outlet, reason }: { outlet: Outlet; reason: string }) =>
      ownerApi(`/api/v1/staff/outlet/${outlet.id}/pause`, {
        method: outlet.accepting ? 'POST' : 'DELETE',
        ...(outlet.accepting ? { body: JSON.stringify({ reason: reason.trim() }) } : {}),
      }),
    onSuccess: async (_, { outlet }) => {
      setNotice(
        `${name(outlet.nameI18n)} is ${outlet.accepting ? 'paused for new orders' : 'accepting orders again'}.`,
      );
      setConfirmation(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['owner-operations', propertyId] }),
        queryClient.invalidateQueries({ queryKey: ['owner-overview'] }),
      ]);
    },
  });
  const staff = (path: string) => `${staffOrigin.replace(/\/$/, '')}${path}`;
  const loaded = Boolean(board);
  const working = live.isFetching;
  const hasFilters =
    filters.outletId || filters.status !== 'all' || filters.risk !== 'all' || filters.search;
  const showing = live.isPlaceholderData ? null : board;
  const selectedCurrent = selected && board?.orders.find((o) => o.id === selected.id);
  const selectedOrder = selectedCurrent ?? selected;
  const reset = () => {
    setSearch('');
    setFilters({
      propertyId,
      window: filters.window,
      status: 'all',
      risk: 'all',
      search: '',
      sort: 'oldest',
      page: 1,
    });
  };
  function confirmOutlet(event: FormEvent) {
    event.preventDefault();
    if (confirmation && (!confirmation.accepting || reason.trim().length >= 3))
      mutation.mutate({ outlet: confirmation, reason });
  }
  return (
    <div className="owner-page live-operations">
      <header className="ops-heading">
        <div>
          <span className="ops-eyebrow">
            <span /> SERVICE CONTROL
          </span>
          <h1>Live operations</h1>
          <p>
            Keep service moving. Spot delays, follow every order and manage outlet availability.
          </p>
        </div>
        <div className="ops-top-actions">
          <button
            type="button"
            className="ops-auto"
            aria-pressed={automatic}
            onClick={() => setAutomatic(!automatic)}
          >
            {automatic ? <Pause /> : <Play />}
            {automatic ? 'Auto refresh on' : 'Auto refresh off'}
          </button>
          <button
            type="button"
            className="ops-refresh"
            aria-label="Refresh operations"
            disabled={working}
            onClick={() => void live.refetch()}
          >
            <RefreshCw className={working ? 'ops-spin' : ''} />
          </button>
          <a href={staff('/manager')}>
            Manager workspace <ArrowUpRight />
          </a>
        </div>
      </header>
      <div className="ops-context">
        <span>
          <Layers3 />
          <strong>{propertyName}</strong>
          <span>All outlets · {timeZone}</span>
        </span>
        <span className={live.isError ? 'ops-warning-text' : ''} role="status">
          {working
            ? 'Updating service board…'
            : board
              ? `${automatic ? 'Refreshes every 10s' : 'Updates paused'} · snapshot ${date(board.generatedAt)}`
              : 'Waiting for the first snapshot'}
        </span>
      </div>
      {live.isError && (
        <div className="ops-alert ops-alert--error" role="alert">
          <CircleAlert />
          <div>
            <strong>Live operations could not load.</strong>
            <p>
              {board
                ? `Showing the last successful snapshot from ${date(board.generatedAt)}. Counts may be out of date.`
                : 'Order counts are unavailable. Check your connection and retry.'}
            </p>
          </div>
          <button type="button" disabled={working} onClick={() => void live.refetch()}>
            Retry
          </button>
        </div>
      )}
      {notice && (
        <div className="ops-notice" role="status">
          <CheckCheck />
          {notice}
          <button type="button" aria-label="Dismiss confirmation" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      )}
      <section className="ops-kpis" aria-label="Property service figures">
        <button
          type="button"
          className="ops-kpi ops-kpi--main"
          onClick={() => switchWindow('current')}
        >
          <span>
            Current open orders
            <Activity />
          </span>
          <strong>{count(board?.summary.current)}</strong>
          <small>Placed in the last 24 hours</small>
        </button>
        <button
          type="button"
          className="ops-kpi"
          onClick={() => patch({ window: 'current', status: 'ready', risk: 'all' })}
        >
          <span>
            Ready to deliver
            <CheckCheck />
          </span>
          <strong>{count(board?.summary.ready)}</strong>
          <small>Current orders awaiting delivery</small>
        </button>
        <button
          type="button"
          className="ops-kpi"
          onClick={() => patch({ window: 'current', status: 'all', risk: 'attention' })}
        >
          <span>
            Needs attention
            <BellRing />
          </span>
          <strong>{count(board?.summary.attention)}</strong>
          <small>
            {loaded
              ? `${count(board?.summary.breached)} over target · current orders`
              : 'Nearing or past the service target'}
          </small>
        </button>
        <button type="button" className="ops-kpi" onClick={() => switchWindow('older')}>
          <span>
            Older open orders
            <Clock3 />
          </span>
          <strong>{count(board?.summary.older)}</strong>
          <small>Placed over 24 hours ago · review</small>
        </button>
      </section>
      {Boolean(board?.summary.older) && filters.window === 'current' && (
        <div className="ops-backlog">
          <Clock3 />
          <p>
            <strong>{count(board?.summary.older)} older open orders need review.</strong> They are
            kept separate from the current service board.
          </p>
          <button type="button" onClick={() => switchWindow('older')}>
            Review older orders <ArrowRight />
          </button>
        </div>
      )}
      <div className="ops-layout">
        <section className="ops-board" aria-labelledby="ops-board-title" aria-busy={working}>
          <header className="ops-board-heading">
            <div>
              <h2 id="ops-board-title">Service board</h2>
              <p>
                Property totals above include every outlet. Filters below apply to this order list.
              </p>
            </div>
            <span>{showing ? `${count(showing.total)} matching orders` : 'Loading orders…'}</span>
          </header>
          <div className="ops-window-tabs" role="group" aria-label="Order window">
            {(
              [
                ['current', 'Current · 24h'],
                ['older', 'Older · over 24h'],
                ['all', 'All open'],
              ] as const
            ).map(([window, label]) => (
              <button
                type="button"
                key={window}
                aria-pressed={filters.window === window}
                onClick={() => switchWindow(window)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="ops-filters">
            <label className="ops-search">
              <Search />
              <input
                aria-label="Search orders or destinations"
                placeholder="Search order, room or table…"
                maxLength={80}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              <span>Outlet</span>
              <select
                aria-label="Filter outlet"
                value={filters.outletId ?? ''}
                onChange={(event) => patch({ outletId: event.target.value || undefined })}
              >
                <option value="">All outlets</option>
                {board?.outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {name(o.nameI18n)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select
                aria-label="Filter status"
                value={filters.status}
                onChange={(event) =>
                  patch({ status: event.target.value as OperationsQuery['status'] })
                }
              >
                {statuses.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Service target</span>
              <select
                aria-label="Filter service target"
                value={filters.risk}
                onChange={(event) => patch({ risk: event.target.value as OperationsQuery['risk'] })}
              >
                <option value="all">Any timing</option>
                <option value="attention">Needs attention</option>
                <option value="breached">Over target</option>
              </select>
            </label>
          </div>
          <div className="ops-list-tools">
            <span>
              <Filter />
              {filters.window === 'current'
                ? 'Orders placed within the last 24 hours'
                : filters.window === 'older'
                  ? 'Open orders placed more than 24 hours ago'
                  : 'All unresolved orders, across every date'}
            </span>
            <div>
              {hasFilters && (
                <button type="button" onClick={reset}>
                  Clear filters
                </button>
              )}
              <select
                aria-label="Sort orders"
                value={filters.sort}
                onChange={(event) => patch({ sort: event.target.value as OperationsQuery['sort'] })}
              >
                <option value="oldest">Oldest first</option>
                <option value="newest">Newest first</option>
              </select>
            </div>
          </div>
          <div className="ops-column-head" aria-hidden="true">
            <span>Order / outlet</span>
            <span>Destination</span>
            <span>Status</span>
            <span>Service clock</span>
            <span>Order value</span>
            <span />
          </div>
          {!showing && !live.isError && <LoadingSkeleton label="Loading the service board…" />}
          {showing && !showing.orders.length && (
            <div className="ops-empty">
              <ShoppingBag />
              <h3>
                {hasFilters
                  ? 'No orders match these filters'
                  : filters.window === 'older'
                    ? 'No older open orders'
                    : 'The service board is clear'}
              </h3>
              <p>
                {hasFilters
                  ? 'Try another outlet, status or search term.'
                  : filters.window === 'current'
                    ? 'New orders will appear here as they arrive. Older unresolved orders remain in their own view.'
                    : 'There are no unresolved orders in this view.'}
              </p>
              {hasFilters && (
                <button type="button" onClick={reset}>
                  Clear filters
                </button>
              )}
            </div>
          )}
          {showing && (
            <ul className="ops-order-list">
              {showing.orders.map((order) => (
                <li key={order.id}>
                  <div className="ops-order-number">
                    <strong>#{order.number}</strong>
                    <small>{name(order.outlet.nameI18n)}</small>
                    <small>Order time · {date(order.placedAt)}</small>
                    <small>Paid time · {paidTime(order, date)}</small>
                  </div>
                  <div className="ops-destination">
                    <span className="ops-mobile-label">Destination</span>
                    <strong>
                      {order.room
                        ? `Room ${order.room.number}`
                        : order.table
                          ? `Table ${order.table.label}`
                          : 'Outlet pickup'}
                    </strong>
                    <small>
                      {order.itemCount} item {order.itemCount === 1 ? 'line' : 'lines'}
                    </small>
                  </div>
                  <div>
                    <span className={`ops-status ops-status--${order.status}`}>
                      {human(order.status)}
                    </span>
                  </div>
                  <div className="ops-clock">
                    <span className={`ops-sla ops-sla--${order.sla}`}>{slaLabels[order.sla]}</span>
                    <small>
                      {order.sla === 'scheduled' && order.releaseAt
                        ? `Release ${date(order.releaseAt)}`
                        : `${elapsed(order.ageSeconds)} / ${order.targetSeconds / 60}m target`}
                    </small>
                  </div>
                  <div className="ops-order-value">
                    <span className="ops-mobile-label">Value</span>
                    <strong>{formatOverviewMoney(String(order.totalMinor), order.currency)}</strong>
                    <small>{human(order.paymentMethod)}</small>
                  </div>
                  <button
                    type="button"
                    className="ops-view"
                    aria-label={`View order ${order.number}`}
                    onClick={() => setSelected(order)}
                  >
                    Details <ChevronRight />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {showing && showing.total > 0 && (
            <footer className="ops-pagination">
              <span>
                Showing {(showing.page - 1) * showing.pageSize + 1}–
                {Math.min(showing.page * showing.pageSize, showing.total)} of {count(showing.total)}
              </span>
              <div>
                <button
                  type="button"
                  aria-label="Previous orders page"
                  disabled={showing.page <= 1 || working}
                  onClick={() => patch({ page: showing.page - 1 })}
                >
                  <ChevronLeft />
                </button>
                <span>
                  {showing.page} / {showing.pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Next orders page"
                  disabled={showing.page >= showing.pageCount || working}
                  onClick={() => patch({ page: showing.page + 1 })}
                >
                  <ChevronRight />
                </button>
              </div>
            </footer>
          )}
          <p className="ops-board-note">
            Service timing starts when a scheduled order is released, or when an immediate order is
            placed. “Needs attention” starts at 80% of the outlet’s target. Times use the property’s
            time zone. Test orders are excluded.
          </p>
        </section>
        <aside className="ops-outlet-panel" aria-labelledby="ops-outlet-title">
          <header>
            <div>
              <h2 id="ops-outlet-title">Outlet availability</h2>
              <p>Control new guest orders</p>
            </div>
            <span>
              {board
                ? `${board.outlets.filter((o) => o.accepting).length} / ${board.outlets.length} open`
                : '—'}
            </span>
          </header>
          <div className="ops-outlets">
            {board?.outlets.map((outlet) => (
              <article key={outlet.id}>
                <div className="ops-outlet-head">
                  <span className={`ops-outlet-dot ${outlet.accepting ? 'is-open' : ''}`} />
                  <div>
                    <h3>{name(outlet.nameI18n)}</h3>
                    <span>
                      {human(outlet.type)} · {outlet.leadTimeMinutes}m target
                    </span>
                  </div>
                  <span className={`ops-outlet-state ${outlet.accepting ? 'is-open' : ''}`}>
                    {outlet.status !== 'active'
                      ? human(outlet.status)
                      : outlet.accepting
                        ? 'Open'
                        : 'Paused'}
                  </span>
                </div>
                {outlet.pausedReason && <p className="ops-pause-reason">{outlet.pausedReason}</p>}
                <div className="ops-outlet-bottom">
                  <button
                    type="button"
                    className="ops-outlet-filter"
                    onClick={() => patch({ outletId: outlet.id })}
                  >
                    {outlet.current} current · {outlet.older} older <ArrowRight />
                  </button>
                  <button
                    type="button"
                    className="ops-outlet-control"
                    aria-label={`${outlet.accepting ? 'Pause' : 'Resume'} ${name(outlet.nameI18n)}`}
                    disabled={mutation.isPending || live.isError || outlet.status !== 'active'}
                    onClick={() => {
                      mutation.reset();
                      setReason('');
                      setConfirmation(outlet);
                    }}
                  >
                    {outlet.accepting ? <Pause /> : <Play />}
                    {outlet.accepting ? 'Pause' : 'Resume'}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!loaded && (
            <p className="ops-panel-message">Availability loads with the service snapshot.</p>
          )}
          {board && !board.outlets.length && (
            <p className="ops-panel-message">No outlets have been created for this property.</p>
          )}
          <a className="ops-manage-outlets" href={staff('/management/outlets')}>
            Manage outlets <ArrowUpRight />
          </a>
          <div className="ops-service-links">
            <a href={staff('/manager')}>
              <span>
                Manager approvals<strong>{count(board?.summary.pendingApprovals)}</strong>
              </span>
              <ArrowUpRight />
            </a>
            <a href={staff('/manager')}>
              <span>
                Open guest requests<strong>{count(board?.summary.openRequests)}</strong>
              </span>
              <ArrowUpRight />
            </a>
          </div>
        </aside>
      </div>
      {confirmation && (
        <AdminDialog
          title={`${confirmation.accepting ? 'Pause' : 'Resume'} ${name(confirmation.nameI18n)}`}
          close={() => setConfirmation(null)}
          busy={mutation.isPending}
        >
          <div className="ops-dialog-content">
            <p>
              {confirmation.accepting
                ? 'Pause new guest orders for this outlet. Existing orders stay on the service board and still need to be fulfilled.'
                : 'Allow guests to place new orders at this outlet again.'}
            </p>
            <div className="ops-confirm-scope">
              <strong>{propertyName}</strong>
              <span>{name(confirmation.nameI18n)}</span>
            </div>
            <form onSubmit={confirmOutlet}>
              {confirmation.accepting && (
                <label>
                  Reason for pausing
                  <textarea
                    autoFocus
                    required
                    minLength={3}
                    maxLength={500}
                    value={reason}
                    placeholder="For example, a temporary kitchen capacity issue"
                    onChange={(event) => setReason(event.target.value)}
                  />
                  <small>3–500 characters. The reason is saved with the outlet pause.</small>
                </label>
              )}
              {mutation.isError && (
                <p className="ops-form-error" role="alert">
                  The availability change failed. {mutation.error.message}
                </p>
              )}
              <div className="ops-dialog-actions">
                <button
                  type="button"
                  disabled={mutation.isPending}
                  onClick={() => setConfirmation(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="ops-confirm-action"
                  disabled={
                    mutation.isPending || (confirmation.accepting && reason.trim().length < 3)
                  }
                >
                  {mutation.isPending
                    ? 'Saving…'
                    : confirmation.accepting
                      ? 'Pause new orders'
                      : 'Resume ordering'}
                </button>
              </div>
            </form>
          </div>
        </AdminDialog>
      )}
      {selectedOrder && (
        <AdminDialog
          title={`Order #${selectedOrder.number}`}
          drawer
          close={() => setSelected(null)}
        >
          <div className="ops-dialog-content ops-order-detail">
            <div className="ops-detail-status">
              <span className={`ops-status ops-status--${selectedOrder.status}`}>
                {human(selectedOrder.status)}
              </span>
              <span className={`ops-sla ops-sla--${selectedOrder.sla}`}>
                {slaLabels[selectedOrder.sla]}
              </span>
            </div>
            {!selectedCurrent && (
              <p className="ops-detail-warning">
                This order is no longer in the current results. These details are from its last
                snapshot.
              </p>
            )}
            <dl className="ops-detail-meta">
              <div>
                <dt>Outlet</dt>
                <dd>{name(selectedOrder.outlet.nameI18n)}</dd>
              </div>
              <div>
                <dt>Destination</dt>
                <dd>
                  {selectedOrder.room
                    ? `Room ${selectedOrder.room.number}`
                    : selectedOrder.table
                      ? `Table ${selectedOrder.table.label}`
                      : 'Outlet pickup'}
                </dd>
              </div>
              <div>
                <dt>Order time</dt>
                <dd>{date(selectedOrder.placedAt)}</dd>
                <dt>Paid time</dt>
                <dd>{paidTime(selectedOrder, date)}</dd>
              </div>
              <div>
                <dt>Payment method</dt>
                <dd>{human(selectedOrder.paymentMethod)}</dd>
              </div>
              {selectedOrder.scheduledFor && (
                <div>
                  <dt>Scheduled for</dt>
                  <dd>{date(selectedOrder.scheduledFor)}</dd>
                </div>
              )}
            </dl>
            <h3>Order items</h3>
            <ul className="ops-detail-items">
              {selectedOrder.items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.quantity} × {item.name}
                    </strong>
                    <small>{human(item.status)}</small>
                    {item.notes && <p>{item.notes}</p>}
                  </div>
                  <span>
                    {formatOverviewMoney(String(item.linePriceMinor), selectedOrder.currency)}
                  </span>
                </li>
              ))}
            </ul>
            {selectedOrder.itemCount > selectedOrder.items.length && (
              <p>
                Showing {selectedOrder.items.length} of {selectedOrder.itemCount} item lines. Open
                the staff workspace for the full order.
              </p>
            )}
            <div className="ops-detail-total">
              <span>Order total</span>
              <strong>
                {formatOverviewMoney(String(selectedOrder.totalMinor), selectedOrder.currency)}
              </strong>
            </div>
            {selectedOrder.notes && (
              <section className="ops-order-notes">
                <h3>Order notes</h3>
                <p>{selectedOrder.notes}</p>
              </section>
            )}
            <h3>Service timeline</h3>
            <ol className="ops-detail-timeline">
              {(
                [
                  ['Order time', selectedOrder.placedAt],
                  ['Paid time', selectedOrder.paidAt ?? null],
                  [
                    selectedOrder.sla === 'scheduled'
                      ? 'Scheduled release'
                      : 'Released for service',
                    selectedOrder.releaseAt,
                  ],
                  ['Accepted', selectedOrder.acceptedAt],
                  ['Ready', selectedOrder.readyAt],
                  ['Out for delivery', selectedOrder.outAt],
                ] as const
              )
                .filter(([, timestamp]) => timestamp)
                .map(([label, timestamp]) => (
                  <li key={label}>
                    <span>{label}</span>
                    <time dateTime={timestamp!}>{date(timestamp!)}</time>
                  </li>
                ))}
            </ol>
            <p className="ops-detail-note">
              Details reflect the service snapshot. Financial adjustments and preparation actions
              are handled in the staff workspace.
            </p>
            <a className="ops-detail-link" href={staff('/manager')}>
              Open manager workspace <ArrowUpRight />
            </a>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}

function paidTime(
  order: { paidAt?: string | null; postedAt?: string | null; clockState?: string },
  date: (value: string) => string,
) {
  return order.paidAt
    ? (order.clockState === 'Partial' ? 'Partial · ' : '') + date(order.paidAt)
    : order.postedAt
      ? 'Room posting · ' + date(order.postedAt)
      : order.clockState === 'Paid'
        ? 'Unavailable'
        : (order.clockState ?? 'Unavailable');
}
