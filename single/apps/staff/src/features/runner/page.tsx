import { canSee, task } from '../../lib/portal-policy.js';
import { ServiceConsole } from './service-console.js';
import { team } from './departments.js';
import { OfflineDeliveries } from './offline-deliveries.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreateDeliveryProofUploadSchema } from '@hotelqr/contracts';
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  BellRing,
  Check,
  ClipboardList,
  MapPin,
  PackageCheck,
  RefreshCw,
  Search,
  Truck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Route } from '../../routes/runner.js';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { connectStaffRealtime } from '../../lib/realtime.js';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import { DeliveryCard, GuestRequestCard } from './cards.js';
import { DeliveryDrawer } from './drawer.js';
import {
  destination,
  elapsed,
  hasIssue,
  locationDetails,
  outletName,
  requestLabels,
  stageName,
  type Outlet,
  type ReplacementItem,
  type RunnerOperation,
  type RunnerTicket,
  type ServiceRequest,
} from './types.js';
type Filter = 'all' | 'available' | 'mine' | 'on_way' | 'issues';
export function RunnerPage() {
  const requestedOutlet = Route.useSearch().outletId,
    navigate = Route.useNavigate(),
    client = useQueryClient(),
    user = currentUser();
  const [outletId, setOutletId] = useState(''),
    [tab, setTab] = useState<'deliveries' | 'requests'>('deliveries'),
    [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState(''),
    [stopFilter, setStopFilter] = useState(''),
    [destinationType, setDestinationType] = useState('all'),
    [sort, setSort] = useState('route'),
    [limit, setLimit] = useState(12);
  const [department, chooseDepartment] = useState('all');
  const [requestSearch, setRequestSearch] = useState(''),
    [requestType, setRequestType] = useState('all'),
    [requestScope, setRequestScope] = useState('all'),
    [requestLimit, setRequestLimit] = useState(12);
  const [opened, setOpened] = useState<{ ticket: RunnerTicket; confirm: boolean } | null>(null),
    [notice, setNotice] = useState(''),
    [online, setOnline] = useState(navigator.onLine),
    [connected, setConnected] = useState(false),
    [now, setNow] = useState(Date.now());
  const [proofProgress, setProofProgress] = useState<{ ticketId: string; text: string } | null>(
    null,
  );
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    select: (rows) => rows.filter((o) => canSee(currentUser()!, '/runner', o.propertyId, o.id)),
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (requestedOutlet && outlets.data?.some((o) => o.id === requestedOutlet))
      setOutletId(requestedOutlet);
    else if (!outlets.data?.some((o) => o.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [requestedOutlet, outlets.data]);
  const selected = outlets.data?.find((o) => o.id === outletId),
    assignments = (user?.roles ?? []).filter(
      (r) =>
        (r.role === 'group_admin' && !r.outletId) ||
        (r.propertyId === selected?.propertyId && (!r.outletId || r.outletId === outletId)),
    );
  const allowed = (...roles: string[]) => assignments.some((r) => roles.includes(r.role));
  const canDeliver =
      task(user, selected?.propertyId, outletId, 'runner.deliver') ||
      allowed('runner', 'waiter', 'manager', 'group_admin'),
    canReview = canDeliver || task(user, selected?.propertyId, outletId, 'runner.read'),
    canSupport = allowed('runner', 'manager', 'property_admin', 'group_admin'),
    canReadRequests = allowed(
      'runner',
      'waiter',
      'front_desk',
      'manager',
      'property_admin',
      'group_admin',
    ),
    canActRequests = allowed('runner', 'waiter', 'front_desk', 'manager', 'group_admin');
  useWorkspaceScope({
    propertyId: selected?.propertyId,
    outletId: selected?.id,
    outletName: selected ? outletName(selected) : undefined,
  });
  useEffect(() => {
    setOpened(null);
    setNotice('');
    setProofProgress(null);
    setFilter('all');
    setSort('route');
    setSearch('');
    setStopFilter('');
    setDestinationType('all');
    setLimit(12);
    setRequestSearch('');
    setRequestType('all');
    chooseDepartment('all');
    setRequestScope('all');
    setRequestLimit(12);
  }, [outletId]);
  useEffect(() => {
    if (selected && !canReview && canReadRequests) setTab('requests');
  }, [selected?.id, canReview, canReadRequests]);
  useEffect(() => {
    setLimit(12);
  }, [filter, search, destinationType, sort, stopFilter]);
  useEffect(() => {
    setRequestLimit(12);
  }, [requestSearch, requestType, requestScope, department]);
  useEffect(() => {
    const network = () => setOnline(navigator.onLine),
      timer = window.setInterval(() => setNow(Date.now()), 30_000);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
    };
  }, []);
  const queue = useQuery({
    queryKey: ['runner', outletId],
    queryFn: () => api<RunnerTicket[]>(`/api/v1/staff/outlet/${outletId}/ready-queue`),
    enabled: Boolean(outletId && canReview),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const serviceSummary = useQuery({
    queryKey: ['service-summary', outletId],
    enabled: !!outletId && tab === 'requests' && canReadRequests,
    refetchInterval: 60000,
    queryFn: () =>
      api<Array<{ department: string; completed: number; total: number; minutes: number | null }>>(
        '/api/v1/staff/service-requests/summary?outletId=' + outletId,
      ),
  });
  const requests = useQuery({
    queryKey: ['service-requests', outletId],
    queryFn: () => api<ServiceRequest[]>(`/api/v1/staff/service-requests?outletId=${outletId}`),
    enabled: Boolean(outletId && canReadRequests),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const replacements = useQuery({
    queryKey: ['replacement-items', outletId],
    queryFn: () => api<ReplacementItem[]>(`/api/v1/staff/outlet/${outletId}/replacement-items`),
    enabled: Boolean(outletId && canSupport && opened),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  useEffect(() => {
    if (!outletId) return;
    setConnected(false);
    const socket = connectStaffRealtime();
    const deliveries = () => void client.invalidateQueries({ queryKey: ['runner', outletId] }),
      services = () => void client.invalidateQueries({ queryKey: ['service-requests', outletId] });
    socket.on('connect', () => {
      socket.emit('join', { room: `runner:${outletId}` });
      setConnected(true);
      deliveries();
      services();
    });
    socket.on('disconnect', () => setConnected(false));
    for (const event of [
      'ticket.ready',
      'ticket.claimed',
      'ticket.revoked',
      'order.updated',
      'order.cancelled',
    ])
      socket.on(event, deliveries);
    for (const event of ['service.request', 'service.claimed', 'service.completed'])
      socket.on(event, services);
    return () => {
      socket.disconnect();
    };
  }, [client, outletId]);
  const action = useMutation({
    networkMode: 'always',
    mutationFn: (op: RunnerOperation) => {
      if (!navigator.onLine)
        throw new Error('Reconnect before updating a delivery or guest request.');
      return api(op.path, { method: 'POST', body: op.body ? JSON.stringify(op.body) : undefined });
    },
    onSuccess: async (_result, op) => {
      setNotice(op.label);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['runner', outletId] }),
        client.invalidateQueries({ queryKey: ['service-requests', outletId] }),
      ]);
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ['runner', outletId] });
      void client.invalidateQueries({ queryKey: ['service-requests', outletId] });
    },
  });
  const photo = useMutation({
    networkMode: 'always',
    mutationFn: async ({ ticket, file }: { ticket: RunnerTicket; file: File }) => {
      if (!navigator.onLine) throw new Error('Reconnect before uploading a delivery photo.');
      const valid = CreateDeliveryProofUploadSchema.safeParse({
        contentType: file.type,
        sizeBytes: file.size,
      });
      if (!valid.success)
        throw new Error('Choose a JPEG, PNG or WebP photo between 1 byte and 5 MB.');
      setProofProgress({ ticketId: ticket.id, text: 'Preparing secure upload…' });
      const upload = await api<{
        proofId: string;
        uploadUrl: string;
        requiredHeaders: Record<string, string>;
      }>(`/api/v1/staff/orders/${ticket.id}/delivery-proof/upload`, {
        method: 'POST',
        body: JSON.stringify(valid.data),
      });
      setProofProgress({ ticketId: ticket.id, text: 'Uploading photo…' });
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: upload.requiredHeaders,
        body: file,
      });
      if (!response.ok) throw new Error('The photo could not be uploaded. Please try again.');
      setProofProgress({ ticketId: ticket.id, text: 'Confirming delivery photo…' });
      await api(`/api/v1/staff/orders/${ticket.id}/delivery-proof/confirm`, {
        method: 'POST',
        body: JSON.stringify({ proofId: upload.proofId }),
      });
    },
    onSuccess: async (_result, variables) => {
      setProofProgress({ ticketId: variables.ticket.id, text: 'Delivery photo confirmed' });
      setNotice('Delivery photo confirmed.');
      await client.invalidateQueries({ queryKey: ['runner', outletId] });
    },
    onError: (_error, variables) =>
      setProofProgress({
        ticketId: variables.ticket.id,
        text: 'Photo not confirmed. You can try again.',
      }),
  });
  const submitting = action.isPending || photo.isPending,
    hasQueue = Array.isArray(queue.data),
    hasRequests = Array.isArray(requests.data),
    queueBusy =
      !canDeliver || submitting || !online || outlets.isError || queue.isError || !hasQueue,
    requestsBusy = submitting || !online || outlets.isError || requests.isError || !hasRequests;
  const tickets = queue.data ?? [],
    activeRequests = (requests.data ?? []).filter((r) => ['open', 'claimed'].includes(r.status)),
    mine = tickets.filter((t) => t.claimedByStaff === user?.id),
    available = tickets.filter((t) => !t.claimedByStaff && t.status === 'ready'),
    onWay = mine.filter((t) => t.status === 'out_for_delivery');
  const destinations = tickets.filter(
    (t) =>
      (filter === 'all' ||
        (filter === 'mine' && t.claimedByStaff === user?.id) ||
        (filter === 'available' && !t.claimedByStaff && t.status === 'ready') ||
        (filter === 'on_way' && t.claimedByStaff === user?.id && t.status === 'out_for_delivery') ||
        (filter === 'issues' && hasIssue(t))) &&
      (destinationType === 'all' ||
        (destinationType === 'room' && t.room) ||
        (destinationType === 'table' && t.table) ||
        (destinationType === 'pickup' && !t.room && !t.table)) &&
      (!search.trim() ||
        `${t.number} ${destination(t)} ${locationDetails(t)} ${t.notes ?? ''} ${t.items.map((i) => `${i.menuItemSnapshot.name ?? ''} ${i.menuItemSnapshot.notes ?? ''}`).join(' ')}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase())),
  );
  const matching = destinations.filter((t) => !stopFilter || destination(t) === stopFilter);
  matching.sort((a, b) => {
    if (sort === 'route')
      return (a.routeRank ?? Number.MAX_SAFE_INTEGER) - (b.routeRank ?? Number.MAX_SAFE_INTEGER);
    const left = a.readyAt ? Date.parse(a.readyAt) : NaN,
      right = b.readyAt ? Date.parse(b.readyAt) : NaN;
    if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
    if (!Number.isFinite(right)) return -1;
    return (sort === 'newest' ? -1 : 1) * (left - right);
  });
  const matchingRequests = activeRequests.filter(
    (r) =>
      (department === 'all' || team(r.type, r.details) === department) &&
      (requestType === 'all' || r.type === requestType) &&
      (requestScope === 'all' ||
        (requestScope === 'open' && r.status === 'open') ||
        (requestScope === 'mine' && r.assignedStaffId === user?.id)) &&
      (!requestSearch.trim() ||
        `${requestLabels[r.type]} ${r.locationLabel} ${r.assignedSection ?? ''} ${r.details ?? ''}`
          .toLocaleLowerCase()
          .includes(requestSearch.trim().toLocaleLowerCase())),
  );
  const openTicket = opened
      ? (tickets.find((t) => t.id === opened.ticket.id) ?? opened.ticket)
      : null,
    missing = Boolean(
      opened && hasQueue && !queue.isError && !tickets.some((t) => t.id === opened.ticket.id),
    );
  const nextStops = (
    mine.length
      ? [...mine]
      : tickets.filter((t) => !t.claimedByStaff && t.recommendedForCurrentRunner)
  )
    .sort((a, b) => (a.routeRank ?? Infinity) - (b.routeRank ?? Infinity))
    .slice(0, 4);
  const stale = tab === 'deliveries' ? queue.isError : requests.isError,
    updatedAt = tab === 'deliveries' ? queue.dataUpdatedAt : requests.dataUpdatedAt;
  const clear = () => {
    setFilter('all');
    setSort('route');
    setSearch('');
    setStopFilter('');
    setDestinationType('all');
    setLimit(12);
  };
  const refresh = () => {
    void outlets.refetch();
    if (canReview && outletId) void queue.refetch();
    if (canReadRequests && outletId) void requests.refetch();
  };
  const open = (ticket: RunnerTicket, confirm = false) => {
    setOpened({ ticket, confirm });
    action.reset();
    photo.reset();
  };
  const run = (op: RunnerOperation) => {
    setNotice('');
    action.mutate(op);
  };
  return (
    <main className="staff-page runner-workspace service-desk">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Runner</span>
          <h1>Delivery queue</h1>
          <p>Claim ready orders, plan your route and resolve guest requests.</p>
        </div>
        <div className="runner-header-actions">
          <span className={`runner-connection${!online || stale ? ' is-warning' : ''}`}>
            {online ? <Wifi aria-hidden="true" /> : <WifiOff aria-hidden="true" />}
            {!online
              ? 'Offline'
              : stale
                ? 'Refresh needed'
                : connected
                  ? 'Live updates'
                  : 'Polling · 15s'}
          </span>
          <a className="runner-button" href="#runner-work-queue">
            View queue ↓
          </a>
          <button
            className="runner-button"
            aria-label="Refresh runner workspace"
            disabled={
              !online || queue.isFetching || requests.isFetching || outlets.isFetching || submitting
            }
            onClick={refresh}
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>
      <section className="runner-scope" aria-label="Runner scope">
        <label>
          Outlet
          <select
            value={outletId}
            disabled={!outlets.data?.length || submitting}
            onChange={(e) => {
              setOutletId(e.target.value);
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
                {outletName(o)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <strong>{selected ? outletName(selected) : 'Select an outlet'}</strong>
          <p>
            {updatedAt
              ? `${stale ? 'Last successful snapshot' : 'Updated'} ${new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Waiting for service data'}{' '}
            · Refreshes every 15 seconds
          </p>
        </div>
      </section>
      {canDeliver && user && outletId && (
        <OfflineDeliveries
          key={user.id + outletId}
          outlet={outletId}
          user={user.id}
          tickets={tickets}
          online={online}
          done={() => void queue.refetch()}
        />
      )}
      {!online && (
        <p className="runner-feedback is-warning" role="status">
          <WifiOff aria-hidden="true" />
          You are offline. The last available snapshot is shown. Reconnect and refresh before
          updating deliveries or requests.
        </p>
      )}
      {outlets.isError && (
        <p className="runner-feedback is-error" role="alert">
          Outlets could not be refreshed.{' '}
          <button className="runner-button" onClick={refresh}>
            Retry outlets
          </button>
        </p>
      )}
      {requestedOutlet && outlets.data && !outlets.data.some((o) => o.id === requestedOutlet) && (
        <p className="runner-feedback is-warning" role="status">
          The requested outlet is not accessible.{' '}
          {selected ? `Showing ${outletName(selected)}.` : 'Choose an accessible outlet.'}
        </p>
      )}
      {notice && (
        <p className="runner-feedback is-success" role="status">
          <Check aria-hidden="true" />
          {notice}
        </p>
      )}
      {action.error && !opened && (
        <p className="runner-feedback is-error" role="alert">
          {action.error.message}
        </p>
      )}
      {outlets.isPending ? (
        <LoadingSkeleton label="Loading your outlets…" />
      ) : outlets.isError && !outlets.data ? (
        <div className="runner-empty">
          <h2>Outlet information unavailable</h2>
          <p>Retry the outlet list to restore your delivery workspace.</p>
        </div>
      ) : !outlets.isError && !outlets.data?.length ? (
        <div className="runner-empty">
          <Truck aria-hidden="true" />
          <h2>No assigned delivery outlet</h2>
          <p>Contact your hotel administrator to review your outlet access.</p>
        </div>
      ) : (
        <>
          <section className="runner-metrics" data-staff-widgets="" aria-label="Runner summary">
            {[
              {
                title: 'Active queue',
                value: hasQueue ? tickets.length : null,
                detail: 'Ready orders + your deliveries',
                icon: ClipboardList,
                select: () => {
                  setTab('deliveries');
                  clear();
                },
              },
              {
                title: 'Available to claim',
                value: hasQueue ? available.length : null,
                detail: 'Unassigned ready orders',
                icon: PackageCheck,
                select: () => {
                  setTab('deliveries');
                  setFilter('available');
                },
              },
              {
                title: 'My deliveries',
                value: hasQueue ? mine.length : null,
                detail: `${hasQueue ? onWay.length : '—'} on the way`,
                icon: Truck,
                select: () => {
                  setTab('deliveries');
                  setFilter('mine');
                },
              },
              {
                title: 'Guest requests',
                value: hasRequests ? activeRequests.length : null,
                detail:
                  activeRequests.length >= 100
                    ? '100 shown · more may be waiting'
                    : 'Open or assigned · this outlet',
                icon: BellRing,
                select: () => setTab('requests'),
              },
            ].map((metric, index) => (
              <button
                className="runner-metric"
                key={metric.title}
                aria-pressed={
                  tab === 'requests' ? index === 3 : ['all', 'available', 'mine'][index] === filter
                }
                onClick={() => {
                  if (index !== 3) clear();
                  else {
                    setRequestSearch('');
                    chooseDepartment('all');
                    setRequestType('all');
                    setRequestScope('all');
                  }
                  metric.select();
                }}
                disabled={metric.value === null}
              >
                <span>
                  {metric.title}
                  <metric.icon aria-hidden="true" />
                </span>
                <strong>{metric.value ?? '—'}</strong>
                <small>{metric.detail}</small>
              </button>
            ))}
          </section>
          <div
            className="runner-tabs"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const target =
                event.key === 'Home'
                  ? 'deliveries'
                  : event.key === 'End'
                    ? 'requests'
                    : tab === 'deliveries'
                      ? 'requests'
                      : 'deliveries';
              setTab(target);
              requestAnimationFrame(() => document.getElementById(`runner-${target}-tab`)?.focus());
            }}
            role="tablist"
            aria-label="Runner views"
          >
            <button
              id="runner-deliveries-tab"
              tabIndex={tab === 'deliveries' ? 0 : -1}
              role="tab"
              aria-selected={tab === 'deliveries'}
              aria-controls="runner-deliveries-panel"
              onClick={() => setTab('deliveries')}
            >
              Deliveries <span>{hasQueue ? tickets.length : '—'}</span>
            </button>
            <button
              id="runner-requests-tab"
              tabIndex={tab === 'requests' ? 0 : -1}
              role="tab"
              aria-selected={tab === 'requests'}
              aria-controls="runner-requests-panel"
              onClick={() => setTab('requests')}
            >
              Service Centre <span>{hasRequests ? activeRequests.length : '—'}</span>
            </button>
          </div>
          <div id="runner-work-queue" tabIndex={-1} className="runner-work-queue">
            <section
              hidden={tab !== 'deliveries'}
              id="runner-deliveries-panel"
              role="tabpanel"
              aria-labelledby="runner-deliveries-tab"
            >
              <header className="runner-section-heading">
                <div>
                  <h2>{canDeliver ? 'Deliveries to move' : 'Delivery queue · read only'}</h2>
                  <p>
                    {available.length} available · {mine.length} assigned to me · {onWay.length} on
                    the way
                  </p>
                </div>
                <span>{hasQueue ? `${matching.length} matching` : 'Data unavailable'}</span>
              </header>
              {!canReview ? (
                <div className="runner-empty">
                  <h3>Delivery assignment required</h3>
                  <p>A runner, waiter or manager role is required to use the delivery queue.</p>
                </div>
              ) : (
                <>
                  {queue.isError && (
                    <p className="runner-feedback is-error" role="alert">
                      Deliveries could not be refreshed.{' '}
                      {hasQueue
                        ? 'The last successful snapshot is shown; updates are paused.'
                        : 'Delivery counts are unavailable.'}
                      <button className="runner-button" onClick={() => void queue.refetch()}>
                        Retry deliveries
                      </button>
                    </p>
                  )}
                  <div className="runner-toolbar">
                    <label className="runner-search">
                      <Search aria-hidden="true" />
                      <span className="runner-sr-only">Search deliveries</span>
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => {
                          setStopFilter('');
                          setSearch(e.target.value);
                        }}
                        placeholder="Search order, room, table or item…"
                      />
                    </label>
                    <label>
                      <span className="runner-sr-only">Destination type</span>
                      <select
                        aria-label="Destination type"
                        value={destinationType}
                        onChange={(e) => {
                          setStopFilter('');
                          setDestinationType(e.target.value);
                        }}
                      >
                        <option value="all">All destinations</option>
                        <option value="room">Rooms ({tickets.filter((t) => t.room).length})</option>
                        <option value="table">
                          Tables ({tickets.filter((t) => t.table).length})
                        </option>
                        <option value="pickup">
                          Outlet pickup ({tickets.filter((t) => !t.room && !t.table).length})
                        </option>
                      </select>
                    </label>
                    <label>
                      <ArrowDownWideNarrow aria-hidden="true" />
                      <span className="runner-sr-only">Sort deliveries</span>
                      <select
                        aria-label="Sort deliveries"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="route">Suggested route</option>
                        <option value="oldest">Ready longest</option>
                        <option value="newest">Ready newest</option>
                      </select>
                    </label>
                  </div>
                  <div className="runner-filters" role="group" aria-label="Delivery filters">
                    {[
                      ['all', 'All deliveries', tickets.length],
                      ['available', 'Available', available.length],
                      ['mine', 'Mine', mine.length],
                      ['on_way', 'On the way', onWay.length],
                      ['issues', 'Item issues', tickets.filter(hasIssue).length],
                    ].map(([id, label, count]) => (
                      <button
                        className="runner-button"
                        key={id}
                        aria-pressed={filter === id}
                        onClick={() => {
                          setStopFilter('');
                          setFilter(id as Filter);
                        }}
                      >
                        {label}
                        <span>{hasQueue ? count : '—'}</span>
                      </button>
                    ))}
                    {(filter !== 'all' ||
                      search ||
                      stopFilter ||
                      destinationType !== 'all' ||
                      sort !== 'route') && (
                      <button className="runner-button runner-clear" onClick={clear}>
                        <X aria-hidden="true" />
                        Clear filters
                      </button>
                    )}
                  </div>
                  {hasQueue && (destinations.length > 0 || stopFilter) && (
                    <div className="desk-stops" aria-label="Matching destinations" role="group">
                      <MapPin size={16} aria-hidden />
                      {Array.from(
                        new Set([
                          ...(stopFilter ? [stopFilter] : []),
                          ...destinations.map(destination),
                        ]),
                      )
                        .slice(0, 8)
                        .map((stop) => (
                          <button
                            key={stop}
                            aria-pressed={stopFilter === stop}
                            onClick={() => setStopFilter(stopFilter === stop ? '' : stop)}
                          >
                            {stop}
                          </button>
                        ))}
                      <span>
                        {matching.length} orders · {new Set(matching.map(destination)).size} stops
                      </span>
                    </div>
                  )}
                  {queue.isPending ? (
                    <LoadingSkeleton label="Loading deliveries…" />
                  ) : (
                    hasQueue && (
                      <>
                        {tickets.some((t) => (elapsed(t.readyAt, now) ?? 0) >= 1440) && (
                          <p className="runner-aged-records">
                            Older unresolved delivery records are included. Elapsed time is measured
                            since the order became ready, not journey duration.
                          </p>
                        )}
                        <div className="runner-board">
                          <div>
                            <div className="runner-delivery-grid">
                              {matching.slice(0, limit).map((ticket) => (
                                <DeliveryCard
                                  key={ticket.id}
                                  ticket={ticket}
                                  userId={user?.id ?? ''}
                                  now={now}
                                  busy={queueBusy}
                                  run={run}
                                  open={(confirm) => open(ticket, confirm)}
                                />
                              ))}
                            </div>
                            {!matching.length && (
                              <div className="runner-empty">
                                <PackageCheck aria-hidden="true" />
                                <h3>
                                  {tickets.length
                                    ? 'No deliveries match these filters'
                                    : 'Delivery queue is clear'}
                                </h3>
                                <p>
                                  {tickets.length
                                    ? 'Try another destination, ownership filter or search.'
                                    : 'Ready orders will appear automatically. Your active deliveries stay here until completed.'}
                                </p>
                                {tickets.length > 0 && (
                                  <button className="runner-button" onClick={clear}>
                                    Clear filters
                                  </button>
                                )}
                              </div>
                            )}
                            {matching.length > limit && (
                              <button
                                className="runner-button runner-load-more"
                                onClick={() => setLimit(limit + 12)}
                              >
                                Show {Math.min(12, matching.length - limit)} more deliveries (
                                {matching.length - limit} remaining)
                              </button>
                            )}
                            <p className="runner-result-count" role="status">
                              Showing {Math.min(limit, matching.length)} of {matching.length}{' '}
                              matching deliveries.
                            </p>
                          </div>
                          <aside className="runner-route" aria-label="Next delivery stops">
                            <header>
                              <h3>{mine.length ? 'My next stops' : 'Suggested next stops'}</h3>
                              <p>
                                {mine.length
                                  ? 'Your assigned deliveries, in suggested stop order.'
                                  : 'Suggestions are not assignments. Claim a delivery before taking it.'}
                              </p>
                            </header>
                            {nextStops.map((ticket) => (
                              <button
                                key={ticket.id}
                                onClick={() => open(ticket)}
                                aria-label={`View route stop ${ticket.number}`}
                              >
                                <span>{ticket.routeRank ?? '·'}</span>
                                <div>
                                  <strong>{destination(ticket)}</strong>
                                  <small>
                                    #{ticket.number} · {stageName(ticket)}
                                  </small>
                                </div>
                                <ArrowUpRight aria-hidden="true" />
                              </button>
                            ))}
                            {!nextStops.length && (
                              <p>No assigned or recommended stops in the current queue.</p>
                            )}
                            <div className="runner-route-note">
                              <MapPin aria-hidden="true" />
                              <p>
                                Check floor, section and property directions in delivery details
                                before setting out.
                              </p>
                            </div>
                          </aside>
                        </div>
                      </>
                    )
                  )}
                </>
              )}
            </section>
            <section
              hidden={tab !== 'requests'}
              id="runner-requests-panel"
              role="tabpanel"
              aria-labelledby="runner-requests-tab"
            >
              <header className="runner-section-heading">
                <div>
                  <h2>Service Centre</h2>
                  <p>Last 24 hours · Completed / requested · Average completion</p>
                  {serviceSummary.data?.map((r) => (
                    <p key={r.department}>
                      {r.department} · {r.completed}/{r.total} ·{' '}
                      {r.minutes == null ? '—' : r.minutes + ' min'}
                    </p>
                  ))}
                  {hasRequests && (
                    <button className="runner-button" onClick={() => window.print()}>
                      Print service queue
                    </button>
                  )}
                  <p>Claim the call you are handling and complete it after serving the guest.</p>
                </div>
                <span>
                  {hasRequests ? `${matchingRequests.length} matching` : 'Data unavailable'}
                </span>
              </header>
              {outletId && canReadRequests && (
                <ServiceConsole
                  key={outletId}
                  outlet={outletId}
                  tasks={activeRequests}
                  refresh={() => void requests.refetch()}
                />
              )}
              {!canReadRequests ? (
                <div className="runner-empty">
                  <h3>Guest request access required</h3>
                  <p>Contact your hotel administrator to review your assignment.</p>
                </div>
              ) : (
                <>
                  {requests.isError && (
                    <p className="runner-feedback is-error" role="alert">
                      Guest requests could not be refreshed.{' '}
                      {hasRequests
                        ? 'The last successful snapshot is shown; updates are paused.'
                        : 'Request counts are unavailable.'}
                      <button className="runner-button" onClick={() => void requests.refetch()}>
                        Retry guest requests
                      </button>
                    </p>
                  )}
                  <div className="runner-toolbar">
                    <label className="runner-search">
                      <Search aria-hidden="true" />
                      <span className="runner-sr-only">Search guest requests</span>
                      <input
                        type="search"
                        value={requestSearch}
                        onChange={(e) => setRequestSearch(e.target.value)}
                        placeholder="Search location, request or detail…"
                      />
                    </label>
                    <label>
                      Department
                      <select
                        value={department}
                        onChange={(event) => chooseDepartment(event.target.value)}
                      >
                        {[
                          'all',
                          'Housekeeping',
                          'Maintenance',
                          'Laundry',
                          'Reception',
                          'Service',
                          'Cashier',
                          'Spa',
                        ].map((id) => (
                          <option key={id} value={id}>
                            {id === 'all' ? 'All departments' : id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {' '}
                      <span className="runner-sr-only">Request type</span>
                      <select
                        aria-label="Request type"
                        value={requestType}
                        onChange={(e) => setRequestType(e.target.value)}
                      >
                        <option value="all">All request types</option>
                        {Object.entries(requestLabels).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="runner-sr-only">Request ownership</span>
                      <select
                        aria-label="Request ownership"
                        value={requestScope}
                        onChange={(e) => setRequestScope(e.target.value)}
                      >
                        <option value="all">All active requests</option>
                        <option value="open">Unassigned</option>
                        <option value="mine">Assigned to me</option>
                      </select>
                    </label>
                  </div>
                  {activeRequests.length >= 100 && (
                    <p className="runner-aged-records">
                      Showing the first 100 active requests returned. More may be waiting; complete
                      requests and refresh to bring the next calls into view.
                    </p>
                  )}
                  {requests.isPending ? (
                    <LoadingSkeleton label="Loading guest requests…" />
                  ) : (
                    hasRequests && (
                      <>
                        <div className="runner-request-grid">
                          {matchingRequests.slice(0, requestLimit).map((request) => (
                            <GuestRequestCard
                              key={request.id}
                              request={request}
                              userId={user?.id ?? ''}
                              now={now}
                              busy={requestsBusy}
                              canAct={canActRequests}
                              run={run}
                            />
                          ))}
                        </div>
                        {!matchingRequests.length && (
                          <div className="runner-empty">
                            <BellRing aria-hidden="true" />
                            <h3>
                              {activeRequests.length
                                ? 'No requests match these filters'
                                : 'No guest requests waiting'}
                            </h3>
                            <p>New requests appear here automatically.</p>
                            {activeRequests.length > 0 && (
                              <button
                                className="runner-button"
                                onClick={() => {
                                  setRequestSearch('');
                                  setRequestType('all');
                                  chooseDepartment('all');
                                  setRequestScope('all');
                                }}
                              >
                                Clear request filters
                              </button>
                            )}
                          </div>
                        )}
                        {matchingRequests.length > requestLimit && (
                          <button
                            className="runner-button runner-load-more"
                            onClick={() => setRequestLimit(requestLimit + 12)}
                          >
                            Show {Math.min(12, matchingRequests.length - requestLimit)} more
                            requests ({matchingRequests.length - requestLimit} remaining)
                          </button>
                        )}
                        <p className="runner-result-count" role="status">
                          Showing {Math.min(requestLimit, matchingRequests.length)} of{' '}
                          {matchingRequests.length} matching requests.
                        </p>
                      </>
                    )
                  )}
                </>
              )}
            </section>
          </div>
        </>
      )}
      {openTicket && opened && (
        <DeliveryDrawer
          key={opened.ticket.id}
          ticket={openTicket}
          userId={user?.id ?? ''}
          initialConfirm={opened.confirm}
          missing={missing}
          stale={queue.isError || outlets.isError}
          offline={!online}
          busy={queueBusy}
          submitting={submitting}
          canSupport={canSupport}
          replacements={replacements.data ?? []}
          replacementsLoading={replacements.isPending}
          replacementsError={replacements.isError}
          retryReplacements={() => void replacements.refetch()}
          run={(op) => action.mutateAsync(op)}
          upload={(ticket, file) => photo.mutateAsync({ ticket, file })}
          uploadStep={proofProgress?.ticketId === openTicket.id ? proofProgress.text : ''}
          close={() => {
            setOpened(null);
            action.reset();
            photo.reset();
          }}
        />
      )}
    </main>
  );
}
