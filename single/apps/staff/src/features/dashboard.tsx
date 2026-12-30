import { OrderTimes } from './order-times';
import { SplitReminder } from './split-hub.js';
import { matchesOrderLabel } from './assisted-orders/order-label-search.js';
import { canSee } from '../lib/portal-policy.js';
import { Transactions } from './transactions.js';
import { PaymentFilter } from './payment-filter.js';
import { PrintCentre } from './assisted-orders/print-centre.js';

import { ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { SummaryButton } from '../desktop/daily-summary.js';
import { MyStats } from '../desktop/my-stats.js';
import { pos } from '../desktop/bridge.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { staffPortalDesign } from '@hotelqr/contracts';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  Check,
  CircleCheck,
  Clock3,
  ClipboardList,
  Inbox,
  PackageCheck,
  RefreshCw,
  Search,
  Store,
  UtensilsCrossed,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { PrintOrder } from './assisted-orders/print-order.js';
import { staffNavigation } from '../lib/staff-navigation.js';
import { currentUser } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { useStaffAppearance } from '../lib/appearance.js';

interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
}
interface Property {
  id: string;
  name: string;
  timeZone?: string;
}
interface LiveOrder {
  id: string;
  number: string;
  outletId: string;
  status: string;
  paymentMethod: string;
  ageSeconds: number;
  placedAt?: string;
  placementNote?: string | null;
  sla: 'on_track' | 'at_risk' | 'breached';
  outlet: { nameI18n: Record<string, string> };
  room?: { number: string } | null;
  table?: { label: string } | null;
  items: Array<{ id: string; quantity: number; menuItemSnapshot: { name?: string } }>;
}
interface LiveBoard {
  propertyId: string;
  totalInFlight: number;
  completedToday: number;
  activeOrders: LiveOrder[];
}
type Filter = 'All' | 'Ready' | 'Attention' | 'Delayed';
const outletName = (outlet: { nameI18n: Record<string, string> }) =>
  outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? 'Outlet';
const destination = (order: LiveOrder) =>
  order.room?.number
    ? `Room ${order.room.number}`
    : order.table?.label
      ? `Table ${order.table.label}`
      : 'Pickup';
const itemCount = (order: LiveOrder) => order.items.reduce((n, item) => n + item.quantity, 0);
const itemSummary = (order: LiveOrder) =>
  `${itemCount(order)} ${itemCount(order) === 1 ? 'item' : 'items'}`;
export function orderDuration(seconds: number) {
  const minutes = Math.floor(Math.max(0, Number.isFinite(seconds) ? seconds : 0) / 60);
  if (minutes >= 1440)
    return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes} min`;
}
const stageName = (status: string) =>
  status.replaceAll('_', ' ').replace(/^./, (char) => char.toUpperCase());
function propertyDate(timeZone?: string) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date());
  }
}
const lanes = [
  {
    name: 'New & accepted',
    icon: Inbox,
    matches: (o: LiveOrder) => ['placed', 'accepted'].includes(o.status),
  },
  {
    name: 'In progress',
    icon: UtensilsCrossed,
    matches: (o: LiveOrder) => !['placed', 'accepted', 'ready'].includes(o.status),
  },
  { name: 'Ready to deliver', icon: PackageCheck, matches: (o: LiveOrder) => o.status === 'ready' },
];

export function DashboardPage() {
  const user = currentUser();
  const appearance = useStaffAppearance();
  const design = staffPortalDesign(appearance.data?.theme ?? 'slate_operations');
  const graphite = design.id === 'graphite_night';
  const quickOutletFilters = true;
  const roles = user?.roles ?? [];
  const owner = roles.some((r) => r.role === 'group_admin' && !r.outletId);
  const admin = owner || roles.some((r) => r.role === 'property_admin');
  const operationalPropertyIds = new Set(
    roles
      .filter((r) => ['property_admin', 'manager', 'hotel_manager'].includes(r.role) && !r.outletId)
      .map((r) => r.propertyId),
  );

  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  const properties = useQuery({
    queryKey: ['properties'],
    enabled: admin,
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  const [selection, setSelection] = useState('');
  const [method, setMethod] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const [outletFilter, setOutletFilter] = useState('all');
  const [limit, setLimit] = useState(12);
  const [sort, setSort] = useState<'oldest' | 'priority' | 'newest'>('oldest');
  const [selectedOrder, setSelectedOrder] = useState<LiveOrder | null>(null);
  const propertyOptions: { id: string; name: string; timeZone?: string }[] = admin
    ? (properties.data ?? [])
    : [...new Set((outlets.data ?? []).map((o) => o.propertyId))].map((id) => ({
        id,
        name: `Assigned property ${id.slice(0, 8)}`,
        timeZone: undefined as string | undefined,
      }));
  for (const property of user?.grantProperties ?? []) {
    if (
      !propertyOptions.some((item) => item.id === property.id) &&
      roles.some((r) => r.propertyId === property.id)
    ) {
      if (!admin) propertyOptions.push(property);
    }
  }
  const propertyId = propertyOptions.some((p) => p.id === selection)
    ? selection
    : (propertyOptions[0]?.id ?? '');
  const breakfast = useQuery({
    queryKey: ['breakfast-access', user?.id, propertyId],
    queryFn: () =>
      api<{ view: boolean; receipts?: boolean }>(
        '/api/v1/staff/breakfast/' + propertyId + '/access',
      ),
    enabled: !pos?.practice && !!propertyId && !!user,
    retry: false,
    staleTime: 60000,
  });
  const propertyName = propertyOptions.find((p) => p.id === propertyId)?.name;
  const timeZone = propertyOptions.find((p) => p.id === propertyId)?.timeZone;
  useEffect(() => setSelectedOrder(null), [propertyId]);
  const canReadLive = Boolean(
    propertyId &&
    (roles.some((r) => r.propertyId === propertyId && !r.outletId && r.role === 'group_admin') ||
      operationalPropertyIds.has(propertyId)),
  );
  const board = useQuery({
    queryKey: ['dashboard-live', user?.id, propertyId],
    queryFn: () => api<LiveBoard>(`/api/v1/staff/property/${propertyId}/live`),
    enabled: canReadLive,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  const propertyOutlets = (outlets.data ?? []).filter((o) => o.propertyId === propertyId);
  const snapshot = board.data?.propertyId === propertyId ? board.data : undefined;
  const orders = snapshot?.activeOrders ?? [];
  const scopedOutlet = propertyOutlets.some((o) => o.id === outletFilter) ? outletFilter : 'all';
  useWorkspaceScope({
    propertyId,
    propertyName: admin ? propertyName : undefined,
    outletId: scopedOutlet === 'all' ? undefined : scopedOutlet,
    outletName:
      scopedOutlet === 'all'
        ? undefined
        : outletName(propertyOutlets.find((o) => o.id === scopedOutlet)!),
  });
  const scopedOrders = orders.filter((o) => scopedOutlet === 'all' || o.outletId === scopedOutlet);
  const atRisk = scopedOrders
    .filter((o) => o.sla !== 'on_track')
    .sort(
      (a, b) =>
        Number(b.sla === 'breached') - Number(a.sla === 'breached') || b.ageSeconds - a.ageSeconds,
    );
  const readyCount = scopedOrders.filter((o) => o.status === 'ready').length;
  const query = search.trim().toLocaleLowerCase();
  const matching = scopedOrders.filter(
    (o) =>
      (!method || o.paymentMethod === method) &&
      (filter === 'All' ||
        (filter === 'Ready'
          ? o.status === 'ready'
          : filter === 'Delayed'
            ? o.sla === 'breached'
            : o.sla !== 'on_track')) &&
      (matchesOrderLabel(query, o) ??
        `${o.number} ${destination(o)} ${outletName(o.outlet)} ${o.items.map((i) => i.menuItemSnapshot.name ?? '').join(' ')}`
          .toLocaleLowerCase()
          .includes(query)),
  );
  matching.sort((a, b) =>
    sort === 'newest'
      ? a.ageSeconds - b.ageSeconds
      : sort === 'priority'
        ? Number(b.sla === 'breached') - Number(a.sla === 'breached') ||
          Number(b.sla === 'at_risk') - Number(a.sla === 'at_risk') ||
          b.ageSeconds - a.ageSeconds
        : b.ageSeconds - a.ageSeconds,
  );
  // Give every service lane its own visible allowance so a busy new-order queue
  // cannot hide ready deliveries behind the first twelve records.
  const visible =
    design.layout === 'board'
      ? lanes.flatMap((lane) => matching.filter(lane.matches).slice(0, limit))
      : matching.slice(0, limit);
  const changeFilter = (value: Filter) => {
    setFilter(value);
    setLimit(12);
  };

  const [lastProperty, lastFor] = useState<string>();
  const [statsRefresh, refreshStats] = useState(0);
  const refresh = () => {
    refreshStats((n) => n + 1);
    void outlets.refetch();
    if (admin) void properties.refetch();
    if (canReadLive) void board.refetch();
  };
  const title =
    design.id === 'dispatch'
      ? 'Service dispatch'
      : design.id === 'minimal_ledger'
        ? 'Service register'
        : design.id === 'focus_console'
          ? 'Service console'
          : 'Operations overview';
  const headline = design.id === 'concierge' ? 'A thoughtful service starts here.' : title;
  const hasSnapshot = Boolean(snapshot);
  const scopeLoading = outlets.isPending || (admin && properties.isPending);
  const scopeError = outlets.isError || (admin && properties.isError);
  const olderOrders = scopedOrders.filter((order) => order.ageSeconds >= 86400).length;
  const selectedCurrent = selectedOrder
    ? (orders.find((order) => order.id === selectedOrder.id) ?? selectedOrder)
    : null;
  const selectedMissing = Boolean(
    selectedOrder &&
    hasSnapshot &&
    !board.isError &&
    !orders.some((order) => order.id === selectedOrder.id),
  );
  function focusOrders() {
    const panel = document.getElementById('dashboard-orders');
    panel?.scrollIntoView({ block: 'start' });
    panel?.focus({ preventScroll: true });
  }
  const filterOrders = (next: Filter) => {
    changeFilter(next);
    requestAnimationFrame(focusOrders);
  };
  const orderButton = (order: LiveOrder, compact = false) => (
    <button
      className="staff-secondary dashboard-view-order"
      onClick={() => setSelectedOrder(order)}
      aria-label={`View order ${order.number}`}
    >
      <ArrowUpRight aria-hidden="true" />
      {!compact && <span>{graphite ? 'View order' : 'View'}</span>}
    </button>
  );
  const ticket = (order: LiveOrder) => (
    <article className="dashboard-order" key={order.id} data-priority={order.sla}>
      <header>
        <strong>{destination(order)}</strong>
        <Status order={order} />
      </header>
      <div className="ticket-origin">
        <span>{outletName(order.outlet)}</span>
        <span className="overview-stage">{stageName(order.status)}</span>
      </div>
      <span className="ticket-number">#{order.number}</span>
      <div className="ticket-items">
        {order.items.slice(0, 2).map((item) => (
          <div key={item.id}>
            <b>{item.quantity}×</b>
            <span title={item.menuItemSnapshot.name}>
              {item.menuItemSnapshot.name || 'Menu item'}
            </span>
          </div>
        ))}
        {order.items.length > 2 && (
          <small>
            +{order.items.length - 2} more {order.items.length === 3 ? 'item' : 'items'}
          </small>
        )}
      </div>
      <footer>
        <span>
          <Clock3 size={14} aria-hidden />
          {orderDuration(order.ageSeconds)} · {itemSummary(order)}
        </span>
        {orderButton(order, true)}
      </footer>
    </article>
  );
  return (
    <main className={`staff-page dashboard-page staff-overview dashboard-design--${design.id}`}>
      {!pos?.practice && user && propertyId && canSee(user, '/split-orders', propertyId) && (
        <SplitReminder property={propertyId} />
      )}
      <header
        className={`staff-page__header${design.id === 'concierge' ? ' dashboard-welcome' : ''}`}
      >
        <div>
          {design.id !== 'concierge' && <span className="overview-eyebrow">Service workspace</span>}
          {design.id === 'concierge' && (
            <span className="dashboard-welcome__eyebrow">Hotel operations</span>
          )}
          <h1>{headline}</h1>
          <p>
            {!canReadLive && propertyId
              ? 'Choose a workspace for your shift.'
              : design.layout === 'board'
                ? 'Keep every request moving, from acceptance to delivery.'
                : 'A clear view of your service, from first order to final delivery.'}
          </p>
        </div>
        <div className="dashboard-header-actions">
          {!pos?.practice && propertyId && breakfast.data?.view && !breakfast.error && (
            <>
              <Link className="ops-button" to="/breakfast" search={{ propertyId }}>
                Breakfast register
              </Link>
              {breakfast.data.receipts && (
                <Link className="ops-button" to="/breakfast-receipts" search={{ propertyId }}>
                  Breakfast receipts
                </Link>
              )}
            </>
          )}
          {!pos?.practice && user && propertyId && canSee(user, '/split-orders', propertyId) && (
            <Link className="ops-button" to="/split-orders" search={{ propertyId }}>
              Split orders
            </Link>
          )}
          {!pos?.practice && user && propertyId && canSee(user, '/my-orders', propertyId) && (
            <>
              <Link className="ops-button" to="/my-orders" search={{ propertyId }}>
                My orders
              </Link>
              {!pos && (
                <a
                  className="ops-button"
                  href="/?practice=1"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Practice
                </a>
              )}
            </>
          )}
          {user && propertyId && (
            <PrintCentre
              key={user.id + propertyId}
              operator={user.id}
              sites={propertyOutlets
                .filter((o) =>
                  roles.some(
                    (r) =>
                      r.propertyId === propertyId &&
                      (!r.outletId || o.id === r.outletId) &&
                      (r.role === 'group_admin' ||
                        ASSISTED_ORDER_ROLES.some((role) => role === r.role)),
                  ),
                )
                .map((o) => ({ id: o.id, name: outletName(o) }))}
            />
          )}
          <SummaryButton
            propertyId={propertyId}
            lastShift={propertyId && lastProperty === propertyId ? 'latest' : undefined}
          />
          {propertyId && user && (
            <Transactions
              key={user.id + propertyId}
              property={propertyId}
              operator={user.id}
              sites={propertyOutlets.map((o) => ({ id: o.id, name: outletName(o) }))}
            />
          )}
          {quickOutletFilters && canReadLive && (
            <Link
              className="staff-primary overview-service-link"
              to="/manager"
              search={{
                outletId:
                  scopedOutlet === 'all'
                    ? (propertyOutlets[0]?.id ?? orders[0]?.outletId)
                    : scopedOutlet,
              }}
            >
              <span>Open service board</span> <ArrowUpRight aria-hidden="true" />
            </Link>
          )}
          {propertyOptions.length > 1 && (
            <label className="dashboard-property-select">
              Property
              <select
                value={propertyId}
                onChange={(event) => {
                  setSelection(event.target.value);
                  changeFilter('All');
                  setSearch('');
                  setMethod('');
                  setOutletFilter('all');
                  setSelectedOrder(null);
                }}
              >
                {propertyOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="dashboard-date">
            <CalendarDays aria-hidden="true" />
            {propertyDate(timeZone)}
          </span>
          <button
            className="dashboard-refresh"
            aria-label="Refresh service overview"
            title="Refresh service overview"
            disabled={outlets.isFetching || properties.isFetching || board.isFetching}
            onClick={refresh}
          >
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>
      {!pos?.practice && user && propertyId && (
        <MyStats
          changePeriod={(period) => lastFor(period === 'last_shift' ? propertyId : undefined)}
          key={propertyId + user.id}
          user={user}
          propertyId={propertyId}
          refresh={statsRefresh}
        />
      )}
      {(outlets.isError || (admin && properties.isError) || board.isError) && (
        <p className="form-error" role="alert">
          Some service information could not be refreshed.{' '}
          {board.data ? 'The last successful snapshot is shown.' : 'Try refreshing again.'}{' '}
          <button onClick={refresh}>Retry</button>
        </p>
      )}
      {(outlets.isLoading ||
        (admin && properties.isLoading) ||
        (canReadLive && board.isLoading)) && (
        <LoadingSkeleton label="Loading your service overview…" />
      )}
      {canReadLive && (
        <>
          <section
            className={`overview-snapshot${board.isError ? ' is-stale' : ''}`}
            aria-label="Operational data scope"
          >
            <div>
              <span className="overview-live-dot" aria-hidden="true" />
              <strong>{propertyName ?? 'Selected property'}</strong>
              <span>
                {scopedOutlet === 'all'
                  ? 'All outlets'
                  : outletName(propertyOutlets.find((outlet) => outlet.id === scopedOutlet)!)}
              </span>
            </div>
            <p>
              {hasSnapshot
                ? `${board.isError ? 'Last successful snapshot' : 'Updated'} ${new Date(board.dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Waiting for service data'}{' '}
              · Refreshes every 15 seconds{timeZone ? ` · ${timeZone}` : ''}
            </p>
          </section>
          <div className="metric-grid" data-staff-widgets="">
            <Metric
              title="Active orders"
              value={hasSnapshot ? scopedOrders.length : null}
              detail={scopedOutlet === 'all' ? 'Across this property' : 'In the selected outlet'}
              icon={<ClipboardList aria-hidden="true" />}
              onClick={() => filterOrders('All')}
              selected={filter === 'All'}
              disabled={!hasSnapshot}
            />
            <Metric
              title="Ready to deliver"
              value={hasSnapshot ? readyCount : null}
              detail="Waiting for collection"
              icon={<PackageCheck aria-hidden="true" />}
              onClick={() => filterOrders('Ready')}
              selected={filter === 'Ready'}
              disabled={!hasSnapshot}
            />
            <Metric
              title="Needs attention"
              value={hasSnapshot ? atRisk.length : null}
              detail="At risk or delayed"
              icon={<AlertCircle aria-hidden="true" />}
              onClick={() => filterOrders('Attention')}
              selected={filter === 'Attention'}
              disabled={!hasSnapshot}
            />
            <Metric
              title="Completed today"
              value={snapshot?.completedToday ?? null}
              detail="Property total · since local midnight"
              icon={<CircleCheck aria-hidden="true" />}
            />
          </div>
          <section className="overview-pulse" aria-labelledby="overview-pulse-title">
            <header>
              <div>
                <h2 id="overview-pulse-title">Service at a glance</h2>
                <p>Active work in the selected outlet scope</p>
              </div>
              <span>
                {hasSnapshot
                  ? `${readyCount} ready · ${atRisk.length} need attention`
                  : 'Waiting for a snapshot'}
              </span>
            </header>
            <div className="overview-stage-grid" data-staff-widgets="">
              {lanes.map((lane) => {
                const count = scopedOrders.filter(lane.matches).length;
                return (
                  <div className="overview-stage-summary" key={lane.name}>
                    <lane.icon aria-hidden="true" />
                    <span>{lane.name}</span>
                    <strong>{hasSnapshot ? count : '—'}</strong>
                    <div className="overview-stage-track" aria-hidden="true">
                      <i
                        style={{
                          width: `${scopedOrders.length ? (count / scopedOrders.length) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            {hasSnapshot && olderOrders > 0 && (
              <div className="overview-backlog">
                <AlertCircle aria-hidden="true" />
                <p>
                  {olderOrders} {olderOrders === 1 ? 'order has' : 'orders have'} been open for at
                  least 24 hours. These records remain in the active queue until their status is
                  resolved.
                </p>
                <button
                  className="staff-secondary"
                  aria-pressed={filter === 'Delayed'}
                  onClick={() => filterOrders('Delayed')}
                >
                  Review delayed orders
                </button>
              </div>
            )}
          </section>
          <div className="dashboard-layout" data-layout={design.layout}>
            <section
              className="staff-panel dashboard-orders"
              id="dashboard-orders"
              aria-labelledby="dashboard-orders-title"
              tabIndex={quickOutletFilters ? -1 : undefined}
            >
              <div className="panel-heading">
                <div>
                  <h2 id="dashboard-orders-title">
                    {graphite
                      ? 'Service queue'
                      : design.layout === 'board'
                        ? 'Live service board'
                        : design.id === 'minimal_ledger'
                          ? 'Order register'
                          : 'Service orders'}
                  </h2>
                  <p>The current queue, with priorities kept in view</p>
                </div>
                <span className="dashboard-order-count">
                  {hasSnapshot ? scopedOrders.length : '—'} active
                </span>
              </div>
              <div className="dashboard-toolbar">
                <div className="dashboard-filters" role="group" aria-label="Filter orders">
                  {(['All', 'Attention', 'Ready'] as Filter[]).map((value) => (
                    <button
                      key={value}
                      aria-label={value}
                      aria-pressed={filter === value}
                      onClick={() => changeFilter(value)}
                    >
                      {value}
                      <span className="overview-filter-count">
                        {hasSnapshot
                          ? value === 'All'
                            ? scopedOrders.length
                            : value === 'Ready'
                              ? readyCount
                              : atRisk.length
                          : '—'}
                      </span>
                    </button>
                  ))}
                </div>
                <label className="dashboard-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Search orders"
                    placeholder="Search orders, labels or items…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setLimit(12);
                    }}
                  />
                </label>
                <PaymentFilter
                  value={method}
                  change={(value) => {
                    setMethod(value);
                    setLimit(12);
                  }}
                />
                <select
                  aria-label="Filter by outlet"
                  value={scopedOutlet}
                  onChange={(e) => {
                    setOutletFilter(e.target.value);
                    setLimit(12);
                  }}
                >
                  <option value="all">All outlets</option>
                  {propertyOutlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {outletName(o)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overview-queue-context">
                <span>
                  {scopedOutlet === 'all'
                    ? 'All outlets'
                    : outletName(
                        propertyOutlets.find((outlet) => outlet.id === scopedOutlet)!,
                      )}{' '}
                  · {hasSnapshot ? `${matching.length} matching` : 'Awaiting data'}
                </span>
                <label>
                  <SlidersHorizontal aria-hidden="true" />
                  Sort orders
                  <select
                    aria-label="Sort orders"
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value as typeof sort);
                      setLimit(12);
                    }}
                  >
                    <option value="oldest">Oldest first</option>
                    <option value="priority">Priority first</option>
                    <option value="newest">Newest first</option>
                  </select>
                </label>
                {(filter !== 'All' || method || search || scopedOutlet !== 'all') && (
                  <button
                    className="staff-secondary"
                    type="button"
                    onClick={() => {
                      changeFilter('All');
                      setSearch('');
                      setMethod('');
                      setOutletFilter('all');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {hasSnapshot && !matching.length && (
                <p className="panel-empty" role="status">
                  {orders.length
                    ? 'No orders match your search or filters.'
                    : 'No active orders. New orders will appear here during service.'}
                </p>
              )}
              {design.layout === 'board' && hasSnapshot ? (
                <div className="dashboard-lanes">
                  {lanes.map((lane) => (
                    <section className="dashboard-lane" key={lane.name} aria-label={lane.name}>
                      <header>
                        <lane.icon aria-hidden="true" />
                        <h3>{lane.name}</h3>
                        <span>{matching.filter(lane.matches).length}</span>
                      </header>
                      {visible.filter(lane.matches).map(ticket)}
                      {!matching.some(lane.matches) && (
                        <p className="dashboard-lane-empty">No matching orders</p>
                      )}
                    </section>
                  ))}
                </div>
              ) : (
                visible.length > 0 &&
                (design.layout === 'cards' ? (
                  <div className="dashboard-order-grid">{visible.map(ticket)}</div>
                ) : (
                  <div className="dashboard-table">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Order</th>
                          <th scope="col">Destination</th>
                          <th scope="col">Status</th>
                          <th scope="col">Elapsed</th>
                          <th scope="col">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((order) => (
                          <tr key={order.id} data-priority={order.sla}>
                            <td>
                              <strong>#{order.number}</strong>
                              <span>{itemSummary(order)}</span>
                            </td>
                            <td>
                              <strong>{destination(order)}</strong>
                              <span>{outletName(order.outlet)}</span>
                            </td>
                            <td>
                              <Status order={order} />
                              <small className="overview-stage">{stageName(order.status)}</small>
                            </td>
                            <td>{orderDuration(order.ageSeconds)}</td>
                            <td>{orderButton(order)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              )}
              {hasSnapshot && (
                <footer className="dashboard-updated">
                  <span role="status">
                    Showing {visible.length} of {matching.length} matching orders · Updated{' '}
                    {new Date(board.dataUpdatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    . Refreshes every 15 seconds.
                  </span>
                  {visible.length < matching.length && (
                    <button className="staff-secondary" onClick={() => setLimit((n) => n + 12)}>
                      Show more orders
                    </button>
                  )}
                </footer>
              )}
            </section>
            <aside className="dashboard-secondary" aria-label="Service watch">
              <section className="staff-panel dashboard-priorities">
                <h2>Needs attention</h2>
                {!hasSnapshot ? (
                  <p className="panel-empty">Waiting for service data.</p>
                ) : atRisk.length ? (
                  atRisk.slice(0, 4).map((order) => (
                    <button
                      className="dashboard-priority"
                      data-priority={order.sla}
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      aria-label={`Review priority order ${order.number}`}
                    >
                      <AlertCircle aria-hidden="true" />
                      <span>
                        <strong>
                          {destination(order)} · #{order.number}
                        </strong>
                        <small>{outletName(order.outlet)}</small>
                        <small>
                          {order.sla === 'breached'
                            ? `${orderDuration(order.ageSeconds)} elapsed · Delayed`
                            : 'Approaching service target'}
                        </small>
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="panel-empty">All active orders are within their service targets.</p>
                )}
                {design.id === 'minimal_ledger' && atRisk[0] && (
                  <div className="dashboard-inspector">
                    <h3>Priority order items</h3>
                    {atRisk[0].items.map((item) => (
                      <p key={item.id}>
                        {item.quantity} × {item.menuItemSnapshot.name ?? 'Menu item'}
                      </p>
                    ))}
                    <button className="staff-secondary" onClick={() => setSelectedOrder(atRisk[0])}>
                      Open priority order
                    </button>
                  </div>
                )}
              </section>
              <section className="staff-panel dashboard-outlets">
                <h2>
                  Outlet health <span>{propertyOutlets.length} outlets</span>
                </h2>
                {outlets.isError ? (
                  <p className="panel-empty">Outlet availability could not be refreshed.</p>
                ) : outlets.isPending ? (
                  <LoadingSkeleton label="Loading outlet availability…" />
                ) : (
                  !propertyOutlets.length && (
                    <p className="panel-empty">No outlets are available in this property.</p>
                  )
                )}
                {propertyOutlets.map((outlet) =>
                  quickOutletFilters ? (
                    <button
                      type="button"
                      className={`dashboard-outlet ${graphite ? 'graphite-outlet-filter' : 'slate-outlet-filter'}`}
                      key={outlet.id}
                      aria-label={`Show ${outletName(outlet)} orders`}
                      aria-pressed={scopedOutlet === outlet.id}
                      onClick={() => {
                        setOutletFilter(scopedOutlet === outlet.id ? 'all' : outlet.id);
                        setLimit(12);
                        const ordersPanel = document.getElementById('dashboard-orders');
                        ordersPanel?.scrollIntoView({ block: 'start' });
                        ordersPanel?.focus({ preventScroll: true });
                      }}
                    >
                      <Store aria-hidden="true" />
                      <span
                        className={graphite ? 'graphite-outlet-identity' : 'slate-outlet-identity'}
                      >
                        <strong>{outletName(outlet)}</strong>
                        <small>
                          {outlet.isAcceptingOrders
                            ? 'Accepting orders'
                            : `Paused${outlet.pausedReason ? ` · ${outlet.pausedReason}` : ''}`}
                        </small>
                      </span>
                      <span className={graphite ? 'graphite-outlet-volume' : 'slate-outlet-volume'}>
                        {hasSnapshot ? orders.filter((o) => o.outletId === outlet.id).length : '—'}{' '}
                        active
                        <ArrowUpRight aria-hidden="true" />
                      </span>
                    </button>
                  ) : (
                    <div className="dashboard-outlet" key={outlet.id}>
                      <Store aria-hidden="true" />
                      <div>
                        <strong>{outletName(outlet)}</strong>
                        <small>
                          {outlet.isAcceptingOrders
                            ? 'Accepting orders'
                            : `Paused${outlet.pausedReason ? ` · ${outlet.pausedReason}` : ''}`}
                        </small>
                      </div>
                      <span>
                        {hasSnapshot ? orders.filter((o) => o.outletId === outlet.id).length : '—'}{' '}
                        active
                      </span>
                    </div>
                  ),
                )}
              </section>
            </aside>
          </div>
        </>
      )}
      {!canReadLive && !scopeLoading && !scopeError && propertyId && (
        <section className="daily-workspaces">
          <h2>Your daily workspaces</h2>
          <div className="daily-workspace-grid">
            {staffNavigation(user!)
              .filter(
                (page) =>
                  page.to !== '/' && (page.group === 'Operations' || page.to === '/security'),
              )
              .map(({ to, label, description, icon: Icon }) => (
                <Link to={to} key={to} aria-label={label} className="daily-workspace-card">
                  <span className="daily-workspace-icon">
                    <Icon size={22} aria-hidden />
                  </span>
                  <span>
                    <strong>{label}</strong>
                    <small>{description}</small>
                  </span>
                  <ArrowUpRight size={17} aria-hidden />
                </Link>
              ))}
          </div>
        </section>
      )}
      {!scopeLoading && !scopeError && !propertyId && (
        <section className="staff-panel overview-no-scope">
          <Store aria-hidden="true" />
          <h2>No assigned workspace</h2>
          <p>
            No accessible property or outlet is available for this account. Contact the hotel
            administrator to review your access.
          </p>
        </section>
      )}
      {selectedCurrent && (
        <OrderDetails
          order={selectedCurrent}
          missing={selectedMissing}
          updatedAt={board.dataUpdatedAt}
          stale={board.isError}
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </main>
  );
}
function Status({ order }: { order: LiveOrder }) {
  const delayed = order.sla === 'breached';
  const risk = order.sla === 'at_risk';
  const ready = order.status === 'ready';
  return (
    <span
      className={`status-pill status-pill--${delayed ? 'delayed' : risk ? 'at_risk' : order.status}`}
    >
      {delayed || risk ? (
        <AlertCircle aria-hidden="true" />
      ) : ready ? (
        <Check aria-hidden="true" />
      ) : (
        <Clock3 aria-hidden="true" />
      )}
      {delayed ? 'Delayed' : risk ? 'At risk' : ready ? 'Ready' : order.status.replaceAll('_', ' ')}
    </span>
  );
}
function Metric({
  title,
  value,
  detail,
  icon,
  onClick,
  selected,
  disabled,
}: {
  title: string;
  value: number | null;
  detail: string;
  icon: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const content = (
    <>
      <span className="dashboard-metric-title">
        {title}
        {icon}
      </span>
      <strong>{value ?? '—'}</strong>
      <small>{detail}</small>
    </>
  );
  return onClick ? (
    <button
      className="metric-card dashboard-metric"
      onClick={onClick}
      aria-pressed={selected}
      disabled={disabled}
      aria-label={`Filter ${title.toLowerCase()}: ${value ?? 'unavailable'}. ${detail}`}
    >
      {content}
    </button>
  ) : (
    <div className="metric-card dashboard-metric">{content}</div>
  );
}
function OrderDetails({
  order,
  onClose,
  missing,
  stale,
  updatedAt,
}: {
  order: LiveOrder;
  onClose: () => void;
  missing: boolean;
  stale: boolean;
  updatedAt: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="management-dialog management-drawer"
      aria-labelledby="dashboard-order-title"
      onClose={onClose}
    >
      <header>
        <h2 id="dashboard-order-title">Order #{order.number}</h2>
        <button aria-label="Close order details" onClick={() => ref.current?.close()}>
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="dashboard-details">
        <Status order={order} />
        {missing && (
          <p className="overview-drawer-notice" role="status">
            This order is no longer in the active queue. Open the service board to check its latest
            record.
          </p>
        )}
        {stale && (
          <p className="overview-drawer-notice" role="status">
            The latest refresh failed. Details from the last successful snapshot are shown.
          </p>
        )}
        <dl>
          <dt>Service stage</dt>
          <dd>{stageName(order.status)}</dd>
          {order.placedAt && (
            <>
              <dt>Times</dt>
              <dd>
                <OrderTimes order={order} />
              </dd>
            </>
          )}
          {order.placementNote && (
            <>
              <dt>Order entry</dt>
              <dd>{order.placementNote}</dd>
            </>
          )}
          <dt>Snapshot updated</dt>
          <dd>{new Date(updatedAt).toLocaleString()}</dd>
          <dt>Destination</dt>
          <dd>{destination(order)}</dd>
          <dt>Outlet</dt>
          <dd>{outletName(order.outlet)}</dd>
          <dt>Elapsed at snapshot</dt>
          <dd>{orderDuration(order.ageSeconds)}</dd>
        </dl>
        <h3>Order items</h3>
        <ul>
          {order.items.map((item) => (
            <li key={item.id}>
              <strong>
                {item.quantity} × {item.menuItemSnapshot.name ?? 'Menu item'}
              </strong>
            </li>
          ))}
        </ul>
        <PrintOrder outletId={order.outletId} reference={order.id} />
        <p>Use the service board for the latest status and order actions.</p>
        <Link
          className="staff-primary"
          to="/manager"
          search={{ outletId: order.outletId }}
          onClick={() => ref.current?.close()}
        >
          Open service board
        </Link>
      </div>
    </dialog>
  );
}
