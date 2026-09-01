import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';

export const Route = createFileRoute('/manager')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: ManagerPage,
});

interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
}
interface LiveOrder {
  id: string;
  number: string;
  outletId: string;
  status: string;
  placedAt: string;
  totalMinor: number;
  currency: string;
  paymentMethod: string;
  ageSeconds: number;
  sla: 'on_track' | 'at_risk' | 'breached';
  outlet: { nameI18n: Record<string, string> };
  items: Array<{ id: string; quantity: number; menuItemSnapshot: { name?: string } }>;
}
interface LiveBoard {
  propertyId: string;
  totalInFlight: number;
  activeOrders: LiveOrder[];
}
interface ManagerAction {
  id: string;
  action: string;
  amountMinor: number;
  reason: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  executionError: string | null;
  order: { number: string; status: string; currency: string; outletId: string };
}
interface ShiftReport {
  date: string;
  timeZone: string;
  totalOrders: number;
  completedOrders: number;
  voidedOrders: number;
  compedOrders: number;
  grossRevenueMinor: number;
  refundMinor: number;
  netRevenueMinor: number;
  averageOrderMinor: number;
  voidRate: number;
  deliveryTimeP50Seconds: number;
  deliveryTimeP95Seconds: number;
  topItems: Array<{ outletMenuItemId: string; name: string; quantity: number }>;
  peakHours: Array<{ hour: string; orderCount: number }>;
}

function ManagerPage() {
  const client = useQueryClient();
  const user = currentUser();
  const [outletId, setOutletId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [resultMessage, setResultMessage] = useState('');
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (!outletId && outlets.data?.[0]) setOutletId(outlets.data[0].id);
  }, [outletId, outlets.data]);
  const selectedOutlet = outlets.data?.find((outlet) => outlet.id === outletId);
  const propertyId = selectedOutlet?.propertyId ?? outlets.data?.[0]?.propertyId ?? '';

  const board = useQuery({
    queryKey: ['manager-live', propertyId],
    queryFn: () => api<LiveBoard>(`/api/v1/staff/property/${propertyId}/live`),
    enabled: Boolean(propertyId),
    refetchInterval: 15_000,
  });
  const actions = useQuery({
    queryKey: ['manager-actions', propertyId],
    queryFn: () => api<ManagerAction[]>(`/api/v1/staff/property/${propertyId}/manager-actions`),
    enabled: Boolean(propertyId),
    refetchInterval: 15_000,
  });
  const report = useQuery({
    queryKey: ['manager-report', outletId, date],
    queryFn: () => api<ShiftReport>(`/api/v1/staff/outlet/${outletId}/shift-report?date=${date}`),
    enabled: Boolean(outletId && date),
  });

  useEffect(() => {
    if (!propertyId) return;
    const socket = connectStaffRealtime();
    socket.emit('join', { room: `manager:${propertyId}` });
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['manager-live', propertyId] });
      void client.invalidateQueries({ queryKey: ['manager-actions', propertyId] });
      void client.invalidateQueries({ queryKey: ['manager-report'] });
    };
    socket.on('order.status', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.disconnect();
    };
  }, [client, propertyId]);

  const refreshAll = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['manager-live', propertyId] }),
      client.invalidateQueries({ queryKey: ['manager-actions', propertyId] }),
      client.invalidateQueries({ queryKey: ['manager-report'] }),
    ]);
  };
  const requestAction = useMutation({
    mutationFn: (input: {
      orderId: string;
      action: string;
      reason: string;
      amountMinor?: number;
    }) =>
      api<ManagerAction>(`/api/v1/staff/orders/${input.orderId}/manager-action`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          action: input.action,
          reason: input.reason,
          amountMinor: input.amountMinor,
        }),
      }),
    onSuccess: async (action) => {
      setResultMessage(
        action.status === 'pending'
          ? 'Submitted for independent administrator approval.'
          : 'Manager action completed.',
      );
      await refreshAll();
    },
  });
  const decide = useMutation({
    mutationFn: (input: { id: string; decision: 'approve' | 'reject'; reason: string }) =>
      api(`/api/v1/staff/manager-actions/${input.id}/${input.decision}`, {
        method: 'POST',
        body: JSON.stringify({ reason: input.reason }),
      }),
    onSuccess: refreshAll,
  });
  const canApprove = user?.roles.some((role) =>
    ['property_admin', 'group_admin'].includes(role.role),
  );
  const pending = useMemo(
    () => (actions.data ?? []).filter((action) => action.status === 'pending'),
    [actions.data],
  );
  const breached = (board.data?.activeOrders ?? []).filter(
    (order) => order.sla === 'breached',
  ).length;

  return (
    <main className="staff-page manager-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Manager control room</span>
          <h1>Service command</h1>
          <p>Live SLAs, controlled adjustments, and shift performance in one view.</p>
        </div>
        <span className={`connection-chip ${board.isFetching ? 'is-syncing' : ''}`}>
          {board.isFetching ? 'Syncing' : 'Live'}
        </span>
      </header>

      <div className="scope-bar manager-scope">
        <label>
          Outlet
          <select value={outletId} onChange={(event) => setOutletId(event.target.value)}>
            {(outlets.data ?? []).map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {displayName(outlet.nameI18n)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Report date
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
      </div>

      <div className="metric-grid manager-metrics">
        <Metric label="In flight" value={board.data?.totalInFlight ?? 0} />
        <Metric label="SLA breaches" value={breached} tone={breached ? 'danger' : 'default'} />
        <Metric
          label="Pending approvals"
          value={pending.length}
          tone={pending.length ? 'warn' : 'default'}
        />
        <Metric label="Net sales" value={money(report.data?.netRevenueMinor ?? 0, 'NGN')} />
      </div>

      {(requestAction.error || decide.error) && (
        <p className="form-error">{requestAction.error?.message ?? decide.error?.message}</p>
      )}
      {resultMessage ? <p className="form-success">{resultMessage}</p> : null}

      <section className="manager-grid">
        <div className="staff-panel manager-live span-2">
          <div className="panel-heading">
            <div>
              <h2>Property-wide service board</h2>
              <p>Oldest orders first; red rows have passed the outlet lead-time SLA.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Outlet / items</th>
                  <th>Status</th>
                  <th>Age</th>
                  <th>Value</th>
                  <th>Control</th>
                </tr>
              </thead>
              <tbody>
                {(board.data?.activeOrders ?? []).map((order) => (
                  <tr key={order.id} className={`sla-row sla-row--${order.sla}`}>
                    <td>
                      <strong>#{order.number}</strong>
                      <span>{order.paymentMethod.replaceAll('_', ' ')}</span>
                    </td>
                    <td>
                      <strong>{displayName(order.outlet.nameI18n)}</strong>
                      <span>
                        {order.items
                          .map(
                            (item) => `${item.quantity}× ${item.menuItemSnapshot.name ?? 'Item'}`,
                          )
                          .join(', ')}
                      </span>
                    </td>
                    <td>
                      <Status value={order.status} />
                    </td>
                    <td>
                      <strong>{duration(order.ageSeconds)}</strong>
                      <span>{order.sla.replace('_', ' ')}</span>
                    </td>
                    <td>
                      <strong>{money(order.totalMinor, order.currency)}</strong>
                    </td>
                    <td>
                      <button
                        className="manager-control"
                        disabled={requestAction.isPending}
                        onClick={() => promptAction(order, requestAction.mutate)}
                      >
                        Refund / void / comp
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!board.isLoading && !board.data?.activeOrders.length ? (
            <p className="panel-empty">No orders are currently in flight.</p>
          ) : null}
        </div>

        <div className="staff-panel">
          <div className="panel-heading">
            <div>
              <h2>Independent approvals</h2>
              <p>High-value requests require a second administrator.</p>
            </div>
          </div>
          <ul className="approval-list">
            {pending.map((action) => (
              <li key={action.id}>
                <div>
                  <Status value={action.action} />
                  <strong>
                    Order #{action.order.number} ·{' '}
                    {money(action.amountMinor, action.order.currency)}
                  </strong>
                  <p>{action.reason}</p>
                  <span>{new Date(action.requestedAt).toLocaleString()}</span>
                </div>
                {canApprove ? (
                  <div className="approval-actions">
                    <button
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({
                          id: action.id,
                          decision: 'approve',
                          reason: 'Approved after review',
                        })
                      }
                    >
                      Approve
                    </button>
                    <button
                      className="reject-button"
                      disabled={decide.isPending}
                      onClick={() => {
                        const reason = window.prompt('Why is this request rejected?');
                        if (reason?.trim())
                          decide.mutate({ id: action.id, decision: 'reject', reason });
                      }}
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <span className="approval-note">Administrator review required</span>
                )}
              </li>
            ))}
          </ul>
          {!pending.length ? <p className="panel-empty">No requests await approval.</p> : null}
        </div>

        <ActionForm busy={requestAction.isPending} submit={requestAction.mutate} />

        <div className="staff-panel span-2">
          <div className="panel-heading">
            <div>
              <h2>Shift report</h2>
              <p>
                {report.data
                  ? `${report.data.date} · ${report.data.timeZone}`
                  : 'Select an outlet and date.'}
              </p>
            </div>
          </div>
          {report.data ? <ShiftReportView report={report.data} /> : null}
        </div>
      </section>
    </main>
  );
}

function ActionForm({
  busy,
  submit,
}: {
  busy: boolean;
  submit: (input: {
    orderId: string;
    action: string;
    reason: string;
    amountMinor?: number;
  }) => void;
}) {
  const [orderId, setOrderId] = useState('');
  const [action, setAction] = useState('refund');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit({
      orderId: orderId.trim(),
      action,
      reason: reason.trim(),
      amountMinor: amount ? Math.round(Number(amount) * 100) : undefined,
    });
  };
  return (
    <div className="staff-panel">
      <div className="panel-heading">
        <div>
          <h2>New adjustment</h2>
          <p>Use an order UUID for completed orders not shown on the live board.</p>
        </div>
      </div>
      <form className="manager-action-form" onSubmit={onSubmit}>
        <label>
          Order ID
          <input required value={orderId} onChange={(event) => setOrderId(event.target.value)} />
        </label>
        <label>
          Action
          <select value={action} onChange={(event) => setAction(event.target.value)}>
            <option value="refund">Refund</option>
            <option value="void">Void</option>
            <option value="comp">Comp</option>
          </select>
        </label>
        <label>
          Amount (NGN, blank for full)
          <input
            min="0.01"
            step="0.01"
            type="number"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label>
          Reason
          <textarea
            required
            minLength={3}
            maxLength={500}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <button disabled={busy}>Submit controlled action</button>
      </form>
    </div>
  );
}

function ShiftReportView({ report }: { report: ShiftReport }) {
  return (
    <div className="shift-report">
      <div className="shift-stat-grid">
        <Metric label="Orders" value={report.totalOrders} />
        <Metric label="AOV" value={money(report.averageOrderMinor, 'NGN')} />
        <Metric
          label="Voids"
          value={`${report.voidedOrders} · ${(report.voidRate * 100).toFixed(1)}%`}
        />
        <Metric
          label="Delivery p50 / p95"
          value={`${duration(report.deliveryTimeP50Seconds)} / ${duration(report.deliveryTimeP95Seconds)}`}
        />
      </div>
      <div className="report-columns">
        <div>
          <h3>Top items</h3>
          <ol>
            {report.topItems.map((item) => (
              <li key={item.outletMenuItemId}>
                <span>{item.name}</span>
                <strong>{item.quantity}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Peak hours</h3>
          <ol>
            {report.peakHours.slice(0, 8).map((hour) => (
              <li key={hour.hour}>
                <span>{hour.hour}</span>
                <strong>{hour.orderCount} orders</strong>
              </li>
            ))}
          </ol>
        </div>
        <div className="revenue-stack">
          <h3>Revenue</h3>
          <p>
            <span>Gross</span>
            <strong>{money(report.grossRevenueMinor, 'NGN')}</strong>
          </p>
          <p>
            <span>Refunds</span>
            <strong>−{money(report.refundMinor, 'NGN')}</strong>
          </p>
          <p>
            <span>Net</span>
            <strong>{money(report.netRevenueMinor, 'NGN')}</strong>
          </p>
        </div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div className={`metric-card metric-card--${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function Status({ value }: { value: string }) {
  return <span className={`status-pill status-pill--${value}`}>{value.replaceAll('_', ' ')}</span>;
}
function displayName(value: Record<string, string>) {
  return value.en ?? Object.values(value)[0] ?? 'Outlet';
}
function duration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
function money(minor: number, currency: string) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
}
function promptAction(
  order: LiveOrder,
  submit: (input: {
    orderId: string;
    action: string;
    reason: string;
    amountMinor?: number;
  }) => void,
) {
  const action = window
    .prompt('Action: refund, void, or comp', order.status === 'placed' ? 'void' : 'comp')
    ?.trim()
    .toLowerCase();
  if (!action || !['refund', 'void', 'comp'].includes(action)) return;
  const reason = window.prompt('Reason (required for the audit trail)')?.trim();
  if (!reason) return;
  submit({ orderId: order.id, action, reason });
}
