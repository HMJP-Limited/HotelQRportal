import { useWorkspaceScope, validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';
import { createRequestId } from '../lib/request-id.js';

export const Route = createFileRoute('/manager')({
  validateSearch: validateWorkspaceSearch,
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
interface StaffDirectoryEntry {
  id: string;
  name: string;
  email: string;
  roleAssignments: Array<{ role: string; outletId: string | null }>;
}
interface StaffShift {
  id: string;
  userId: string;
  outletId: string | null;
  role: string;
  section: string | null;
  floor: string | null;
  startsAt: string;
  endsAt: string;
  status: string;
  notes: string | null;
  user: { id: string; name: string; email: string };
  outlet: { id: string; nameI18n: Record<string, string> } | null;
}
interface PropertyAnalytics {
  currency: string;
  timeZone: string;
  from: string;
  to: string;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  grossRevenueMinor: number;
  refundMinor: number;
  netRevenueMinor: number;
  averageOrderMinor: number;
  cartStarts: number;
  placedCarts: number;
  abandonedCarts: number;
  conversionRate: number;
  averageRating: number | null;
  ratingCount: number;
  recommendationOpportunities: number;
  recommendationAttachments: number;
  recommendationAttachmentRate: number;
  reservationHandoffs: number;
  reservationHandoffSources: Array<{ source: 'guest_qr' | 'native_app'; count: number }>;
  daily: Array<{ date: string; orders: number; revenueMinor: number }>;
  peakHours: Array<{ hour: string; orderCount: number }>;
  outlets: Array<{ outletId: string; name: string; orders: number; revenueMinor: number }>;
  paymentMethods: Array<{ method: string; orderCount: number }>;
  items: Array<{
    outletMenuItemId: string;
    name: string;
    quantity: number;
    revenueMinor: number;
    orderCount: number;
  }>;
}

function ManagerPage() {
  const requestedOutlet = Route.useSearch().outletId;
  const navigate = Route.useNavigate();
  const client = useQueryClient();
  const user = currentUser();
  const [outletId, setOutletId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [analyticsFrom, setAnalyticsFrom] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 10);
  });
  const [analyticsTo, setAnalyticsTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [analyticsOutletId, setAnalyticsOutletId] = useState('');
  const [scheduleFrom, setScheduleFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleTo, setScheduleTo] = useState(() => {
    const value = new Date();
    value.setUTCDate(value.getUTCDate() + 14);
    return value.toISOString().slice(0, 10);
  });
  const [resultMessage, setResultMessage] = useState('');
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (requestedOutlet && outlets.data?.some((outlet) => outlet.id === requestedOutlet))
      setOutletId(requestedOutlet);
    else if (!outlets.data?.some((outlet) => outlet.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [requestedOutlet, outlets.data]);
  const selectedOutlet = outlets.data?.find((outlet) => outlet.id === outletId);
  const propertyId = selectedOutlet?.propertyId ?? outlets.data?.[0]?.propertyId ?? '';
  useWorkspaceScope({
    propertyId,
    outletId: selectedOutlet?.id,
    outletName: selectedOutlet?.nameI18n.en,
  });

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
  const staffDirectory = useQuery({
    queryKey: ['staff-directory', propertyId],
    queryFn: () =>
      api<StaffDirectoryEntry[]>(`/api/v1/staff/property/${propertyId}/staff-directory`),
    enabled: Boolean(propertyId),
  });
  const shifts = useQuery({
    queryKey: ['staff-shifts', propertyId, scheduleFrom, scheduleTo],
    queryFn: () =>
      api<{ timeZone: string; shifts: StaffShift[] }>(
        `/api/v1/staff/property/${propertyId}/shifts?from=${scheduleFrom}&to=${scheduleTo}`,
      ),
    enabled: Boolean(propertyId && scheduleFrom && scheduleTo),
  });
  const analytics = useQuery({
    queryKey: ['property-analytics', propertyId, analyticsFrom, analyticsTo, analyticsOutletId],
    queryFn: () =>
      api<PropertyAnalytics>(
        `/api/v1/staff/property/${propertyId}/analytics?from=${analyticsFrom}&to=${analyticsTo}${analyticsOutletId ? `&outletId=${analyticsOutletId}` : ''}`,
      ),
    enabled: Boolean(propertyId && analyticsFrom && analyticsTo),
  });

  useEffect(() => {
    if (!propertyId) return;
    const socket = connectStaffRealtime();
    socket.emit('join', { room: `manager:${propertyId}` });
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['manager-live', propertyId] });
      void client.invalidateQueries({ queryKey: ['manager-actions', propertyId] });
      void client.invalidateQueries({ queryKey: ['manager-report'] });
      void client.invalidateQueries({ queryKey: ['property-analytics'] });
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
      client.invalidateQueries({ queryKey: ['property-analytics'] }),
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
        headers: { 'Idempotency-Key': createRequestId() },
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
  const scheduleShift = useMutation({
    mutationFn: (input: {
      userId: string;
      outletId: string | null;
      role: string;
      section: string | null;
      floor: string | null;
      startsAt: string;
      endsAt: string;
      notes: string | null;
    }) =>
      api<StaffShift>(`/api/v1/staff/property/${propertyId}/shifts`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      setResultMessage('Shift scheduled.');
      await client.invalidateQueries({ queryKey: ['staff-shifts', propertyId] });
    },
  });
  const cancelShift = useMutation({
    mutationFn: (id: string) => api<StaffShift>(`/api/v1/staff/shifts/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setResultMessage('Shift cancelled; its audit record is retained.');
      await client.invalidateQueries({ queryKey: ['staff-shifts', propertyId] });
    },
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
          <select
            value={outletId}
            onChange={(event) => {
              const selected = event.target.value;
              setOutletId(selected);
              void navigate({ search: { outletId: selected }, replace: true, resetScroll: false });
            }}
          >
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

      {(requestAction.error ||
        decide.error ||
        scheduleShift.error ||
        cancelShift.error ||
        shifts.error ||
        analytics.error) && (
        <p className="form-error">
          {requestAction.error?.message ??
            decide.error?.message ??
            scheduleShift.error?.message ??
            cancelShift.error?.message ??
            shifts.error?.message ??
            analytics.error?.message}
        </p>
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
          <div className="table-wrap" tabIndex={0} aria-label="Property-wide service orders">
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

        <div className="staff-panel span-2">
          <div className="panel-heading operations-heading">
            <div>
              <h2>Staff schedule</h2>
              <p>
                Role- and outlet-scoped coverage · {shifts.data?.timeZone ?? 'property time zone'}
              </p>
            </div>
            <div className="date-range-controls">
              <label>
                From
                <input
                  type="date"
                  value={scheduleFrom}
                  onChange={(event) => setScheduleFrom(event.target.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={scheduleTo}
                  onChange={(event) => setScheduleTo(event.target.value)}
                />
              </label>
            </div>
          </div>
          <ShiftScheduler
            busy={scheduleShift.isPending || cancelShift.isPending}
            staff={staffDirectory.data ?? []}
            outlets={outlets.data ?? []}
            shifts={shifts.data?.shifts ?? []}
            submit={scheduleShift.mutate}
            cancel={cancelShift.mutate}
          />
        </div>

        <div className="staff-panel span-2">
          <div className="panel-heading operations-heading">
            <div>
              <h2>Analytics dashboard</h2>
              <p>Completed revenue, demand, conversion, ratings, and recommendation attachment.</p>
            </div>
            <div className="date-range-controls">
              <label>
                Scope
                <select
                  value={analyticsOutletId}
                  onChange={(event) => setAnalyticsOutletId(event.target.value)}
                >
                  <option value="">All outlets</option>
                  {(outlets.data ?? []).map((outlet) => (
                    <option key={outlet.id} value={outlet.id}>
                      {displayName(outlet.nameI18n)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                From
                <input
                  type="date"
                  value={analyticsFrom}
                  onChange={(event) => setAnalyticsFrom(event.target.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={analyticsTo}
                  onChange={(event) => setAnalyticsTo(event.target.value)}
                />
              </label>
            </div>
          </div>
          {analytics.data ? <AnalyticsView analytics={analytics.data} /> : null}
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

function ShiftScheduler({
  busy,
  staff,
  outlets,
  shifts,
  submit,
  cancel,
}: {
  busy: boolean;
  staff: StaffDirectoryEntry[];
  outlets: Outlet[];
  shifts: StaffShift[];
  submit: (input: {
    userId: string;
    outletId: string | null;
    role: string;
    section: string | null;
    floor: string | null;
    startsAt: string;
    endsAt: string;
    notes: string | null;
  }) => void;
  cancel: (id: string) => void;
}) {
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('runner');
  const [outletId, setOutletId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const selected = staff.find((entry) => entry.id === userId);
  const roles = useMemo(
    () => [...new Set(selected?.roleAssignments.map((assignment) => assignment.role) ?? [])],
    [selected],
  );
  const roleAssignments = selected?.roleAssignments.filter(
    (assignment) => assignment.role === role,
  );
  const propertyWideRole = roleAssignments?.some((assignment) => assignment.outletId === null);
  const allowedOutlets = propertyWideRole
    ? outlets
    : outlets.filter((outlet) =>
        roleAssignments?.some((assignment) => assignment.outletId === outlet.id),
      );
  useEffect(() => {
    if (!userId && staff[0]) setUserId(staff[0].id);
  }, [staff, userId]);
  useEffect(() => {
    if (roles.length && !roles.includes(role)) setRole(roles[0]);
  }, [role, roles]);
  useEffect(() => {
    if (outletId && !allowedOutlets.some((outlet) => outlet.id === outletId)) {
      setOutletId(propertyWideRole ? '' : (allowedOutlets[0]?.id ?? ''));
    } else if (!outletId && !propertyWideRole && allowedOutlets[0]) {
      setOutletId(allowedOutlets[0].id);
    }
  }, [allowedOutlets, outletId, propertyWideRole]);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit({
      userId,
      outletId: outletId || null,
      role,
      section: String(new FormData(event.currentTarget).get('section') || '').trim() || null,
      floor: String(new FormData(event.currentTarget).get('floor') || '').trim() || null,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      notes: String(new FormData(event.currentTarget).get('notes') || '').trim() || null,
    });
  };
  return (
    <div className="schedule-layout">
      <form className="schedule-form" onSubmit={onSubmit}>
        <label>
          Staff member
          <select required value={userId} onChange={(event) => setUserId(event.target.value)}>
            {staff.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} · {entry.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Role
          <select required value={role} onChange={(event) => setRole(event.target.value)}>
            {roles.map((value) => (
              <option key={value} value={value}>
                {value.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <label>
          Outlet
          <select value={outletId} onChange={(event) => setOutletId(event.target.value)}>
            {propertyWideRole ? <option value="">Property-wide</option> : null}
            {allowedOutlets.map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {displayName(outlet.nameI18n)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Section
          <input name="section" maxLength={80} placeholder="North tower" />
        </label>
        <label>
          Floor
          <input name="floor" maxLength={80} placeholder="12" />
        </label>
        <label>
          Starts
          <input
            required
            type="datetime-local"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
          />
        </label>
        <label>
          Ends
          <input
            required
            type="datetime-local"
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
          />
        </label>
        <label className="span-2">
          Notes
          <input name="notes" maxLength={500} placeholder="Briefing or hand-off note" />
        </label>
        <button disabled={busy || !staff.length || !roles.length}>Schedule shift</button>
      </form>
      <div className="table-wrap" tabIndex={0} aria-label="Scheduled staff shifts">
        <table>
          <thead>
            <tr>
              <th>Staff / role</th>
              <th>Coverage</th>
              <th>Time</th>
              <th>Status</th>
              <th>Control</th>
            </tr>
          </thead>
          <tbody>
            {shifts.map((shift) => (
              <tr key={shift.id}>
                <td>
                  <strong>{shift.user.name}</strong>
                  <span>
                    {shift.user.email} · {shift.role.replaceAll('_', ' ')}
                  </span>
                </td>
                <td>
                  <strong>
                    {shift.outlet ? displayName(shift.outlet.nameI18n) : 'Property-wide'}
                  </strong>
                  <span>
                    {[shift.floor && `Floor ${shift.floor}`, shift.section]
                      .filter(Boolean)
                      .join(' · ') || 'All areas'}
                  </span>
                </td>
                <td>
                  <strong>{new Date(shift.startsAt).toLocaleString()}</strong>
                  <span>to {new Date(shift.endsAt).toLocaleString()}</span>
                </td>
                <td>
                  <Status value={shift.status} />
                </td>
                <td>
                  {shift.status === 'scheduled' ? (
                    <button
                      className="reject-button"
                      disabled={busy}
                      onClick={() => cancel(shift.id)}
                    >
                      Cancel
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shifts.length ? <p className="panel-empty">No shifts overlap this date range.</p> : null}
      </div>
    </div>
  );
}

function AnalyticsView({ analytics }: { analytics: PropertyAnalytics }) {
  const maxDailyRevenue = Math.max(1, ...analytics.daily.map((day) => day.revenueMinor));
  return (
    <div className="analytics-dashboard">
      <div className="shift-stat-grid analytics-metrics">
        <Metric label="Net revenue" value={money(analytics.netRevenueMinor, analytics.currency)} />
        <Metric
          label="Orders / AOV"
          value={`${analytics.totalOrders} / ${money(analytics.averageOrderMinor, analytics.currency)}`}
        />
        <Metric label="Cart conversion" value={`${(analytics.conversionRate * 100).toFixed(1)}%`} />
        <Metric
          label="Abandoned carts"
          value={analytics.abandonedCarts}
          tone={analytics.abandonedCarts ? 'warn' : 'default'}
        />
        <Metric
          label="Rating"
          value={
            analytics.averageRating === null
              ? 'No ratings'
              : `${analytics.averageRating.toFixed(1)} / 5 (${analytics.ratingCount})`
          }
        />
        <Metric
          label="Recommendation attach"
          value={`${(analytics.recommendationAttachmentRate * 100).toFixed(1)}%`}
        />
        <Metric label="Reservation handoffs" value={analytics.reservationHandoffs} />
      </div>
      <div className="analytics-trend" aria-label="Daily revenue trend">
        <h3>Daily revenue</h3>
        <div className="analytics-bars">
          {analytics.daily.map((day) => (
            <div key={day.date} className="analytics-bar-row">
              <span>{day.date}</span>
              <div>
                <i style={{ width: `${(day.revenueMinor / maxDailyRevenue) * 100}%` }} />
              </div>
              <strong>{money(day.revenueMinor, analytics.currency)}</strong>
            </div>
          ))}
        </div>
      </div>
      <div className="report-columns analytics-columns">
        <div>
          <h3>Top items by revenue</h3>
          <ol>
            {analytics.items.slice(0, 10).map((item) => (
              <li key={item.outletMenuItemId}>
                <span>
                  {item.name} · {item.quantity} sold
                </span>
                <strong>{money(item.revenueMinor, analytics.currency)}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Outlet performance</h3>
          <ol>
            {analytics.outlets.map((outlet) => (
              <li key={outlet.outletId}>
                <span>
                  {outlet.name} · {outlet.orders} orders
                </span>
                <strong>{money(outlet.revenueMinor, analytics.currency)}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Demand & payment mix</h3>
          <ol>
            {analytics.peakHours.slice(0, 5).map((hour) => (
              <li key={hour.hour}>
                <span>{hour.hour}</span>
                <strong>{hour.orderCount} orders</strong>
              </li>
            ))}
            {analytics.paymentMethods.map((method) => (
              <li key={method.method}>
                <span>{method.method.replaceAll('_', ' ')}</span>
                <strong>{method.orderCount}</strong>
              </li>
            ))}
          </ol>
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
