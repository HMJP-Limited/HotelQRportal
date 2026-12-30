import { OrderTimes } from '../order-times';
import { matchesOrderLabel } from '../assisted-orders/order-label-search.js';
import { canSee, task } from '../../lib/portal-policy.js';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ClipboardList,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Route } from '../../routes/manager.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { connectStaffRealtime } from '../../lib/realtime.js';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import { PrintOrder } from '../assisted-orders/print-order.js';
import { AdjustmentForm, DecisionForm, ManagerDialog } from './dialogs.js';
import { ShiftForm } from './schedule.js';
import { AnalyticsView, ShiftReportView } from './reports.js';
import { Empty, Loading, ReadError, Status } from './ui.js';
import {
  calendarDate,
  dayInZone,
  duration,
  human,
  money,
  nameOf,
  stamp,
  validRange,
  type AdjustmentInput,
  type LiveBoard,
  type LiveOrder,
  type ManagerAction,
  type ManagerTab,
  type Outlet,
  type PropertyAnalytics,
  type ScheduleInput,
  type ShiftReport,
  type StaffDirectoryEntry,
  type StaffShift,
} from './types.js';
const tabs: Array<{ id: ManagerTab; label: string }> = [
  { id: 'live', label: 'Live service' },
  { id: 'adjustments', label: 'Approvals & adjustments' },
  { id: 'schedule', label: 'Staff schedule' },
  { id: 'report', label: 'Shift report' },
  { id: 'performance', label: 'Performance' },
];
type Dialog =
  | { type: 'order'; order: LiveOrder }
  | { type: 'adjust'; order?: LiveOrder }
  | { type: 'decision'; action: ManagerAction; decision: 'approve' | 'reject' }
  | { type: 'shift'; shift?: StaffShift }
  | { type: 'cancel'; shift: StaffShift };
export function ManagerPage() {
  const client = useQueryClient(),
    user = currentUser(),
    requestedOutlet = Route.useSearch().outletId,
    navigate = Route.useNavigate();
  const [outletId, setOutletId] = useState(''),
    [tab, setTab] = useState<ManagerTab>(() =>
      new URLSearchParams(window.location.search).has('request') ? 'adjustments' : 'live',
    ),
    [scope, setScope] = useState(requestedOutlet ? 'outlet' : 'property'),
    [search, setSearch] = useState(''),
    [serviceFilter, setServiceFilter] = useState('all'),
    [serviceSort, setServiceSort] = useState('oldest'),
    [limit, setLimit] = useState(12);
  const [actionSearch, setActionSearch] = useState(
      () => new URLSearchParams(window.location.search).get('request') || '',
    ),
    [actionFilter, setActionFilter] = useState('pending'),
    [actionLimit, setActionLimit] = useState(12),
    [shiftSearch, setShiftSearch] = useState(''),
    [shiftStatus, setShiftStatus] = useState('all'),
    [shiftLimit, setShiftLimit] = useState(12);
  const [reportDate, setReportDate] = useState(''),
    [analyticsFrom, setAnalyticsFrom] = useState(''),
    [analyticsTo, setAnalyticsTo] = useState(''),
    [analyticsOutlet, setAnalyticsOutlet] = useState(''),
    [scheduleFrom, setScheduleFrom] = useState(''),
    [scheduleTo, setScheduleTo] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null),
    [notice, setNotice] = useState(''),
    [noticeTone, setNoticeTone] = useState<'success' | 'warning' | 'error'>('success'),
    [online, setOnline] = useState(navigator.onLine),
    [connected, setConnected] = useState(false),
    [cancelError, setCancelError] = useState('');
  const opener = useRef<HTMLElement | null>(null);
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    select: (rows) => rows.filter((o) => canSee(currentUser()!, '/manager', o.propertyId, o.id)),
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (requestedOutlet && outlets.data?.some((o) => o.id === requestedOutlet)) {
      setOutletId(requestedOutlet);
      setScope('outlet');
    } else if (!outlets.data?.some((o) => o.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [requestedOutlet, outlets.data]);
  const selected = outlets.data?.find((o) => o.id === outletId),
    propertyId = selected?.propertyId ?? '',
    propertyOutlets = (outlets.data ?? []).filter((o) => o.propertyId === propertyId);
  const roles = (user?.roles ?? []).filter(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.propertyId === propertyId && (!r.outletId || r.outletId === outletId)),
    ),
    reviewing =
      task(user, propertyId, outletId, 'manager.review') &&
      !roles.some((r) => ['manager', 'group_admin', 'property_admin'].includes(r.role)),
    canManage =
      reviewing || roles.some((r) => ['manager', 'property_admin', 'group_admin'].includes(r.role));
  const canDecide = (action: ManagerAction) =>
    (user?.roles ?? []).some(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.role === 'property_admin' &&
          r.propertyId === propertyId &&
          (!r.outletId || r.outletId === action.order.outletId)),
    );
  useWorkspaceScope({
    propertyId,
    outletId: selected?.id,
    outletName: selected ? nameOf(selected.nameI18n) : undefined,
  });
  const localDay = dayInZone();
  // Analytics exposes property currency and time zone without requiring the admin-only property API.
  const meta = useQuery({
    queryKey: ['manager-property-info', propertyId, localDay],
    queryFn: () =>
      api<PropertyAnalytics>(
        `/api/v1/staff/property/${propertyId}/analytics?from=${localDay}&to=${localDay}`,
      ),
    enabled: Boolean(propertyId && canManage),
    staleTime: 300000,
  });
  const today = dayInZone(meta.data?.timeZone),
    from = scheduleFrom || today,
    to =
      scheduleTo ||
      new Date(Date.parse(today + 'T00:00:00Z') + 14 * 86400000).toISOString().slice(0, 10),
    reportDay = reportDate || today,
    analyticsStart = analyticsFrom || today.slice(0, 7) + '-01',
    analyticsEnd = analyticsTo || today;
  const board = useQuery({
    queryKey: ['manager-live', propertyId],
    queryFn: () => api<LiveBoard>(`/api/v1/staff/property/${propertyId}/live`),
    enabled: Boolean(propertyId && canManage),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const actions = useQuery({
    queryKey: ['manager-actions', propertyId],
    queryFn: () => api<ManagerAction[]>(`/api/v1/staff/property/${propertyId}/manager-actions`),
    enabled: Boolean(propertyId && canManage),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const report = useQuery({
    queryKey: ['manager-report', outletId, reportDay],
    queryFn: () =>
      api<ShiftReport>(`/api/v1/staff/outlet/${outletId}/shift-report?date=${reportDay}`),
    enabled: Boolean(outletId && canManage && tab === 'report' && calendarDate(reportDay)),
    refetchOnWindowFocus: true,
  });
  const directory = useQuery({
    queryKey: ['staff-directory', propertyId],
    queryFn: () =>
      api<StaffDirectoryEntry[]>(`/api/v1/staff/property/${propertyId}/staff-directory`),
    enabled: Boolean(
      !reviewing && propertyId && canManage && (tab === 'schedule' || dialog?.type === 'shift'),
    ),
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const shifts = useQuery({
    queryKey: ['staff-shifts', propertyId, from, to],
    queryFn: () =>
      api<{ timeZone: string; shifts: StaffShift[] }>(
        `/api/v1/staff/property/${propertyId}/shifts?from=${from}&to=${to}`,
      ),
    enabled: Boolean(propertyId && canManage && validRange(from, to)),
    refetchInterval: tab === 'schedule' ? 30000 : 60000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const selectedAnalyticsOutlet = propertyOutlets.some((o) => o.id === analyticsOutlet)
    ? analyticsOutlet
    : '';
  const analytics = useQuery({
    queryKey: [
      'property-analytics',
      propertyId,
      analyticsStart,
      analyticsEnd,
      selectedAnalyticsOutlet,
    ],
    queryFn: () =>
      api<PropertyAnalytics>(
        `/api/v1/staff/property/${propertyId}/analytics?from=${analyticsStart}&to=${analyticsEnd}${selectedAnalyticsOutlet ? `&outletId=${selectedAnalyticsOutlet}` : ''}`,
      ),
    enabled: Boolean(
      propertyId && canManage && tab === 'performance' && validRange(analyticsStart, analyticsEnd),
    ),
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    setDialog(null);
    setNotice('');
    setReportDate('');
    setAnalyticsFrom('');
    setAnalyticsTo('');
    setAnalyticsOutlet('');
    setScheduleFrom('');
    setScheduleTo('');
    setActionSearch('');
    setShiftSearch('');
  }, [propertyId]);
  useEffect(() => {
    setLimit(12);
  }, [scope, outletId, serviceFilter, search, serviceSort]);
  useEffect(() => {
    setActionLimit(12);
  }, [actionSearch, actionFilter]);
  useEffect(() => {
    setShiftLimit(12);
  }, [shiftSearch, shiftStatus, from, to]);
  useEffect(() => {
    const network = () => setOnline(navigator.onLine);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => {
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
    };
  }, []);
  const refreshData = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['manager-live', propertyId] }),
      client.invalidateQueries({ queryKey: ['manager-actions', propertyId] }),
      client.invalidateQueries({ queryKey: ['manager-report'] }),
      client.invalidateQueries({ queryKey: ['property-analytics', propertyId] }),
      client.invalidateQueries({ queryKey: ['staff-shifts', propertyId] }),
      client.invalidateQueries({ queryKey: ['staff-directory', propertyId] }),
    ]);
  };
  useEffect(() => {
    if (!propertyId || !canManage) return;
    setConnected(false);
    const socket = connectStaffRealtime();
    const refresh = () => {
      void refreshData();
    };
    socket.on('connect', () => {
      socket.emit('join', { room: `manager:${propertyId}` });
      setConnected(true);
      refresh();
    });
    socket.on('disconnect', () => setConnected(false));
    for (const event of [
      'order.new',
      'order.updated',
      'order.cancelled',
      'order.status',
      'ticket.ready',
      'ticket.claimed',
    ])
      socket.on(event, refresh);
    return () => {
      socket.disconnect();
    };
  }, [client, propertyId, canManage]);
  const requireOnline = () => {
    if (!navigator.onLine)
      throw new Error('Reconnect and refresh before changing management records.');
  };
  const adjustment = useMutation({
    networkMode: 'always',
    mutationFn: (input: AdjustmentInput) => {
      requireOnline();
      return api<ManagerAction>(`/api/v1/staff/orders/${input.orderId}/manager-action`, {
        method: 'POST',
        headers: { 'Idempotency-Key': input.idempotencyKey },
        body: JSON.stringify({
          action: input.action,
          reason: input.reason,
          amountMinor: input.amountMinor,
        }),
      });
    },
    onSuccess: async (result) => {
      setNoticeTone(
        result.status === 'failed'
          ? 'error'
          : ['pending', 'approved', 'executing'].includes(result.status)
            ? 'warning'
            : 'success',
      );
      setNotice(
        result.status === 'completed'
          ? 'Adjustment completed.'
          : result.status === 'pending'
            ? 'Request submitted for independent administrator approval.'
            : `Request status: ${human(result.status)}. Review the adjustment history.`,
      );
      await refreshData();
    },
    onError: () => {
      void refreshData();
    },
  });
  const decision = useMutation({
    networkMode: 'always',
    mutationFn: (input: { id: string; decision: 'approve' | 'reject'; reason: string }) => {
      requireOnline();
      return api<ManagerAction>(`/api/v1/staff/manager-actions/${input.id}/${input.decision}`, {
        method: 'POST',
        body: JSON.stringify({ reason: input.reason }),
      });
    },
    onSuccess: async (result) => {
      setNoticeTone(
        result.status === 'failed'
          ? 'error'
          : ['pending', 'approved', 'executing'].includes(result.status)
            ? 'warning'
            : 'success',
      );
      setNotice(`Review recorded. Request status: ${human(result.status)}.`);
      await refreshData();
    },
    onError: () => {
      void refreshData();
    },
  });
  const schedule = useMutation({
    networkMode: 'always',
    mutationFn: (input: { shiftId?: string; data: ScheduleInput }) => {
      requireOnline();
      return api<StaffShift>(
        input.shiftId
          ? `/api/v1/staff/shifts/${input.shiftId}`
          : `/api/v1/staff/property/${propertyId}/shifts`,
        { method: input.shiftId ? 'PUT' : 'POST', body: JSON.stringify(input.data) },
      );
    },
    onSuccess: async () => {
      setNoticeTone('success');
      setNotice('Staff schedule saved.');
      await client.invalidateQueries({ queryKey: ['staff-shifts', propertyId] });
    },
  });
  const cancel = useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => {
      requireOnline();
      return api<StaffShift>(`/api/v1/staff/shifts/${id}`, { method: 'DELETE' });
    },
    onSuccess: async () => {
      setNoticeTone('success');
      setNotice('Shift cancelled. Its audit record is retained.');
      await client.invalidateQueries({ queryKey: ['staff-shifts', propertyId] });
    },
  });
  const submitting =
      adjustment.isPending || decision.isPending || schedule.isPending || cancel.isPending,
    writeDisabled = reviewing || submitting || !online || outlets.isError || !canManage,
    hasBoard = Boolean(board.data?.propertyId === propertyId),
    hasActions = Array.isArray(actions.data),
    hasShifts = Boolean(shifts.data);
  const serviceOrders = (hasBoard ? (board.data?.activeOrders ?? []) : []).filter(
      (o) => scope === 'property' || o.outletId === outletId,
    ),
    breached = serviceOrders.filter((o) => o.sla === 'breached').length,
    atRisk = serviceOrders.filter((o) => o.sla === 'at_risk').length,
    pending = (actions.data ?? []).filter((a) => a.status === 'pending');
  const stages = ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'];
  const orders = serviceOrders
    .filter(
      (o) =>
        (serviceFilter === 'all' ||
          (serviceFilter === 'attention' && o.sla !== 'on_track') ||
          serviceFilter === o.status) &&
        (matchesOrderLabel(search, o) ??
          `${o.number} ${nameOf(o.outlet.nameI18n)} ${o.items.map((i) => i.menuItemSnapshot.name ?? '').join(' ')}`
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase())),
    )
    .sort((a, b) =>
      serviceSort === 'newest'
        ? a.ageSeconds - b.ageSeconds
        : serviceSort === 'priority'
          ? Number(b.sla === 'breached') - Number(a.sla === 'breached') ||
            Number(b.sla === 'at_risk') - Number(a.sla === 'at_risk') ||
            b.ageSeconds - a.ageSeconds
          : b.ageSeconds - a.ageSeconds,
    );
  const filteredActions = (actions.data ?? []).filter(
    (a) =>
      (actionFilter === 'all' || a.status === actionFilter) &&
      (!actionSearch.trim() ||
        `${a.id} ${a.order.number} ${a.action} ${a.reason} ${a.status}`
          .toLocaleLowerCase()
          .includes(actionSearch.trim().toLocaleLowerCase())),
  );
  const filteredShifts = (shifts.data?.shifts ?? []).filter(
    (s) =>
      (shiftStatus === 'all' || s.status === shiftStatus) &&
      (!shiftSearch.trim() ||
        `${s.user.name} ${s.user.email} ${s.role} ${s.section ?? ''} ${s.floor ?? ''} ${s.outlet ? nameOf(s.outlet.nameI18n) : 'Property-wide'} ${s.notes ?? ''}`
          .toLocaleLowerCase()
          .includes(shiftSearch.trim().toLocaleLowerCase())),
  );
  const activeOrder =
    dialog && (dialog.type === 'order' || dialog.type === 'adjust') && dialog.order
      ? (board.data?.activeOrders.find((o) => o.id === dialog.order?.id) ?? dialog.order)
      : undefined;
  const missingOrder = Boolean(
      activeOrder && hasBoard && !board.data?.activeOrders.some((o) => o.id === activeOrder.id),
    ),
    activeAction =
      dialog?.type === 'decision'
        ? (actions.data?.find((a) => a.id === dialog.action.id) ?? dialog.action)
        : undefined,
    missingAction = Boolean(
      activeAction && hasActions && !actions.data?.some((a) => a.id === activeAction.id),
    );
  const activeShift =
    dialog && (dialog.type === 'shift' || dialog.type === 'cancel') && dialog.shift
      ? (shifts.data?.shifts.find((s) => s.id === dialog.shift?.id) ?? dialog.shift)
      : undefined;
  const openDialog = (next: Dialog) => {
    opener.current = document.activeElement as HTMLElement;
    setDialog(next);
    setCancelError('');
  };
  const closeDialog = () => {
    if (submitting) return;
    setDialog(null);
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus();
      else document.getElementById(`manager-tab-${tab}`)?.focus();
    });
  };
  const updated = board.dataUpdatedAt
    ? new Date(board.dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;
  return (
    <main className="staff-page manager-workspace service-desk">
      {reviewing && (
        <p className="ops-feedback">Review access · Changes and approvals are restricted.</p>
      )}
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Manager</span>
          <h1>Service management</h1>
          <p>Track orders, review adjustments and plan staff coverage.</p>
        </div>
        <div className="manager-header-actions">
          <span className={`manager-connection${!online || board.isError ? ' is-warning' : ''}`}>
            {online ? <Wifi aria-hidden="true" /> : <WifiOff aria-hidden="true" />}
            {!online
              ? 'Offline'
              : board.isError
                ? 'Refresh needed'
                : connected
                  ? 'Live updates'
                  : 'Polling · 15s'}
          </span>
          <button
            className="manager-button"
            aria-label="Refresh manager workspace"
            disabled={!online || submitting || board.isFetching || actions.isFetching}
            onClick={() => {
              void outlets.refetch();
              void meta.refetch();
              void refreshData();
            }}
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>
      {outletId &&
        roles.some(
          (r) => ['manager', 'property_admin'].includes(r.role) && r.propertyId === propertyId,
        ) && <OwnerFollowups key={outletId} outlet={outletId} />}
      <section className="manager-context" aria-label="Management scope">
        <label>
          Working outlet
          <select
            value={outletId}
            disabled={submitting || !outlets.data?.length}
            onChange={(e) => {
              setOutletId(e.target.value);
              setScope('outlet');
              void navigate({
                search: { outletId: e.target.value },
                replace: true,
                resetScroll: false,
              });
            }}
          >
            {!outlets.data?.length && (
              <option value="">
                {outlets.isPending ? 'Loading outlets…' : 'No accessible outlets'}
              </option>
            )}
            {outlets.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {nameOf(o.nameI18n)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <strong>{selected ? nameOf(selected.nameI18n) : 'Select an outlet'}</strong>
          <p>
            {updated
              ? `${board.isError ? 'Last successful snapshot' : 'Live board updated'} ${updated}`
              : 'Waiting for service data'}{' '}
            · {meta.data?.timeZone ?? 'Property time zone pending'}
          </p>
        </div>
        {canManage && (
          <button
            className="manager-button is-primary"
            disabled={writeDisabled || !hasActions || actions.isError}
            onClick={() => openDialog({ type: 'adjust' })}
          >
            <Plus aria-hidden="true" />
            New adjustment
          </button>
        )}
      </section>
      {!online && (
        <p className="manager-feedback is-warning" role="status">
          <WifiOff aria-hidden="true" />
          You are offline. Existing snapshots remain available; reconnect and refresh before making
          changes.
        </p>
      )}
      {outlets.isError && (
        <ReadError text="Outlets could not be refreshed." retry={() => void outlets.refetch()} />
      )}
      {meta.isError && (
        <ReadError
          text="Property currency and time-zone details could not be refreshed."
          stale={Boolean(meta.data)}
          retry={() => void meta.refetch()}
        />
      )}
      {requestedOutlet && outlets.data && !outlets.data.some((o) => o.id === requestedOutlet) && (
        <p className="manager-feedback is-warning" role="status">
          The requested outlet is not accessible.{' '}
          {selected ? `Showing ${nameOf(selected.nameI18n)}.` : ''}
        </p>
      )}
      {notice && (
        <p className={`manager-feedback is-${noticeTone}`} role="status">
          <Check aria-hidden="true" />
          {notice}
        </p>
      )}
      {outlets.isPending ? (
        <Loading text="Loading your management outlets…" />
      ) : outlets.isError && !outlets.data ? (
        <Empty title="Outlet information unavailable">
          Retry the outlet list to restore this workspace.
        </Empty>
      ) : !outlets.data?.length ? (
        <Empty title="No assigned outlet">
          Contact your hotel administrator to review your access.
        </Empty>
      ) : !canManage ? (
        <Empty title="Management assignment required">
          A manager or administrator assignment is required for this workspace.
        </Empty>
      ) : (
        <>
          <section
            className="manager-summary"
            data-staff-widgets=""
            aria-label="Management summary"
          >
            {[
              {
                label: 'Live orders',
                value: hasBoard ? serviceOrders.length : null,
                detail: scope === 'property' ? 'Across the current property' : 'Selected outlet',
                icon: ClipboardList,
                click: () => {
                  setSearch('');
                  setTab('live');
                  setServiceFilter('all');
                },
              },
              {
                label: 'Needs attention',
                value: hasBoard ? breached + atRisk : null,
                detail: `${hasBoard ? breached : '—'} breached · ${hasBoard ? atRisk : '—'} at risk`,
                icon: AlertTriangle,
                click: () => {
                  setSearch('');
                  setTab('live');
                  setServiceFilter('attention');
                },
              },
              {
                label: 'Pending reviews',
                value: hasActions ? pending.length : null,
                detail:
                  actions.data?.length === 200
                    ? 'In the most recent 200 requests'
                    : 'Property adjustment requests',
                icon: ShieldCheck,
                click: () => {
                  setActionSearch('');
                  setTab('adjustments');
                  setActionFilter('pending');
                },
              },
              {
                label: 'Scheduled shifts',
                value: hasShifts
                  ? shifts.data?.shifts.filter((s) => s.status === 'scheduled').length
                  : null,
                detail: 'Scheduled in the selected date range',
                icon: Users,
                click: () => {
                  setShiftSearch('');
                  setShiftStatus('scheduled');
                  setTab('schedule');
                },
              },
            ].map((tile, index) => (
              <button
                className="manager-summary-card"
                key={tile.label}
                disabled={tile.value === null && tile.label !== 'Scheduled shifts'}
                aria-pressed={
                  [
                    tab === 'live' && serviceFilter === 'all',
                    tab === 'live' && serviceFilter === 'attention',
                    tab === 'adjustments' && actionFilter === 'pending',
                    tab === 'schedule' && shiftStatus === 'scheduled',
                  ][index]
                }
                onClick={tile.click}
              >
                <span>
                  {tile.label}
                  <tile.icon aria-hidden="true" />
                </span>
                <strong>{tile.value ?? '—'}</strong>
                <small>{tile.detail}</small>
              </button>
            ))}
          </section>
          <div
            className="manager-tabs"
            role="tablist"
            aria-label="Management views"
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              const current = tabs.findIndex((t) => t.id === tab),
                step =
                  (e.key === 'ArrowRight' ? 1 : -1) *
                  (document.documentElement.dir === 'rtl' ? -1 : 1),
                target =
                  e.key === 'Home'
                    ? tabs[0]
                    : e.key === 'End'
                      ? tabs.at(-1)!
                      : tabs[(current + step + tabs.length) % tabs.length];
              setTab(target.id);
              requestAnimationFrame(() =>
                document.getElementById(`manager-tab-${target.id}`)?.focus(),
              );
            }}
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                id={`manager-tab-${item.id}`}
                role="tab"
                tabIndex={tab === item.id ? 0 : -1}
                aria-selected={tab === item.id}
                aria-controls={`manager-panel-${item.id}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {item.id === 'adjustments' && pending.length > 0 && <span>{pending.length}</span>}
              </button>
            ))}
          </div>
          <section
            id="manager-panel-live"
            role="tabpanel"
            aria-labelledby="manager-tab-live"
            hidden={tab !== 'live'}
          >
            <header className="manager-section-heading">
              <div>
                <h2>Live service board</h2>
                <p>
                  {orders.length} matching · {breached} overdue · {atRisk} at risk
                </p>
              </div>
              <label>
                Live board scope
                <select value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="property">Entire property</option>
                  <option value="outlet">Working outlet</option>
                </select>
              </label>
            </header>
            {board.isError && (
              <ReadError
                text="Live service data could not be refreshed."
                stale={hasBoard}
                retry={() => void board.refetch()}
              />
            )}
            {hasBoard && (
              <div className="desk-pipeline" role="group" aria-label="Service stages">
                {stages.map((stage) => {
                  const count = serviceOrders.filter((o) => o.status === stage).length;
                  return (
                    <button
                      key={stage}
                      aria-pressed={serviceFilter === stage}
                      onClick={() => {
                        setSearch('');
                        setServiceFilter(serviceFilter === stage ? 'all' : stage);
                      }}
                    >
                      <span>{human(stage)}</span>
                      <b>{count}</b>
                      <progress
                        aria-label={human(stage) + ' share'}
                        max={Math.max(serviceOrders.length, 1)}
                        value={count}
                      />
                    </button>
                  );
                })}
              </div>
            )}
            <div className="manager-toolbar">
              <label className="manager-search">
                <Search aria-hidden="true" />
                <span className="manager-sr-only">Search service orders</span>
                <input
                  type="search"
                  value={search}
                  placeholder="Search order, outlet, label or item…"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <label>
                <span className="manager-sr-only">Service order filter</span>
                <select
                  aria-label="Service order filter"
                  value={serviceFilter}
                  onChange={(e) => setServiceFilter(e.target.value)}
                >
                  <option value="all">All stages</option>
                  <option value="attention">Needs attention</option>
                  {stages.map((s) => (
                    <option value={s} key={s}>
                      {human(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="manager-sr-only">Sort service orders</span>
                <select
                  aria-label="Sort service orders"
                  value={serviceSort}
                  onChange={(e) => setServiceSort(e.target.value)}
                >
                  <option value="oldest">Oldest first</option>
                  <option value="priority">SLA priority</option>
                  <option value="newest">Newest first</option>
                </select>
              </label>
              {(search || serviceFilter !== 'all') && (
                <button
                  className="manager-button"
                  onClick={() => {
                    setSearch('');
                    setServiceFilter('all');
                  }}
                >
                  <X aria-hidden="true" />
                  Clear filters
                </button>
              )}
            </div>
            {board.isPending ? (
              <Loading text="Loading service orders…" />
            ) : (
              hasBoard && (
                <>
                  <div
                    className="manager-table-wrap manager-desktop"
                    role="region"
                    tabIndex={0}
                    aria-label="Service orders"
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Order &amp; outlet</th>
                          <th>Stage</th>
                          <th>SLA / elapsed</th>
                          <th>Value</th>
                          <th>Review</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.slice(0, limit).map((order) => (
                          <tr key={order.id} data-sla={order.sla}>
                            <td>
                              <strong>#{order.number}</strong>
                              <span>{nameOf(order.outlet.nameI18n)}</span>
                              <small>
                                {order.items
                                  .slice(0, 2)
                                  .map((i) => `${i.quantity}× ${i.menuItemSnapshot.name ?? 'Item'}`)
                                  .join(', ')}
                                {order.items.length > 2 ? ` +${order.items.length - 2} more` : ''}
                              </small>
                            </td>
                            <td>
                              <Status value={order.status} />
                            </td>
                            <td>
                              <Status value={order.sla} />
                              <span>{duration(order.ageSeconds)}</span>
                            </td>
                            <td>
                              <strong>{money(order.totalMinor, order.currency)}</strong>
                              <small>{human(order.paymentMethod)}</small>
                            </td>
                            <td>
                              <button
                                className="manager-button"
                                aria-label={`Review order ${order.number}`}
                                onClick={() => openDialog({ type: 'order', order })}
                              >
                                Review
                                <ArrowUpRight aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="manager-order-cards manager-mobile">
                    {orders.slice(0, limit).map((order) => (
                      <article className="manager-surface" key={order.id} data-sla={order.sla}>
                        <header>
                          <h3>#{order.number}</h3>
                          <Status value={order.sla} />
                        </header>
                        <p>{nameOf(order.outlet.nameI18n)}</p>
                        <div className="manager-card-line">
                          <Status value={order.status} />
                          <strong>{money(order.totalMinor, order.currency)}</strong>
                        </div>
                        <p className="manager-muted">
                          {duration(order.ageSeconds)} elapsed · {order.items.length} item lines
                        </p>
                        <button
                          className="manager-button"
                          aria-label={`Review order ${order.number}`}
                          onClick={() => openDialog({ type: 'order', order })}
                        >
                          Review order
                          <ArrowUpRight aria-hidden="true" />
                        </button>
                      </article>
                    ))}
                  </div>
                  {!orders.length && (
                    <Empty
                      title={
                        serviceOrders.length
                          ? 'No orders match these filters'
                          : 'No orders currently in flight'
                      }
                    >
                      New active orders will appear here automatically.
                    </Empty>
                  )}
                  {orders.length > limit && (
                    <button
                      className="manager-button manager-load-more"
                      onClick={() => setLimit(limit + 12)}
                    >
                      Show {Math.min(12, orders.length - limit)} more orders (
                      {orders.length - limit} remaining)
                    </button>
                  )}
                  <p className="manager-count" role="status">
                    Showing {Math.min(limit, orders.length)} of {orders.length} matching orders ·{' '}
                    {scope === 'property'
                      ? 'Entire property'
                      : selected
                        ? nameOf(selected.nameI18n)
                        : 'Working outlet'}
                    .
                  </p>
                </>
              )
            )}
          </section>
          <section
            id="manager-panel-adjustments"
            role="tabpanel"
            aria-labelledby="manager-tab-adjustments"
            hidden={tab !== 'adjustments'}
          >
            <header className="manager-section-heading">
              <div>
                <h2>Approvals &amp; adjustment history</h2>
                <p>
                  Review pending requests and the recorded outcome of completed or failed
                  adjustments.
                </p>
              </div>
            </header>
            {actions.isError && (
              <ReadError
                text="Adjustment records could not be refreshed."
                stale={hasActions}
                retry={() => void actions.refetch()}
              />
            )}
            <div className="manager-toolbar">
              <label className="manager-search">
                <Search aria-hidden="true" />
                <span className="manager-sr-only">Search adjustments</span>
                <input
                  type="search"
                  value={actionSearch}
                  placeholder="Search order, reason or action…"
                  onChange={(e) => setActionSearch(e.target.value)}
                />
              </label>
              <label>
                <span className="manager-sr-only">Adjustment status</span>
                <select
                  aria-label="Adjustment status"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  {['pending', 'approved', 'executing', 'completed', 'rejected', 'failed'].map(
                    (s) => (
                      <option key={s} value={s}>
                        {human(s)}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            {actions.data?.length === 200 && (
              <p className="manager-feedback is-warning">
                Showing the most recent 200 requests. Counts and filters apply to these loaded
                records.
              </p>
            )}
            {actions.isPending ? (
              <Loading text="Loading adjustment requests…" />
            ) : (
              hasActions && (
                <>
                  <div className="manager-adjustments">
                    {filteredActions.slice(0, actionLimit).map((item) => (
                      <article
                        key={item.id}
                        className="manager-surface"
                        aria-label={`Adjustment ${item.id}`}
                      >
                        <header>
                          <h3>Order #{item.order.number}</h3>
                          <Status value={item.status} />
                        </header>
                        <div className="manager-card-line">
                          <strong>{human(item.action)}</strong>
                          <strong>{money(item.amountMinor, item.order.currency)}</strong>
                        </div>
                        <p>{item.reason}</p>
                        <p className="manager-muted">
                          {stamp(item.requestedAt, meta.data?.timeZone)} ·{' '}
                          {item.requestedBy === user?.id
                            ? 'Requested by you'
                            : 'Requested by another staff member'}
                        </p>
                        {item.executionError && (
                          <p className="manager-feedback is-error">{item.executionError}</p>
                        )}
                        {item.status === 'pending' &&
                          (canDecide(item) ? (
                            <footer>
                              <button
                                className="manager-button is-primary"
                                disabled={
                                  writeDisabled || actions.isError || item.requestedBy === user?.id
                                }
                                onClick={() =>
                                  openDialog({
                                    type: 'decision',
                                    action: item,
                                    decision: 'approve',
                                  })
                                }
                              >
                                Approve
                              </button>
                              <button
                                className="manager-button is-danger"
                                disabled={writeDisabled || actions.isError}
                                onClick={() =>
                                  openDialog({ type: 'decision', action: item, decision: 'reject' })
                                }
                              >
                                Reject
                              </button>
                              {item.requestedBy === user?.id && (
                                <small>A different administrator must approve your request.</small>
                              )}
                            </footer>
                          ) : (
                            <p className="manager-muted">Administrator review required.</p>
                          ))}
                      </article>
                    ))}
                  </div>
                  {!filteredActions.length && (
                    <Empty title="No matching adjustment requests">
                      Choose another status or search to inspect the recorded history.
                    </Empty>
                  )}
                  {filteredActions.length > actionLimit && (
                    <button
                      className="manager-button manager-load-more"
                      onClick={() => setActionLimit(actionLimit + 12)}
                    >
                      Show more adjustments ({filteredActions.length - actionLimit} remaining)
                    </button>
                  )}
                  <p className="manager-count" role="status">
                    {filteredActions.length} matching requests in the loaded history.
                  </p>
                </>
              )
            )}
          </section>
          <section
            id="manager-panel-schedule"
            role="tabpanel"
            aria-labelledby="manager-tab-schedule"
            hidden={tab !== 'schedule'}
          >
            <header className="manager-section-heading">
              <div>
                <h2>Staff schedule</h2>
                <p>
                  Property coverage ·{' '}
                  {shifts.data?.timeZone ?? meta.data?.timeZone ?? 'Time zone pending'}.
                </p>
              </div>
              <button
                className="manager-button is-primary"
                disabled={
                  writeDisabled ||
                  directory.isError ||
                  shifts.isError ||
                  !directory.data?.length ||
                  !hasShifts
                }
                onClick={() => openDialog({ type: 'shift' })}
              >
                <Plus aria-hidden="true" />
                Schedule shift
              </button>
            </header>
            <div className="manager-toolbar manager-range">
              <label>
                Schedule from
                <input type="date" value={from} onChange={(e) => setScheduleFrom(e.target.value)} />
              </label>
              <label>
                Schedule to
                <input type="date" value={to} onChange={(e) => setScheduleTo(e.target.value)} />
              </label>
              <label className="manager-search">
                <Search aria-hidden="true" />
                <span className="manager-sr-only">Search staff shifts</span>
                <input
                  type="search"
                  value={shiftSearch}
                  placeholder="Search staff, role, section or floor…"
                  onChange={(e) => setShiftSearch(e.target.value)}
                />
              </label>
              <label>
                <span className="manager-sr-only">Shift status filter</span>
                <select
                  aria-label="Shift status filter"
                  value={shiftStatus}
                  onChange={(e) => setShiftStatus(e.target.value)}
                >
                  <option value="all">All shift statuses</option>
                  {['scheduled', 'completed', 'cancelled'].map((s) => (
                    <option key={s} value={s}>
                      {human(s)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!validRange(from, to) ? (
              <p className="manager-feedback is-error" role="alert">
                Choose a valid date range of up to 366 days, with the end on or after the start.
              </p>
            ) : (
              <>
                {shifts.isError && (
                  <ReadError
                    text="Staff shifts could not be refreshed."
                    stale={hasShifts}
                    retry={() => void shifts.refetch()}
                  />
                )}
                {directory.isError && (
                  <ReadError
                    text="The active staff directory could not be refreshed."
                    stale={Boolean(directory.data)}
                    retry={() => void directory.refetch()}
                  />
                )}
                {!directory.isPending && !directory.isError && directory.data?.length === 0 && (
                  <p className="manager-feedback is-warning" role="status">
                    No active staff have a schedulable role. Assign team roles in QR Admin before
                    scheduling shifts.
                  </p>
                )}
                {shifts.isPending ? (
                  <Loading text="Loading staff coverage…" />
                ) : (
                  hasShifts && (
                    <>
                      <div className="manager-shifts">
                        {filteredShifts.slice(0, shiftLimit).map((shift) => (
                          <article
                            className="manager-surface"
                            key={shift.id}
                            aria-label={`Shift ${shift.id}`}
                          >
                            <header>
                              <div>
                                <h3>{shift.user.name}</h3>
                                <p className="manager-muted">
                                  {human(shift.role)} · {shift.user.email}
                                </p>
                              </div>
                              <Status value={shift.status} />
                            </header>
                            <strong>
                              {shift.outlet ? nameOf(shift.outlet.nameI18n) : 'Property-wide'}
                            </strong>
                            <p>
                              {[shift.floor && `Floor ${shift.floor}`, shift.section]
                                .filter(Boolean)
                                .join(' · ') || 'All areas'}
                            </p>
                            <p className="manager-shift-time">
                              <CalendarDays aria-hidden="true" />
                              <span>
                                {stamp(shift.startsAt, shifts.data?.timeZone)}
                                <small>to {stamp(shift.endsAt, shifts.data?.timeZone)}</small>
                              </span>
                            </p>
                            {shift.notes && <p className="manager-muted">{shift.notes}</p>}
                            {shift.status !== 'cancelled' && (
                              <footer>
                                <button
                                  className="manager-button"
                                  disabled={
                                    writeDisabled ||
                                    shifts.isError ||
                                    directory.isError ||
                                    !directory.data
                                  }
                                  onClick={() => openDialog({ type: 'shift', shift })}
                                >
                                  Edit shift
                                </button>
                                {shift.status === 'scheduled' && (
                                  <button
                                    className="manager-button is-danger"
                                    disabled={writeDisabled || shifts.isError}
                                    onClick={() => openDialog({ type: 'cancel', shift })}
                                  >
                                    Cancel shift
                                  </button>
                                )}
                              </footer>
                            )}
                          </article>
                        ))}
                      </div>
                      {!filteredShifts.length && (
                        <Empty title="No matching shifts">
                          Adjust the date range, status or search, or schedule a shift for eligible
                          staff.
                        </Empty>
                      )}
                      {filteredShifts.length > shiftLimit && (
                        <button
                          className="manager-button manager-load-more"
                          onClick={() => setShiftLimit(shiftLimit + 12)}
                        >
                          Show more shifts ({filteredShifts.length - shiftLimit} remaining)
                        </button>
                      )}
                      <p className="manager-count" role="status">
                        {filteredShifts.length} matching shifts · Date boundaries use{' '}
                        {shifts.data?.timeZone}.
                      </p>
                    </>
                  )
                )}
              </>
            )}
          </section>
          <section
            id="manager-panel-report"
            role="tabpanel"
            aria-labelledby="manager-tab-report"
            hidden={tab !== 'report'}
          >
            <header className="manager-section-heading">
              <div>
                <h2>Outlet shift report</h2>
                <p>
                  {selected ? nameOf(selected.nameI18n) : 'Working outlet'} ·{' '}
                  {report.data?.timeZone ?? meta.data?.timeZone ?? 'Time zone pending'}
                </p>
              </div>
              <label>
                Report date
                <input
                  type="date"
                  value={reportDay}
                  onChange={(e) => setReportDate(e.target.value)}
                />
              </label>
            </header>
            {!calendarDate(reportDay) ? (
              <p className="manager-feedback is-error" role="alert">
                Choose a valid reporting date.
              </p>
            ) : (
              <>
                {report.isError && (
                  <ReadError
                    text="The shift report could not be refreshed."
                    stale={Boolean(report.data)}
                    retry={() => void report.refetch()}
                  />
                )}
                {report.isPending ? (
                  <Loading text="Loading the outlet shift report…" />
                ) : (
                  report.data && (
                    <ShiftReportView report={report.data} currency={meta.data?.currency} />
                  )
                )}
              </>
            )}
          </section>
          <section
            id="manager-panel-performance"
            role="tabpanel"
            aria-labelledby="manager-tab-performance"
            hidden={tab !== 'performance'}
          >
            <header className="manager-section-heading">
              <div>
                <h2>Property performance</h2>
                <p>
                  Revenue, demand, service mix and guest engagement ·{' '}
                  {analytics.data?.timeZone ?? meta.data?.timeZone ?? 'Time zone pending'}.
                </p>
              </div>
            </header>
            <div className="manager-toolbar manager-range">
              <label>
                Performance from
                <input
                  type="date"
                  value={analyticsStart}
                  onChange={(e) => setAnalyticsFrom(e.target.value)}
                />
              </label>
              <label>
                Performance to
                <input
                  type="date"
                  value={analyticsEnd}
                  onChange={(e) => setAnalyticsTo(e.target.value)}
                />
              </label>
              <label>
                Performance outlet
                <select
                  value={selectedAnalyticsOutlet}
                  onChange={(e) => setAnalyticsOutlet(e.target.value)}
                >
                  <option value="">Entire property</option>
                  {propertyOutlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {nameOf(o.nameI18n)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!validRange(analyticsStart, analyticsEnd) ? (
              <p className="manager-feedback is-error" role="alert">
                Choose a valid performance range of up to 366 days, with the end on or after the
                start.
              </p>
            ) : (
              <>
                {analytics.isError && (
                  <ReadError
                    text="Performance data could not be refreshed."
                    stale={Boolean(analytics.data)}
                    retry={() => void analytics.refetch()}
                  />
                )}
                {analytics.isPending ? (
                  <Loading text="Loading property performance…" />
                ) : (
                  analytics.data && <AnalyticsView data={analytics.data} />
                )}
              </>
            )}
          </section>
        </>
      )}
      {dialog && (
        <ManagerDialog
          title={
            dialog.type === 'order'
              ? `Order #${activeOrder?.number}`
              : dialog.type === 'adjust'
                ? 'Request an adjustment'
                : dialog.type === 'decision'
                  ? `${dialog.decision === 'approve' ? 'Approve' : 'Reject'} adjustment`
                  : dialog.type === 'cancel'
                    ? 'Cancel staff shift'
                    : dialog.shift
                      ? 'Edit staff shift'
                      : 'Schedule staff shift'
          }
          subtitle={selected ? nameOf(selected.nameI18n) : undefined}
          busy={submitting}
          close={closeDialog}
          drawer={['order', 'adjust', 'shift'].includes(dialog.type)}
        >
          {dialog.type === 'order' && activeOrder && (
            <>
              <div className="manager-card-line">
                <Status value={activeOrder.status} />
                <Status value={activeOrder.sla} />
              </div>
              {missingOrder && (
                <p className="manager-feedback is-warning" role="status">
                  This order is no longer in the active board. Verify its latest record before
                  requesting an adjustment.
                </p>
              )}
              {board.isError && (
                <p className="manager-feedback is-warning" role="status">
                  The latest refresh failed. Details from the last successful snapshot are shown.
                </p>
              )}
              <dl className="manager-facts">
                <dt>Outlet</dt>
                <dd>{nameOf(activeOrder.outlet.nameI18n)}</dd>
                <dt>Order value</dt>
                <dd>{money(activeOrder.totalMinor, activeOrder.currency)}</dd>
                <dt>Payment</dt>
                <dd>{human(activeOrder.paymentMethod)}</dd>
                <dt>Times</dt>
                <dd>
                  <OrderTimes order={activeOrder} zone={meta.data?.timeZone} />
                </dd>
                <dt>Elapsed at snapshot</dt>
                <dd>{duration(activeOrder.ageSeconds)}</dd>
              </dl>
              <PrintOrder outletId={activeOrder.outletId} reference={activeOrder.id} />
              <h3>Order items</h3>
              <ul className="manager-item-list">
                {activeOrder.items.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'}
                    </strong>
                  </li>
                ))}
              </ul>
              <button
                className="manager-button is-primary"
                disabled={
                  writeDisabled || board.isError || actions.isError || !hasActions || missingOrder
                }
                onClick={() => setDialog({ type: 'adjust', order: activeOrder })}
              >
                Request adjustment
              </button>
            </>
          )}
          {dialog.type === 'adjust' && (
            <>
              {missingOrder && (
                <p className="manager-feedback is-warning" role="status">
                  The order left the live board. Close this form and verify the original record
                  before starting another request.
                </p>
              )}
              <AdjustmentForm
                busy={submitting}
                order={activeOrder}
                orders={board.data?.activeOrders ?? []}
                disabled={
                  writeDisabled ||
                  actions.isError ||
                  !hasActions ||
                  Boolean(dialog.order && (board.isError || missingOrder))
                }
                submit={(input) => adjustment.mutateAsync(input)}
                close={closeDialog}
              />
            </>
          )}
          {dialog.type === 'decision' && activeAction && (
            <>
              {missingAction && (
                <p className="manager-feedback is-warning" role="status">
                  This request is no longer in the loaded history. Refresh its status before
                  deciding.
                </p>
              )}
              <DecisionForm
                busy={submitting}
                request={activeAction}
                decision={dialog.decision}
                disabled={
                  writeDisabled ||
                  actions.isError ||
                  missingAction ||
                  !canDecide(activeAction) ||
                  (dialog.decision === 'approve' && activeAction.requestedBy === user?.id)
                }
                submit={(reason) =>
                  decision.mutateAsync({ id: activeAction.id, decision: dialog.decision, reason })
                }
                close={closeDialog}
              />
            </>
          )}
          {dialog.type === 'shift' && (
            <>
              {activeShift?.status === 'cancelled' && (
                <p className="manager-feedback is-warning" role="status">
                  This shift was cancelled and can no longer be edited.
                </p>
              )}
              {directory.isError && (
                <ReadError
                  text="Staff eligibility could not be refreshed."
                  retry={() => void directory.refetch()}
                />
              )}
              <ShiftForm
                busy={submitting}
                shift={activeShift}
                staff={directory.data ?? []}
                outlets={propertyOutlets}
                propertyZone={shifts.data?.timeZone ?? meta.data?.timeZone}
                disabled={
                  writeDisabled ||
                  directory.isError ||
                  shifts.isError ||
                  activeShift?.status === 'cancelled'
                }
                submit={(data) => schedule.mutateAsync({ shiftId: activeShift?.id, data })}
                close={closeDialog}
              />
            </>
          )}
          {dialog.type === 'cancel' && activeShift && (
            <div className="manager-form">
              <p>
                Cancel the scheduled shift for <strong>{activeShift.user.name}</strong>?
              </p>
              <p>
                {stamp(activeShift.startsAt, shifts.data?.timeZone)} to{' '}
                {stamp(activeShift.endsAt, shifts.data?.timeZone)}
              </p>
              <p className="manager-muted">The schedule and its audit record are retained.</p>
              {activeShift.status !== 'scheduled' && (
                <p className="manager-feedback is-warning" role="status">
                  This shift is no longer scheduled. Review its current status before continuing.
                </p>
              )}
              {cancelError && (
                <p className="manager-feedback is-error" role="alert">
                  {cancelError}
                </p>
              )}
              <footer>
                <button className="manager-button" disabled={submitting} onClick={closeDialog}>
                  Keep shift
                </button>
                <button
                  className="manager-button is-danger"
                  disabled={writeDisabled || shifts.isError || activeShift.status !== 'scheduled'}
                  onClick={async () => {
                    setCancelError('');
                    try {
                      await cancel.mutateAsync(activeShift.id);
                      closeDialog();
                    } catch (error) {
                      setCancelError(
                        error instanceof Error ? error.message : 'Cancellation could not be saved.',
                      );
                    }
                  }}
                >
                  Confirm cancellation
                </button>
              </footer>
            </div>
          )}
        </ManagerDialog>
      )}
    </main>
  );
}

function OwnerFollowups({ outlet }: { outlet: string }) {
  const path = `/api/v1/staff/outlets/${outlet}/owner-actions`;
  const records = useQuery({
    queryKey: ['owner-actions', outlet, currentUser()?.id],
    queryFn: () =>
      api<
        {
          id: string;
          title: string;
          assigned: string;
          priority: string;
          dueAt?: string;
          overdue: boolean;
        }[]
      >(path),
    refetchInterval: 30000,
  });
  const done = useMutation({
    mutationFn: (data: { id: string; note: string; evidence: string }) =>
      api(path, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => records.refetch(),
  });
  if (records.isError) return <p role="alert">Owner follow-ups could not be loaded.</p>;
  if (!records.data?.length) return null;
  return (
    <section className="manager-surface">
      <h2>Owner follow-ups ({records.data.length})</h2>
      {records.data.map((item) => (
        <form
          key={item.id}
          onSubmit={(event) => {
            event.preventDefault();
            done.mutate({
              id: item.id,
              evidence: String(new FormData(event.currentTarget).get('evidence') ?? ''),
              note: String(new FormData(event.currentTarget).get('note')),
            });
          }}
        >
          <p>
            <strong>
              {item.overdue ? 'Overdue · ' : ''}
              {item.priority}
            </strong>{' '}
            · {item.title} · {new Date(item.assigned).toLocaleString()}
            {item.dueAt && <> · Due {new Date(item.dueAt).toLocaleString()}</>}
          </p>
          <label>
            Resolution <input name="note" minLength={8} maxLength={300} required />
          </label>{' '}
          <label>
            Evidence reference{' '}
            <input name="evidence" maxLength={160} placeholder="Bill or audit reference" />
          </label>{' '}
          <button className="ops-button" disabled={done.isPending}>
            Complete follow-up
          </button>
        </form>
      ))}
      {done.isError && (
        <p role="alert">Could not save. Check the resolution and your connection.</p>
      )}
    </section>
  );
}
