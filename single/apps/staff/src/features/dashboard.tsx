import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { useStaffAppearance } from '../lib/appearance.js';
import { AlertCircle, Check, Clock3, RefreshCw } from 'lucide-react';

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
const outletName = (outlet: { nameI18n: Record<string, string> }) =>
  outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? 'Outlet';
const destination = (order: LiveOrder) =>
  order.room?.number
    ? `Room ${order.room.number}`
    : order.table?.label
      ? `Table ${order.table.label}`
      : 'Pickup';

export function DashboardPage() {
  const user = currentUser();
  const appearance = useStaffAppearance();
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
  const [filter, setFilter] = useState('All');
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
  const matching = orders.filter(
    (o) => filter === 'All' || (filter === 'Ready' ? o.status === 'ready' : o.sla === 'breached'),
  );
  const visible = matching.slice(0, 12);
  const atRisk = orders.filter((o) => o.sla !== 'on_track');
  const cards = appearance.data?.theme === 'graphite_night';
  const refresh = () => {
    void outlets.refetch();
    if (admin) void properties.refetch();
    if (canReadLive) void board.refetch();
  };
  return (
    <main className="staff-page dashboard-page">
      <header className="staff-page__header">
        <div>
          <h1>Operations overview</h1>
          <p>Live service activity across your outlets</p>
        </div>
        <div className="dashboard-header-actions">
          {propertyOptions.length > 1 && (
            <label className="dashboard-property-select">
              Property
              <select
                value={propertyId}
                onChange={(event) => {
                  setSelection(event.target.value);
                  setFilter('All');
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
            Today ·{' '}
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
              value={board.data ? board.data.totalInFlight : null}
              detail="Across this property"
            />
            <Metric
              title="Ready to deliver"
              value={board.data ? orders.filter((o) => o.status === 'ready').length : null}
              detail="Awaiting delivery"
            />
            <Metric
              title="Needs attention"
              value={board.data ? atRisk.length : null}
              detail="At risk or delayed"
            />
            <Metric
              title="Completed today"
              value={board.data ? board.data.completedToday : null}
              detail="Since 00:00 local time"
            />
          </div>
          <div className="dashboard-layout">
            <section className="staff-panel">
              <div className="panel-heading">
                <h2>Recent orders</h2>
                <div className="dashboard-filters" role="group" aria-label="Filter orders">
                  {['All', 'Ready', 'Delayed'].map((value) => (
                    <button
                      key={value}
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
              {board.data && !visible.length && (
                <p className="panel-empty">
                  {orders.length
                    ? 'No orders match this filter.'
                    : 'No active orders. New orders will appear here during service.'}
                </p>
              )}
              {visible.length > 0 &&
                (cards ? (
                  <div className="dashboard-order-grid">
                    {visible.map((order) => (
                      <article className="dashboard-order" key={order.id}>
                        <header>
                          <strong>#{order.number}</strong>
                          <Status order={order} />
                        </header>
                        <p>{destination(order)}</p>
                        <small>
                          {outletName(order.outlet)} · {itemCount(order)} items
                        </small>
                        <footer>
                          <span>{Math.floor(order.ageSeconds / 60)} min elapsed</span>
                          <button
                            className="staff-secondary"
                            onClick={() => setSelectedOrder(order)}
                            aria-label={`View order ${order.number}`}
                          >
                            View order
                          </button>
                        </footer>
                      </article>
                    ))}
                  </div>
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
                          <tr key={order.id}>
                            <td>
                              <strong>#{order.number}</strong>
                              <span>{itemCount(order)} items</span>
                            </td>
                            <td>
                              <strong>{destination(order)}</strong>
                              <span>{outletName(order.outlet)}</span>
                            </td>
                            <td>
                              <Status order={order} />
                            </td>
                            <td>{Math.floor(order.ageSeconds / 60)} min</td>
                            <td>
                              <button
                                className="staff-secondary"
                                onClick={() => setSelectedOrder(order)}
                                aria-label={`View order ${order.number}`}
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              {board.data && (
                <p className="dashboard-updated" role="status">
                  Showing {visible.length} of {matching.length} matching orders · Updated{' '}
                  {new Date(board.dataUpdatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  . Refreshes every 15 seconds.
                </p>
              )}
            </section>
            <aside className="dashboard-secondary staff-panel">
              <section>
                <h2>Needs attention</h2>
                {!board.data ? (
                  <p className="panel-empty">Waiting for service data.</p>
                ) : atRisk.length ? (
                  atRisk.slice(0, 4).map((order) => (
                    <div className="staff-list__row" key={order.id}>
                      <AlertCircle aria-hidden="true" />
                      <div>
                        <strong>
                          {destination(order)} · Order #{order.number}
                        </strong>
                        <small>
                          {outletName(order.outlet)} ·{' '}
                          {order.sla === 'breached' ? 'Delayed' : 'Approaching target'}
                        </small>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="panel-empty">All active orders are within their service targets.</p>
                )}
              </section>
              <section>
                <h2>Outlet workload</h2>
                {propertyOutlets.map((outlet) => (
                  <div className="staff-list__row" key={outlet.id}>
                    <span>
                      {outletName(outlet)}
                      {!outlet.isAcceptingOrders ? ' · Paused' : ''}
                    </span>
                    <strong>
                      {board.data ? orders.filter((o) => o.outletId === outlet.id).length : '—'}{' '}
                      active
                    </strong>
                  </div>
                ))}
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

const itemCount = (order: LiveOrder) => order.items.reduce((n, item) => n + item.quantity, 0);
function Status({ order }: { order: LiveOrder }) {
  const delayed = order.sla === 'breached';
  const ready = order.status === 'ready';
  return (
    <span className={`status-pill status-pill--${delayed ? 'delayed' : order.status}`}>
      {delayed ? (
        <AlertCircle aria-hidden="true" />
      ) : ready ? (
        <Check aria-hidden="true" />
      ) : (
        <Clock3 aria-hidden="true" />
      )}
      {delayed
        ? 'Delayed'
        : ready
          ? 'Ready'
          : order.sla === 'at_risk'
            ? 'At risk'
            : order.status.replaceAll('_', ' ')}
    </span>
  );
}
function Metric({ title, value, detail }: { title: string; value: number | null; detail: string }) {
  return (
    <div className="metric-card">
      <span>{title}</span>
      <strong>{value ?? '—'}</strong>
      <small>{detail}</small>
    </div>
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
          ×
        </button>
      </header>
      <div className="dashboard-details">
        <Status order={order} />
        <dl>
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
