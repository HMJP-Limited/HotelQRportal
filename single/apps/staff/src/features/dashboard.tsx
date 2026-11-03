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
} from 'lucide-react';
import { api } from '../lib/api.js';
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
}
interface LiveOrder {
  id: string;
  number: string;
  outletId: string;
  status: string;
  ageSeconds: number;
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
  const design = staffPortalDesign(appearance.data?.theme);
  const slate = design.id === 'slate_operations';
  const graphite = design.id === 'graphite_night';
  const quickOutletFilters = slate || graphite;
  const roles = user?.roles ?? [];
  const owner = roles.some((r) => r.role === 'group_admin' && !r.outletId);
  const admin = owner || roles.some((r) => r.role === 'property_admin');
  const operationalPropertyIds = new Set(
    roles
      .filter((r) => ['property_admin', 'manager'].includes(r.role) && !r.outletId)
      .map((r) => r.propertyId),
  );
  const can = (...allowed: string[]) => owner || roles.some((r) => allowed.includes(r.role));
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
  const [filter, setFilter] = useState<Filter>('All');
  const [search, setSearch] = useState('');
  const [outletFilter, setOutletFilter] = useState('all');
  const [limit, setLimit] = useState(12);
  const [selectedOrder, setSelectedOrder] = useState<LiveOrder | null>(null);
  const propertyOptions = admin
    ? (properties.data ?? [])
    : [...new Set((outlets.data ?? []).map((o) => o.propertyId))].map((id) => ({
        id,
        name: outletName(outlets.data!.find((o) => o.propertyId === id)!),
      }));
  const propertyId = propertyOptions.some((p) => p.id === selection)
    ? selection
    : (propertyOptions[0]?.id ?? '');
  const propertyName = propertyOptions.find((p) => p.id === propertyId)?.name;
  useWorkspaceScope({ propertyId, propertyName: admin ? propertyName : undefined });
  const canReadLive = Boolean(propertyId && (owner || operationalPropertyIds.has(propertyId)));
  const board = useQuery({
    queryKey: ['dashboard-live', user?.id, propertyId],
    queryFn: () => api<LiveBoard>(`/api/v1/staff/property/${propertyId}/live`),
    enabled: canReadLive,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  const propertyOutlets = (outlets.data ?? []).filter((o) => o.propertyId === propertyId);
  const orders = board.data?.activeOrders ?? [];
  const scopedOutlet = propertyOutlets.some((o) => o.id === outletFilter) ? outletFilter : 'all';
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
      (filter === 'All' ||
        (filter === 'Ready'
          ? o.status === 'ready'
          : filter === 'Delayed'
            ? o.sla === 'breached'
            : o.sla !== 'on_track')) &&
      (!query ||
        `${o.number} ${destination(o)} ${outletName(o.outlet)} ${o.items.map((i) => i.menuItemSnapshot.name ?? '').join(' ')}`
          .toLocaleLowerCase()
          .includes(query)),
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
  const refresh = () => {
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
  const review = () => {
    changeFilter('Attention');
    document
      .getElementById('dashboard-orders')
      ?.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  const hasSnapshot = Boolean(board.data);
  const orderButton = (order: LiveOrder) => (
    <button
      className="staff-secondary dashboard-view-order"
      onClick={() => setSelectedOrder(order)}
      aria-label={`View order ${order.number}`}
    >
      <ArrowUpRight aria-hidden="true" />
      <span>{graphite ? 'View order' : 'View'}</span>
    </button>
  );
  const ticket = (order: LiveOrder) => (
    <article className="dashboard-order" key={order.id} data-priority={order.sla}>
      <header>
        <strong>#{order.number}</strong>
        <Status order={order} />
      </header>
      <p>{destination(order)}</p>
      <small>{outletName(order.outlet)}</small>
      {graphite && (
        <div className="graphite-order-items">
          {order.items.slice(0, 2).map((item) => (
            <p key={item.id}>
              <span>{item.quantity}×</span> {item.menuItemSnapshot.name ?? 'Menu item'}
            </p>
          ))}
          {order.items.length > 2 && (
            <small>
              +{order.items.length - 2} more {order.items.length === 3 ? 'item' : 'items'}
            </small>
          )}
        </div>
      )}
      <footer>
        <span>
          {itemSummary(order)} · {Math.floor(order.ageSeconds / 60)} min
        </span>
        {orderButton(order)}
      </footer>
    </article>
  );
  return (
    <main className={`staff-page dashboard-page dashboard-design--${design.id}`}>
      <header
        className={`staff-page__header${design.id === 'concierge' ? ' dashboard-welcome' : ''}`}
      >
        <div>
          {slate && <span className="slate-overview-eyebrow">Your service workspace</span>}
          {design.id === 'concierge' && (
            <span className="dashboard-welcome__eyebrow">Hotel operations</span>
          )}
          <h1>{headline}</h1>
          <p>
            {design.layout === 'board'
              ? 'Keep every request moving, from acceptance to delivery.'
              : 'A clear view of your service, from first order to final delivery.'}
          </p>
        </div>
        <div className="dashboard-header-actions">
          {quickOutletFilters && canReadLive && (
            <Link
              className={`staff-secondary ${graphite ? 'graphite-service-link' : 'slate-service-link'}`}
              to="/manager"
            >
              Open service board <ArrowUpRight aria-hidden="true" />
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
            {new Intl.DateTimeFormat('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            }).format(new Date())}
          </span>
          <button
            className="dashboard-refresh"
            aria-label="Refresh service overview"
            title="Refresh service overview"
            disabled={outlets.isFetching || board.isFetching}
            onClick={refresh}
          >
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>
      {(outlets.isError || properties.isError || board.isError) && (
        <p className="form-error" role="alert">
          Some service information could not be refreshed.{' '}
          {board.data ? 'The last successful snapshot is shown.' : 'Try refreshing again.'}{' '}
          <button onClick={refresh}>Retry</button>
        </p>
      )}
      {(outlets.isLoading ||
        (admin && properties.isLoading) ||
        (canReadLive && board.isLoading)) && <p role="status">Loading your service overview…</p>}
      {canReadLive && (
        <>
          <div className="metric-grid">
            <Metric
              title="Active orders"
              value={hasSnapshot ? scopedOrders.length : null}
              detail={scopedOutlet === 'all' ? 'Across this property' : 'In the selected outlet'}
              icon={<ClipboardList aria-hidden="true" />}
              onClick={() => changeFilter('All')}
            />
            <Metric
              title="Ready to deliver"
              value={hasSnapshot ? readyCount : null}
              detail="Waiting for collection"
              icon={<PackageCheck aria-hidden="true" />}
              onClick={() => changeFilter('Ready')}
            />
            <Metric
              title="Needs attention"
              value={hasSnapshot ? atRisk.length : null}
              detail="At risk or delayed"
              icon={<AlertCircle aria-hidden="true" />}
              onClick={() => changeFilter('Attention')}
            />
            <Metric
              title="Completed today"
              value={board.data?.completedToday ?? null}
              detail="Property total · since local midnight"
              icon={<CircleCheck aria-hidden="true" />}
            />
          </div>
          {['concierge', 'night_shift'].includes(design.id) && hasSnapshot && atRisk.length > 0 && (
            <div className="dashboard-priority-banner">
              <AlertCircle aria-hidden="true" />
              <div>
                <strong>
                  {atRisk.length} {atRisk.length === 1 ? 'order needs' : 'orders need'} a closer
                  look
                </strong>
                <small>Review service priorities and keep your team aligned.</small>
              </div>
              <button className="staff-secondary" onClick={review}>
                Review <ArrowUpRight aria-hidden="true" />
              </button>
            </div>
          )}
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
                      aria-pressed={filter === value}
                      onClick={() => changeFilter(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                <label className="dashboard-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Search orders"
                    placeholder="Search orders…"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setLimit(12);
                    }}
                  />
                </label>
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
                            </td>
                            <td>{Math.floor(order.ageSeconds / 60)} min</td>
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
                            ? `${Math.floor(order.ageSeconds / 60)} min elapsed · Delayed`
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
                {!propertyOutlets.length && (
                  <p className="panel-empty">No outlets are available in this property.</p>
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
      {!canReadLive && !outlets.isLoading && (
        <section className="staff-panel">
          <h2>Your daily workspaces</h2>
          <p>Open your workspace to manage today’s service.</p>
          <div className="dashboard-links">
            {can('kitchen', 'bar', 'manager', 'property_admin') && (
              <Link className="staff-primary" to="/kds">
                Kitchen
              </Link>
            )}
            {can('runner', 'waiter', 'manager') && (
              <Link className="staff-primary" to="/runner">
                Runner
              </Link>
            )}
            {can('manager', 'property_admin') && (
              <Link className="staff-primary" to="/manager">
                Manager
              </Link>
            )}
            <Link className="staff-primary" to="/security">
              Account security
            </Link>
          </div>
        </section>
      )}
      {selectedOrder && (
        <OrderDetails order={selectedOrder} onClose={() => setSelectedOrder(null)} />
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
}: {
  title: string;
  value: number | null;
  detail: string;
  icon: ReactNode;
  onClick?: () => void;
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
      aria-label={`Filter ${title.toLowerCase()}: ${value ?? 'unavailable'}. ${detail}`}
    >
      {content}
    </button>
  ) : (
    <div className="metric-card dashboard-metric">{content}</div>
  );
}
function OrderDetails({ order, onClose }: { order: LiveOrder; onClose: () => void }) {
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
        <dl>
          <dt>Destination</dt>
          <dd>{destination(order)}</dd>
          <dt>Outlet</dt>
          <dd>{outletName(order.outlet)}</dd>
          <dt>Elapsed at snapshot</dt>
          <dd>{Math.floor(order.ageSeconds / 60)} minutes</dd>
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
        <p>Use the service board for the latest status and order actions.</p>
        <Link className="staff-primary" to="/manager" onClick={() => ref.current?.close()}>
          Open service board
        </Link>
      </div>
    </dialog>
  );
}
