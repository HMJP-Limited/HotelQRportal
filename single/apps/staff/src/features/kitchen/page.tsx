import { labelMatch } from './labels.js';
import { documents, needsReason, printBatch, type PrintBatch } from './print-batch';
import { useBulk } from './bulk';
import { Breakfast } from './breakfast.js';
import {
  ListChecks,
  PackageCheck,
  History,
  Printer,
  Boxes,
  UsersRound,
  ChartColumn,
  Coffee,
} from 'lucide-react';
import { Operations, sections } from './operations.js';
import { KitchenDaily } from './daily.js';
import { ExecutiveNotices, type RequestNotice } from '../executive-notices';
import { Register, compareTickets } from './register';
import { Production } from './production';
import { KitchenAuto } from './auto.js';
import { canSee, task } from '../../lib/portal-policy.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  Check,
  ChefHat,
  ClipboardList,
  Columns3,
  Grid2X2,
  Table2,
  Inbox,
  RefreshCw,
  Search,
  Settings2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Route } from '../../routes/kds.js';
import { api, ApiError } from '../../lib/api.js';
import { pos, deskSetting, vault } from '../../desktop/bridge.js';
import { inApp } from '../../lib/mobile.js';
import { currentUser } from '../../lib/auth.js';
import { connectStaffRealtime } from '../../lib/realtime.js';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import {
  parseOfflineQueue,
  replayOfflineQueue,
  serializeOfflineQueue,
  type OfflineOperation,
} from '../../lib/offline-queue.js';
import { createRequestId } from '../../lib/request-id.js';
import { KitchenActionDialog } from './dialog.js';
import { printPosOrder } from '../assisted-orders/order-document.js';
import { KitchenTicket } from './ticket.js';
import {
  ageMinutes,
  duration,
  hasAllergy,
  hasPrintIssue,
  outletName,
  stations,
  type KitchenCommand,
  type KitchenPrompt,
  type KitchenStation,
  type Outlet,
  type Ticket,
} from './types.js';
const queueKey = 'hotelqr.kds.offline-actions.v1';
const tools: Record<string, typeof Inbox> = {
  placed: Inbox,
  operations: ListChecks,
  ready: PackageCheck,
  history: History,
  prints: Printer,
  stores: Boxes,
  team: UsersRound,
  reports: ChartColumn,
  breakfast: Coffee,
};
const stages = [
  { id: 'placed', title: 'New tickets', description: 'Review and accept', icon: Inbox },
  {
    id: 'accepted',
    title: 'Accepted',
    description: 'Waiting for preparation',
    icon: ClipboardList,
  },
  { id: 'preparing', title: 'Preparing', description: 'Finish and hand off', icon: ChefHat },
];
type Focus = 'older' | 'all' | 'allergy' | 'printer';
export function KitchenPage() {
  const account = currentUser()!.id;
  const configuredStation = deskSetting('station');
  const pinned = stations.find(([id]) => id === configuredStation)?.[0] ?? 'all';
  const storageKey = pos || inApp() ? queueKey + '.' + account : queueKey;
  const requestedOutlet = Route.useSearch().outletId,
    navigate = Route.useNavigate(),
    client = useQueryClient();
  const [outletId, setOutletId] = useState(''),
    [station, setStation] = useState<'all' | KitchenStation>(pinned);
  const [focus, setFocus] = useState<Focus>('all'),
    [search, setSearch] = useState(''),
    [kitchen, setKitchen] = useState('');
  const route = Route.useSearch();
  const daily = route.stage === 'daily';
  const stage = route.stage ?? 'all';
  const setStage = (next: string) =>
    void navigate({ search: { outletId, stage: next }, resetScroll: false });
  const routing = useQuery({
    queryKey: ['kds-kitchens', account, outletId],
    enabled: !!outletId,
    refetchInterval: 30000,
    queryFn: () =>
      api<{ id: string; name: string; stations: string[] }[]>(
        '/api/v1/staff/outlet/' + outletId + '/kitchens',
      ),
  });
  const kitchens = Array.isArray(routing.data) ? routing.data : [];
  const kitchenFor = (i: Ticket['items'][number]) =>
    kitchens.find((k) => k.stations.includes(i.outletMenuItem.kitchenStation));
  useEffect(() => {
    setKitchen(localStorage.getItem('kds-kitchen:' + account + ':' + outletId) ?? '');
  }, [outletId, account]);
  useEffect(() => {
    if (
      routing.isSuccess &&
      localStorage.getItem('kds-kitchen:' + account + ':' + outletId) === kitchen &&
      kitchen &&
      kitchen !== 'unassigned' &&
      !kitchens.some((k) => k.id === kitchen)
    ) {
      setKitchen('');
      localStorage.removeItem('kds-kitchen:' + account + ':' + outletId);
    }
  }, [routing.data, kitchen, outletId]);
  const [sort, setSort] = useState('oldest'),
    [limit, setLimit] = useState(12),
    [view, setView] = useState<'board' | 'grid' | 'table'>(
      route.layout === 'board' ? 'board' : 'table',
    );
  const [queuedCount, setQueuedCount] = useState(0),
    [syncingQueue, setSyncingQueue] = useState(false),
    [queueError, setQueueError] = useState('');
  const [now, setNow] = useState(Date.now()),
    [online, setOnline] = useState(navigator.onLine),
    [realtimeConnected, setRealtimeConnected] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false),
    [overrideDaypart, setOverrideDaypart] = useState('dinner');
  const [prompt, setPrompt] = useState<KitchenPrompt | null>(null),
    [notice, setNotice] = useState('');
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    select: (rows) => rows.filter((o) => canSee(currentUser()!, '/kds', o.propertyId, o.id)),
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (requestedOutlet && outlets.data?.some((outlet) => outlet.id === requestedOutlet))
      setOutletId(requestedOutlet);
    else if (!outlets.data?.some((outlet) => outlet.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [requestedOutlet, outlets.data]);
  useEffect(() => {
    setPrompt(null);
    setNotice('');
    setLimit(12);
    setControlsOpen(false);
  }, [outletId]);
  useEffect(() => {
    setLimit(12);
  }, [station, kitchen, stage, focus, search, sort]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    const network = () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) setRealtimeConnected(false);
    };
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
    };
  }, []);
  const requests = useQuery({
    queryKey: ['kds-executive', account, outletId],
    enabled: !!outletId,
    queryFn: () => api<RequestNotice[]>('/api/v1/staff/outlet/' + outletId + '/kds-executive'),
    refetchInterval: 10000,
  });
  const tickets = useQuery({
    queryKey: ['kds', outletId],
    queryFn: () => api<Ticket[]>(`/api/v1/staff/outlet/${outletId}/kds?routed=1`),
    enabled: Boolean(outletId),
    refetchIntervalInBackground: true,
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!outletId) return;
    setRealtimeConnected(false);
    const socket = connectStaffRealtime();
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['kds-executive', account, outletId] });
      void client.invalidateQueries({ queryKey: ['kds', outletId] });
    };
    socket.on('order.new', refresh);
    socket.on('order.updated', refresh);
    socket.on('order.cancelled', refresh);
    socket.on('allergy.message', (message: { orderId: string }) => {
      void client.invalidateQueries({ queryKey: ['allergy-chat', message.orderId] });
    });
    socket.on('connect', () => {
      socket.emit('join', { room: `kitchen:${outletId}` });
      setRealtimeConnected(true);
      refresh();
    });
    socket.on('disconnect', () => setRealtimeConnected(false));
    return () => {
      socket.disconnect();
    };
  }, [client, outletId]);
  async function syncQueue() {
    if (!navigator.onLine) return;
    setSyncingQueue(true);
    setQueueError('');
    try {
      const remaining = await flushQueue(storageKey, account);
      setQueuedCount(remaining);
      if (remaining)
        setQueueError(
          'Some saved actions could not be sent. Review your connection and retry; do not repeat those actions.',
        );
      await client.invalidateQueries({ queryKey: ['kds'] });
      await client.invalidateQueries({ queryKey: ['staff-outlets'] });
    } catch {
      setQueueError(
        'Saved actions could not be synchronized. Retry when the connection is available.',
      );
    } finally {
      setSyncingQueue(false);
    }
  }
  useEffect(() => {
    setQueuedCount(readQueue(storageKey).length);
    const flush = () => {
      if (readQueue(storageKey).length) void syncQueue();
    };
    window.addEventListener('online', flush);
    flush();
    return () => window.removeEventListener('online', flush);
  }, [client, storageKey, account]);
  const [printProgress, showProgress] = useState('');
  const batchPrinter = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (batch: PrintBatch) => printBatch(batch, outletId, account, showProgress),
    onSuccess: (message) => setNotice(message),
    onSettled: () => client.invalidateQueries({ queryKey: ['kds', outletId] }),
  });
  const [reprint, setReprint] = useState<{
    batch: PrintBatch;
    site: string;
    operator: string;
  } | null>(null);
  function submitPrint(batch: PrintBatch) {
    if (batchPrinter.isPending || reprint) return;
    batchPrinter.reset();
    if (needsReason(batch)) setReprint({ batch, site: outletId, operator: account });
    else batchPrinter.mutate(batch);
  }
  const bulk = useBulk(outletId, account);
  const action = useMutation({
    networkMode: 'always',
    mutationFn: ({ path, method = 'POST', body }: KitchenCommand) => {
      const enqueue = () => {
        const queue = readQueue(storageKey);
        if (queue.length >= 100)
          throw new Error('Offline storage is full. Synchronize saved actions before continuing.');
        queue.push({
          id: createRequestId(),
          path,
          method,
          body,
          queuedAt: new Date().toISOString(),
        });
        writeQueue(storageKey, queue);
        setQueuedCount(queue.length);
        return { queued: true };
      };
      if (!navigator.onLine) return Promise.resolve(enqueue());
      return api(path, { method, body: body ? JSON.stringify(body) : undefined }).catch((error) => {
        if (error instanceof ApiError && navigator.onLine) throw error;
        return enqueue();
      });
    },
    onSuccess: async (result) => {
      setNotice(
        result && typeof result === 'object' && 'queued' in result
          ? 'Action saved on this device. It will be sent when the connection returns.'
          : 'Update saved. The queue has been refreshed.',
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ['kds', outletId] }),
        client.invalidateQueries({ queryKey: ['staff-outlets'] }),
        client.invalidateQueries({ queryKey: ['preparation'] }),
        client.invalidateQueries({ queryKey: ['kitchen-ops', account, outletId] }),
        client.invalidateQueries({ queryKey: ['kitchen-day', account, outletId] }),
      ]);
    },
  });
  const selected = outlets.data?.find((outlet) => outlet.id === outletId);
  useWorkspaceScope({
    propertyId: selected?.propertyId,
    outletId: selected?.id,
    outletName: selected ? outletName(selected) : undefined,
  });
  const assignments = (currentUser()?.roles ?? []).filter(
    (role) =>
      (role.role === 'group_admin' && !role.outletId) ||
      (role.propertyId === selected?.propertyId && (!role.outletId || role.outletId === outletId)),
  );
  const canPause = assignments.some((role) =>
    ['manager', 'property_admin', 'group_admin'].includes(role.role),
  );
  const canReject = assignments.some((role) =>
    ['kitchen', 'manager', 'group_admin'].includes(role.role),
  );
  const prepareByRole = assignments.some((role) =>
    ['kitchen', 'bar', 'manager', 'group_admin'].includes(role.role),
  );
  const granted = (k: import('@hotelqr/contracts').StaffTask) =>
    task(currentUser(), selected?.propertyId, outletId, k);
  const canAdvance = canReject || granted('kitchen.advance'),
    canPrepare = prepareByRole || granted('kitchen.items'),
    canAvailability = prepareByRole || granted('kitchen.availability');
  const canSupport = assignments.some((role) =>
    ['kitchen', 'manager', 'property_admin', 'group_admin'].includes(role.role),
  );
  const hasSnapshot = Boolean(tickets.data),
    busy =
      batchPrinter.isPending ||
      bulk.isPending ||
      action.isPending ||
      syncingQueue ||
      queuedCount > 0 ||
      tickets.isError ||
      outlets.isError ||
      !hasSnapshot;
  const stationTickets = useMemo(
    () =>
      (tickets.data ?? [])
        .map((ticket) => ({
          ticket,
          items: ticket.items.filter(
            (item) =>
              (station === 'all' || item.outletMenuItem.kitchenStation === station) &&
              (!kitchen || (kitchenFor(item)?.id ?? 'unassigned') === kitchen),
          ),
        }))
        .filter((entry) => entry.items.length),
    [tickets.data, station, kitchen, routing.data],
  );
  const stageRows = stationTickets.filter(
    ({ ticket }) => stage === 'all' || ticket.status === stage,
  );
  const matching = stageRows.filter(
    ({ ticket, items }) =>
      (focus === 'all' ||
        (focus === 'older'
          ? (ageMinutes(ticket, now) ?? 0) >= 30
          : focus === 'allergy'
            ? hasAllergy({ ...ticket, items })
            : hasPrintIssue(ticket))) &&
      (labelMatch(search, ticket) ??
        (!search.trim() ||
          `${ticket.route?.origin ?? ''} ${ticket.number} ${ticket.dailyNumber ?? ''} ${ticket.notes ?? ''} ${items.map((item) => `${item.menuItemSnapshot.name ?? ''} ${item.menuItemSnapshot.notes ?? ''}`).join(' ')}`
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase()))),
  );
  matching.sort((a, b) => compareTickets(sort, a, b));
  const outstanding = new Map<string, number>();
  for (const entry of matching)
    for (const item of entry.items) {
      if (
        item.status === 'done' ||
        item.status === 'cancelled' ||
        item.menuItemSnapshot.serviceType
      )
        continue;
      const label = item.menuItemSnapshot.name || 'Unnamed item';
      outstanding.set(label, (outstanding.get(label) ?? 0) + item.quantity);
    }
  const oldCount = stationTickets.filter(
    ({ ticket }) => (ageMinutes(ticket, now) ?? 0) >= 1440,
  ).length;
  const allergyCount = stageRows.filter(({ ticket, items }) =>
    hasAllergy({ ...ticket, items }),
  ).length;
  const printCount = stageRows.filter(({ ticket }) => hasPrintIssue(ticket)).length;
  const currentOverride =
    selected?.daypartOverride &&
    selected.daypartOverrideUntil &&
    new Date(selected.daypartOverrideUntil).getTime() > now;
  const clearFilters = () => {
    setSearch('');
    setStage('all');
    setFocus('all');
    setStation(pinned);

    setLimit(12);
  };
  const run = (command: KitchenCommand) => {
    if (bulk.isPending) return;
    bulk.reset();
    setNotice('');
    action.mutate(command);
  };
  const refresh = () => {
    void outlets.refetch();
    if (outletId) void routing.refetch();
    if (outletId) void requests.refetch();
    if (outletId) void tickets.refetch();
  };
  useEffect(() => {
    setFocus('all');
    setSearch('');
  }, [stage]);
  const printEntry = async ({ ticket, items }: (typeof matching)[number]) => {
    if (batchPrinter.isPending) return;
    batchPrinter.reset();
    if (ticket.route) {
      submitPrint({ mode: 'selected', rows: [{ ticket, items }] });
      return;
    }
    const kinds = documents(items);
    for (const kind of kinds)
      try {
        setNotice(await printPosOrder(outletId, ticket.id, 'document=' + kind));
      } catch (e) {
        setNotice(e instanceof Error ? e.message : 'Could not prepare ticket');
        break;
      }
  };
  const details = ({ ticket, items }: (typeof matching)[number]) => (
    <KitchenTicket
      key={ticket.id}
      ticket={ticket}
      items={items}
      station={view === 'table' ? 'all' : station}
      now={now}
      busy={busy}
      canReject={!!(!ticket.route && canReject)}
      canAvailability={!!(!ticket.route && canAvailability)}
      canAdvance={
        ticket.route ? !ticket.mixedStation && items.length === ticket.items.length : canAdvance
      }
      canPrepare={!!(!ticket.route && canPrepare)}
      canSupport={!!(!ticket.route && canSupport)}
      run={run}
      prompt={setPrompt}
      print={() => void printEntry({ ticket, items })}
    />
  );
  const connection = (
    <span className={`kitchen-connection${!online || tickets.isError ? ' is-warning' : ''}`}>
      {online ? <Wifi aria-hidden="true" /> : <WifiOff aria-hidden="true" />}
      {!online
        ? 'Offline'
        : tickets.isError
          ? 'Refresh needed'
          : realtimeConnected
            ? 'Live updates'
            : 'Polling · 15s'}
    </span>
  );
  return (
    <main className="staff-page kitchen-page service-desk" data-layout={view}>
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Kitchen</span>
          <h1>{daily ? 'Kitchen daily report' : 'Kitchen display'}</h1>
          {selected && canReject && (
            <KitchenAuto
              key={account + ':' + outletId}
              autoStart={assignments.some((r) => r.role === 'kitchen')}
              outlet={outletId}
              tickets={tickets.data}
              online={online && !tickets.isError}
            />
          )}
          <p>
            {daily
              ? 'Production by order date, including split tickets received from other outlets.'
              : 'Review incoming tickets and track preparation by station.'}
          </p>
        </div>
        <div className="kitchen-header-actions">
          <button className="kitchen-button" onClick={() => setStage(daily ? 'placed' : 'daily')}>
            <ClipboardList aria-hidden />
            {daily ? 'Back to queue' : 'Daily report'}
          </button>
          {!daily && (
            <button
              className="kitchen-button"
              aria-label="Refresh kitchen tickets"
              disabled={outlets.isFetching || tickets.isFetching || syncingQueue}
              onClick={refresh}
            >
              <RefreshCw aria-hidden="true" />
              <span>Refresh</span>
            </button>
          )}
          {!daily && connection}
        </div>
      </header>
      <section className="kitchen-scope" aria-label="Kitchen scope">
        <label>
          Outlet
          <select
            title={selected ? outletName(selected) : undefined}
            value={outletId}
            disabled={!outlets.data?.length || action.isPending || syncingQueue}
            onChange={(event) => {
              setOutletId(event.target.value);
              void navigate({
                search: { outletId: event.target.value, stage },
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
            {outlets.data?.map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outletName(outlet)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Station
          <select
            value={station}
            disabled={pinned !== 'all'}
            onChange={(event) => setStation(event.target.value as 'all' | KitchenStation)}
          >
            {stations.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {(kitchens.length > 0 || kitchen) && (
          <label>
            Kitchen
            <select
              value={kitchen}
              onChange={(e) => {
                setKitchen(e.target.value);
                setStation(pinned);
                localStorage.setItem('kds-kitchen:' + account + ':' + outletId, e.target.value);
              }}
            >
              <option value="">All kitchens</option>
              {kitchens.map((k) => (
                <option value={k.id} key={k.id}>
                  {k.name}
                </option>
              ))}
              <option value="unassigned">Unassigned stations</option>
            </select>
          </label>
        )}
        {routing.isError && (
          <span role="alert">Kitchen routing unavailable. Check the station before preparing.</span>
        )}
        <div
          title={
            selected?.isAcceptingOrders
              ? 'This outlet is open for new orders. Ticket acceptance and printing are separate.'
              : undefined
          }
          className={`kitchen-outlet-state${selected && !selected.isAcceptingOrders ? ' is-paused' : ''}`}
        >
          <span aria-hidden="true" />
          <div>
            <strong>
              {selected
                ? selected.isAcceptingOrders
                  ? 'Accepting orders'
                  : 'Ordering paused'
                : 'Select an outlet'}
            </strong>
            {selected && !selected.isAcceptingOrders && (
              <small>{selected.pausedReason ?? 'Existing tickets remain active'}</small>
            )}
          </div>
        </div>
        {!daily && selected && canPause && (
          <button
            className="kitchen-button"
            onClick={() => setControlsOpen(!controlsOpen)}
            aria-expanded={controlsOpen}
            aria-controls="kitchen-service-controls"
          >
            <Settings2 aria-hidden="true" />
            Outlet controls
          </button>
        )}
        <nav className="ko-nav kitchen-tools" aria-label="Kitchen workspace">
          {Object.entries(sections).map(([k, label]) => {
            const Icon = tools[k]!;
            return (
              <button
                key={k}
                type="button"
                aria-label={label}
                title={label}
                data-tip={label}
                aria-pressed={stage === k}
                onClick={() => setStage(k)}
              >
                <Icon aria-hidden="true" size={18} />
              </button>
            );
          })}
        </nav>
      </section>
      {stage === 'breakfast' ? (
        selected && <Breakfast key={outletId} site={outletId} />
      ) : stage in sections && stage !== 'placed' ? (
        selected && (
          <Operations
            key={[outletId, stage, station, kitchen].join(':')}
            outlet={outletId}
            station={station}
            kitchen={kitchen}
            view={stage}
          />
        )
      ) : daily ? (
        selected && (
          <KitchenDaily
            live={connection}
            key={outletId}
            outlet={outletId}
            station={station}
            kitchen={kitchen}
          />
        )
      ) : (
        <>
          {controlsOpen && selected && canPause && (
            <section
              className="kitchen-controls"
              id="kitchen-service-controls"
              aria-label="Outlet service controls"
            >
              <div>
                <h2>Service availability</h2>
                <p>Pausing stops new orders. Existing tickets remain in preparation.</p>
                <button
                  className="kitchen-button"
                  disabled={busy}
                  onClick={() =>
                    selected.isAcceptingOrders
                      ? setPrompt({
                          title: 'Pause outlet ordering',
                          description: `Pause new orders for ${outletName(selected)}. Guests will see the reason you enter.`,
                          confirm: 'Pause ordering',
                          reason: true,
                          danger: true,
                          path: `/api/v1/staff/outlet/${outletId}/pause`,
                        })
                      : run({ path: `/api/v1/staff/outlet/${outletId}/pause`, method: 'DELETE' })
                  }
                >
                  {selected.isAcceptingOrders ? 'Pause outlet' : 'Resume outlet'}
                </button>
              </div>
              <div>
                <h2>Menu availability override</h2>
                <p>
                  {currentOverride
                    ? `${selected.daypartOverride?.replaceAll('_', ' ')} override until ${new Date(selected.daypartOverrideUntil!).toLocaleString()}.`
                    : 'The automatic menu schedule is active.'}
                </p>
                <div className="kitchen-daypart">
                  <label>
                    Daypart override
                    <select
                      value={overrideDaypart}
                      onChange={(event) => setOverrideDaypart(event.target.value)}
                    >
                      {['breakfast', 'lunch', 'dinner', 'late_night', 'all_day'].map((value) => (
                        <option key={value} value={value}>
                          {value.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="kitchen-button"
                    disabled={busy}
                    onClick={() =>
                      run({
                        path: `/api/v1/staff/outlet/${outletId}/daypart-override`,
                        method: 'PATCH',
                        body: {
                          daypart: overrideDaypart,
                          expiresAt: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
                        },
                      })
                    }
                  >
                    Override 4h
                  </button>
                  {selected.daypartOverride && (
                    <button
                      className="kitchen-button"
                      disabled={busy}
                      onClick={() =>
                        run({
                          path: `/api/v1/staff/outlet/${outletId}/daypart-override`,
                          method: 'DELETE',
                        })
                      }
                    >
                      Clear override
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
          {requestedOutlet &&
            outlets.data &&
            !outlets.data.some((outlet) => outlet.id === requestedOutlet) && (
              <p className="kitchen-feedback is-warning" role="status">
                The requested outlet is not accessible.{' '}
                {selected ? `Showing ${outletName(selected)}.` : 'Choose an available outlet.'}
              </p>
            )}
          {(outlets.isError || tickets.isError) && (
            <p className="kitchen-feedback is-error" role="alert">
              {outlets.isError
                ? 'Outlets could not be refreshed.'
                : 'Kitchen tickets could not be refreshed.'}{' '}
              {hasSnapshot
                ? 'The last successful ticket snapshot is shown. Actions are paused until a successful refresh.'
                : 'Ticket counts are unavailable; try again.'}
              <button className="kitchen-button" onClick={refresh}>
                Retry
              </button>
            </p>
          )}
          {(!online || queuedCount > 0 || queueError) && (
            <div className="kitchen-feedback is-warning" role="status">
              <WifiOff aria-hidden="true" />
              <span>
                {queuedCount
                  ? `${queuedCount} action${queuedCount === 1 ? '' : 's'} saved on this device. Waiting to synchronize; do not repeat these actions.`
                  : 'You are offline. The last available snapshot is shown; new actions will be saved on this device.'}
                {queueError && ` ${queueError}`}
              </span>
              {online && queuedCount > 0 && (
                <button
                  className="kitchen-button"
                  disabled={syncingQueue}
                  onClick={() => void syncQueue()}
                >
                  {syncingQueue ? 'Synchronizing…' : 'Retry saved actions'}
                </button>
              )}
            </div>
          )}
          {batchPrinter.isPending && (
            <p role="status" className="kitchen-feedback">
              {printProgress || 'Checking kitchen tickets…'}
            </p>
          )}
          {batchPrinter.error && !reprint && (
            <div className="kitchen-feedback is-warning" role="alert">
              {batchPrinter.error.message}
              <button className="kitchen-button" onClick={() => batchPrinter.reset()}>
                Dismiss
              </button>
            </div>
          )}
          {bulk.feedback}
          {notice && (
            <p className="kitchen-feedback is-success" role="status">
              <Check aria-hidden="true" />
              {notice}
            </p>
          )}
          {action.error && !prompt && (
            <p className="kitchen-feedback is-error" role="alert">
              {action.error.message.includes('403')
                ? 'Update refused. Check your kitchen access and station, then refresh before retrying.'
                : action.error.message}
            </p>
          )}
          {outlets.isPending || (outletId && tickets.isPending) ? (
            <LoadingSkeleton label="Loading kitchen tickets…" />
          ) : !outlets.isError && !outlets.data?.length ? (
            <div className="kitchen-empty">
              <ChefHat aria-hidden="true" />
              <h2>No assigned kitchen</h2>
              <p>Contact your hotel administrator to review your outlet access.</p>
            </div>
          ) : (
            <>
              {(stage === 'placed' || stage === 'all') && (
                <ExecutiveNotices
                  kitchen
                  rows={
                    Array.isArray(requests.data)
                      ? requests.data
                          .map((r) => ({
                            ...r,
                            lines: r.lines.filter(
                              (l) =>
                                (station === 'all' || station === l.station) &&
                                (!kitchen ||
                                  (kitchens.find((k) => k.stations.some((s) => s === l.station))
                                    ?.id ?? 'unassigned') === kitchen),
                            ),
                          }))
                          .filter(
                            (r) =>
                              r.lines.length &&
                              (labelMatch(search, r) ??
                                [
                                  r.id,
                                  r.outlet,
                                  r.destination,
                                  r.executiveDecision,
                                  ...r.lines.map((l) => l.name),
                                ]
                                  .join(' ')
                                  .toLowerCase()
                                  .includes(search.trim().toLowerCase())),
                          )
                      : []
                  }
                />
              )}
              <section
                className="kitchen-metrics"
                data-staff-widgets=""
                aria-label="Kitchen ticket summary"
              >
                {[
                  {
                    title: 'Active tickets',
                    value: stationTickets.length,
                    detail: 'In the selected station scope',
                    icon: ClipboardList,
                    select: () => {
                      setStage('all');
                      setFocus('all');
                    },
                  },
                  {
                    title: 'New tickets',
                    value: stationTickets.filter(({ ticket }) => ticket.status === 'placed').length,
                    detail: 'Waiting for acceptance',
                    icon: Inbox,
                    select: () => {
                      setStage('placed');
                      setFocus('all');
                    },
                  },
                  ...stages.slice(1).map((s) => ({
                    title: s.title,
                    value: stationTickets.filter((t) => t.ticket.status === s.id).length,
                    detail: s.description,
                    icon: s.icon,
                    select: () => {
                      setStage(s.id);
                      setFocus('all');
                    },
                  })),
                ].map((metric, index) => (
                  <button
                    key={metric.title}
                    className="kitchen-metric"
                    disabled={!hasSnapshot}
                    aria-pressed={
                      !!hasSnapshot &&
                      [
                        focus === 'all' && stage === 'all',
                        focus === 'all' && stage === 'placed',
                        focus === 'all' && stage === 'accepted',
                        focus === 'all' && stage === 'preparing',
                      ][index]
                    }
                    onClick={() => {
                      setSearch('');
                      metric.select();
                    }}
                  >
                    <span>
                      {metric.title}
                      <metric.icon aria-hidden="true" />
                    </span>
                    <strong>{hasSnapshot ? metric.value : '—'}</strong>
                    <small>{metric.detail}</small>
                  </button>
                ))}
              </section>
              {oldCount > 0 && (
                <p className="kitchen-feedback is-warning">
                  <AlertTriangle aria-hidden="true" />
                  <span>
                    {oldCount} ticket{oldCount === 1 ? ' has' : 's have'} been open for at least 24
                    hours. Review these unresolved records; elapsed time is not a preparation
                    target.
                  </span>
                </p>
              )}
              <section className="kitchen-queue" aria-labelledby="kitchen-queue-title">
                <header>
                  <div>
                    <h2 id="kitchen-queue-title">Preparation queue</h2>
                    <p>
                      {hasSnapshot
                        ? `${stationTickets.length} active tickets · ${station === 'all' ? 'All stations' : stations.find(([id]) => id === station)?.[1]}`
                        : 'Waiting for a successful snapshot'}
                      {hasSnapshot &&
                        ` · Updated ${new Date(tickets.dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                    </p>
                  </div>
                  <div className="kitchen-view" role="group" aria-label="Ticket layout">
                    <button
                      className="kitchen-button"
                      aria-pressed={view === 'table'}
                      onClick={() => setView('table')}
                    >
                      <Table2 aria-hidden />
                      Table
                    </button>
                    <button
                      className="kitchen-button"
                      aria-pressed={view === 'board'}
                      onClick={() => setView('board')}
                    >
                      <Columns3 aria-hidden="true" />
                      Board
                    </button>
                    <button
                      className="kitchen-button"
                      aria-pressed={view === 'grid'}
                      onClick={() => setView('grid')}
                    >
                      <Grid2X2 aria-hidden="true" />
                      Grid
                    </button>
                  </div>
                </header>
                <div className="kitchen-toolbar">
                  <label className="kitchen-search">
                    <Search aria-hidden="true" />
                    <span className="kitchen-sr-only">Search kitchen tickets</span>
                    <input
                      type="search"
                      value={search}
                      placeholder="Ticket, Record ID, label, item or note…"
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </label>
                  <label>
                    <span className="kitchen-sr-only">Ticket stage</span>
                    <select
                      aria-label="Ticket stage"
                      value={stage}
                      onChange={(event) => setStage(event.target.value)}
                    >
                      <option value="all">All stages</option>

                      {stages.map((stage) => (
                        <option key={stage.id} value={stage.id}>
                          {stage.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <ArrowDownWideNarrow aria-hidden="true" />
                    <span className="kitchen-sr-only">Sort tickets</span>
                    <select
                      aria-label="Sort tickets"
                      value={sort}
                      onChange={(event) => setSort(event.target.value)}
                    >
                      <option value="oldest">Oldest first</option>
                      <option value="newest">Newest first</option>
                      <option value="number">Ticket A–Z</option>
                      <option value="number-desc">Ticket Z–A</option>
                      <option value="units">Fewest units</option>
                      <option value="units-desc">Most units</option>
                    </select>
                  </label>
                </div>
                <div className="kitchen-filters" role="group" aria-label="Ticket attention filters">
                  {[
                    ['all', 'All tickets', stageRows.length],
                    ['allergy', 'Allergy flagged', allergyCount],
                    ['printer', 'Print issues', printCount],
                    [
                      'older',
                      '30+ min',
                      stageRows.filter(({ ticket }) => (ageMinutes(ticket, now) ?? 0) >= 30).length,
                    ],
                  ].map(([id, label, count]) => (
                    <button
                      key={id}
                      className="kitchen-button"
                      aria-pressed={focus === id}
                      onClick={() => setFocus(id as Focus)}
                    >
                      {label}
                      <span>{hasSnapshot ? count : '—'}</span>
                    </button>
                  ))}
                  {(search || stage !== 'all' || focus !== 'all' || station !== pinned) && (
                    <button className="kitchen-button kitchen-clear" onClick={clearFilters}>
                      <X aria-hidden="true" />
                      Clear filters
                    </button>
                  )}
                </div>
                <p className="kitchen-result-count" role="status">
                  {hasSnapshot
                    ? `${matching.length} matching ticket${matching.length === 1 ? '' : 's'}${matching.length ? ` · Oldest ticket ${duration(Math.max(0, ...matching.map(({ ticket }) => ageMinutes(ticket, now) ?? 0)))}` : ''}`
                    : 'Ticket data unavailable'}{' '}
                  · Ready tickets leave the queue.
                </p>
                {hasSnapshot && !matching.length ? (
                  <div className="kitchen-empty">
                    <ChefHat aria-hidden="true" />
                    <h3>
                      {stationTickets.length
                        ? 'No tickets match these filters'
                        : 'Kitchen queue is clear'}
                    </h3>
                    <p>
                      {stationTickets.length
                        ? 'Try a different station, stage or search.'
                        : 'New released orders will appear here automatically.'}
                    </p>
                    {stationTickets.length > 0 && (
                      <button className="kitchen-button" onClick={clearFilters}>
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : hasSnapshot && view === 'table' ? (
                  <Register
                    key={JSON.stringify([
                      account,
                      outletId,
                      station,
                      kitchen,
                      stage,
                      focus,
                      search,
                      sort,
                    ])}
                    rows={matching}
                    sort={sort}
                    setSort={setSort}
                    now={now}
                    busy={busy}
                    advance={canAdvance}
                    online={online}
                    submitPrint={(batch) => {
                      setNotice('');
                      showProgress('');
                      bulk.reset();
                      action.reset();
                      submitPrint(batch);
                    }}
                    submitBatch={(batch) => {
                      setNotice('');
                      action.reset();
                      bulk.submit(batch);
                    }}
                    run={run}
                    print={printEntry}
                    details={(entry) => (
                      <>
                        {action.error && !prompt && (
                          <p role="alert">
                            {action.error.message.includes('403')
                              ? 'Update refused. Check your kitchen access and station, then refresh before retrying.'
                              : action.error.message}
                          </p>
                        )}
                        {notice && <p role="status">{notice}</p>}
                        {entry.items.length !== entry.ticket.items.length && (
                          <p className="kitchen-feedback is-warning">
                            Showing all authorized lines. Ticket actions affect the whole order.
                          </p>
                        )}
                        {details({ ...entry, items: entry.ticket.items })}
                      </>
                    )}
                    kitchenFor={(i) => kitchenFor(i)?.name ?? ''}
                  />
                ) : (
                  hasSnapshot && (
                    <div className={`kitchen-board is-${view}`}>
                      {(view === 'board'
                        ? stages
                        : [
                            {
                              id: 'all',
                              title: 'All tickets',
                              description: '',
                              icon: ClipboardList,
                            },
                          ]
                      )
                        .filter((lane) => stage === 'all' || view === 'grid' || lane.id === stage)
                        .map((lane) => {
                          const entries = matching.filter(
                            ({ ticket }) => lane.id === 'all' || ticket.status === lane.id,
                          );
                          return (
                            <section
                              className={`kitchen-lane is-${lane.id}`}
                              key={lane.id}
                              aria-label={lane.title}
                            >
                              <header>
                                <div>
                                  <lane.icon aria-hidden="true" />
                                  <h3>{lane.title}</h3>
                                  <strong>{entries.length}</strong>
                                </div>
                                {view === 'board' && <p>{lane.description}</p>}
                              </header>
                              <div className="kitchen-lane-tickets">
                                {entries
                                  .slice(0, limit)
                                  .map(({ ticket, items }) => details({ ticket, items }))}
                                {entries.length > limit && (
                                  <button
                                    className="kitchen-button kitchen-load-more"
                                    onClick={() => setLimit(limit + 12)}
                                  >
                                    Show {Math.min(12, entries.length - limit)} more{' '}
                                    {lane.id === 'all' ? 'tickets' : lane.title.toLowerCase()} (
                                    {entries.length - limit} remaining)
                                  </button>
                                )}
                                {!entries.length && view === 'board' && (
                                  <p className="kitchen-lane-empty">
                                    No {lane.title.toLowerCase()}
                                  </p>
                                )}
                              </div>
                            </section>
                          );
                        })}
                    </div>
                  )
                )}
                {hasSnapshot && outstanding.size > 0 && (
                  <details className="desk-prep">
                    <summary>
                      <ChefHat size={18} /> Prep totals{' '}
                      <span>
                        {Array.from(outstanding.values()).reduce((a, b) => a + b, 0)} units
                        remaining
                      </span>
                    </summary>
                    <p>
                      Across matching tickets. Check each ticket for allergies, options and notes.
                    </p>
                    <ul>
                      {Array.from(outstanding)
                        .sort((a, b) => b[1] - a[1])
                        .map(([name, quantity]) => (
                          <li key={name}>
                            <strong>{quantity}×</strong> {name}
                          </li>
                        ))}
                    </ul>
                  </details>
                )}
                {selected && hasSnapshot && (
                  <Production
                    entries={matching}
                    now={now}
                    outlet={selected.nameI18n.en || outletId}
                    stale={!online || tickets.isError}
                  />
                )}
              </section>
            </>
          )}
          {reprint && (
            <KitchenActionDialog
              prompt={{
                title: 'Reprint kitchen tickets',
                description:
                  reprint.batch.rows.map(({ ticket }) => '#' + ticket.number).join(', ') +
                  ' · Enter a reason of 5–200 characters for the kitchen copy.',
                reason: true,
                minLength: 5,
                maxLength: 200,
                confirm: 'Confirm reprint',
              }}
              close={() => {
                setReprint(null);
                batchPrinter.reset();
              }}
              busy={busy}
              submitting={batchPrinter.isPending}
              invalid={
                reprint.site !== outletId ||
                reprint.operator !== account ||
                reprint.batch.rows.some(
                  ({ ticket }) =>
                    !tickets.data?.some(
                      (t) =>
                        t.id === ticket.id &&
                        t.revision === ticket.revision &&
                        t.route?.printState === ticket.route?.printState,
                    ),
                )
              }
              run={(reason) => batchPrinter.mutateAsync({ ...reprint.batch, reason })}
            />
          )}
          {prompt && (
            <KitchenActionDialog
              prompt={prompt}
              close={() => {
                setPrompt(null);
                action.reset();
              }}
              busy={busy}
              submitting={action.isPending}
              invalid={
                !selected ||
                Boolean(
                  prompt.ticketId && !tickets.data?.some((ticket) => ticket.id === prompt.ticketId),
                )
              }
              run={(reason) =>
                action.mutateAsync({
                  path: prompt.path,
                  method: prompt.method,
                  body: prompt.reason ? { reason } : prompt.body,
                })
              }
            />
          )}
        </>
      )}
    </main>
  );
}
function readQueue(key: string): OfflineOperation[] {
  return parseOfflineQueue((pos ? vault : localStorage).getItem(key));
}
function writeQueue(key: string, queue: OfflineOperation[]) {
  (pos ? vault : localStorage).setItem(key, serializeOfflineQueue(queue));
}
const flushing = new Map<string, Promise<number>>();
function flushQueue(key: string, account: string): Promise<number> {
  const inFlight = flushing.get(key);
  if (inFlight) return inFlight;
  const promise = (async () => {
    if (!navigator.onLine) return readQueue(key).length;
    await replayOfflineQueue(readQueue(key), async (operation) => {
      if (currentUser()?.id !== account) throw new Error('Staff account changed');
      await api(operation.path, {
        method: operation.method,
        body: operation.body ? JSON.stringify(operation.body) : undefined,
      });
      // Re-read after each network operation so concurrent additions survive.
      writeQueue(
        key,
        readQueue(key).filter((item) => item.id !== operation.id),
      );
    });
    return readQueue(key).length;
  })().finally(() => {
    flushing.delete(key);
  });
  flushing.set(key, promise);
  return promise;
}
