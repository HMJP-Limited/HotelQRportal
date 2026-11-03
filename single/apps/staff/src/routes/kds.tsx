import { useWorkspaceScope, validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';
import {
  parseOfflineQueue,
  replayOfflineQueue,
  serializeOfflineQueue,
} from '../lib/offline-queue.js';
import type { OfflineOperation } from '../lib/offline-queue.js';
import { createRequestId } from '../lib/request-id.js';

export const Route = createFileRoute('/kds')({
  validateSearch: validateWorkspaceSearch,
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: KdsPage,
});

interface Outlet {
  propertyId: string;
  id: string;
  nameI18n: Record<string, string>;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
  daypartOverride: string | null;
  daypartOverrideUntil: string | null;
}
interface TicketItem {
  id: string;
  outletMenuItemId: string;
  quantity: number;
  status: string;
  menuItemSnapshot: {
    name?: string;
    allergenTags?: string[];
    modifiers?: Array<{ optionId: string }>;
    allergenAcknowledgements?: string[];
  };
  outletMenuItem: {
    availability86s: Array<{ id: string; reason: string | null }>;
    kitchenStation: KitchenStation;
  };
}
interface Ticket {
  id: string;
  number: string;
  status: string;
  revision: number;
  placedAt: string;
  scheduledFor: string | null;
  deliveryEtaSeconds: number | null;
  notes: string | null;
  items: TicketItem[];
  printJob: {
    status: 'pending' | 'printing' | 'failed' | 'printed' | 'dlq';
    attempts: number;
    lastError: string | null;
    printedAt: string | null;
  } | null;
}
interface AllergyMessage {
  id: string;
  orderId: string;
  senderType: 'guest' | 'kitchen';
  senderName: string;
  body: string;
  createdAt: string;
}
type KitchenStation = 'general' | 'hot' | 'cold' | 'bar' | 'pastry';
const queueKey = 'hotelqr.kds.offline-actions.v1';

function KdsPage() {
  const requestedOutlet = Route.useSearch().outletId;
  const navigate = Route.useNavigate();
  const client = useQueryClient();
  const [outletId, setOutletId] = useState('');
  const [station, setStation] = useState<'all' | KitchenStation>('all');
  const [queuedCount, setQueuedCount] = useState(0);
  const [overrideDaypart, setOverrideDaypart] = useState('dinner');
  const [realtimeConnected, setRealtimeConnected] = useState(false);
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
  const tickets = useQuery({
    queryKey: ['kds', outletId],
    queryFn: () => api<Ticket[]>(`/api/v1/staff/outlet/${outletId}/kds`),
    enabled: Boolean(outletId),
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!outletId) return;
    const socket = connectStaffRealtime();
    socket.emit('join', { room: `kitchen:${outletId}` });
    const refresh = () => void client.invalidateQueries({ queryKey: ['kds', outletId] });
    socket.on('order.new', refresh);
    socket.on('order.updated', refresh);
    socket.on('order.cancelled', refresh);
    socket.on('allergy.message', (message: AllergyMessage) => {
      void client.invalidateQueries({ queryKey: ['allergy-chat', message.orderId] });
    });
    socket.on('connect', () => {
      setRealtimeConnected(true);
      refresh();
    });
    socket.on('disconnect', () => setRealtimeConnected(false));
    return () => {
      socket.disconnect();
    };
  }, [client, outletId]);
  useEffect(() => {
    setQueuedCount(readQueue().length);
    const flush = () => void flushQueue(client, outletId, setQueuedCount);
    window.addEventListener('online', flush);
    if (navigator.onLine) flush();
    return () => window.removeEventListener('online', flush);
  }, [client, outletId]);

  const action = useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body,
    }: {
      path: string;
      method?: string;
      body?: unknown;
    }) => {
      const enqueue = () => {
        const queue = readQueue();
        queue.push({
          id: createRequestId(),
          path,
          method,
          body,
          queuedAt: new Date().toISOString(),
        });
        writeQueue(queue);
        setQueuedCount(queue.length);
        return { queued: true };
      };
      if (!navigator.onLine) return Promise.resolve(enqueue());
      return api(path, { method, body: body ? JSON.stringify(body) : undefined }).catch((error) => {
        if (error instanceof ApiError && navigator.onLine) throw error;
        return enqueue();
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['kds', outletId] }),
        client.invalidateQueries({ queryKey: ['staff-outlets'] }),
      ]);
    },
  });
  const selected = outlets.data?.find((outlet) => outlet.id === outletId);
  useWorkspaceScope({
    propertyId: selected?.propertyId,
    outletId: selected?.id,
    outletName: selected?.nameI18n.en,
  });
  const canPause = currentUser()?.roles.some((role) =>
    ['manager', 'property_admin', 'group_admin'].includes(role.role),
  );
  const sorted = useMemo(
    () =>
      (tickets.data ?? [])
        .map((ticket) => ({
          ...ticket,
          items:
            station === 'all'
              ? ticket.items
              : ticket.items.filter((item) => item.outletMenuItem.kitchenStation === station),
        }))
        .filter((ticket) => ticket.items.length > 0),
    [station, tickets.data],
  );

  return (
    <main className="staff-page ops-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Kitchen display</span>
          <h1>Live tickets</h1>
          <p>New tickets alert here and re-sync every 15 seconds.</p>
        </div>
        <span className={`connection-chip ${tickets.isFetching ? 'is-syncing' : ''}`}>
          {queuedCount
            ? `${queuedCount} queued offline`
            : !realtimeConnected
              ? 'Reconnecting'
              : tickets.isFetching
                ? 'Syncing'
                : 'Live'}
        </span>
      </header>
      <div className="scope-bar">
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
                {outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Station
          <select
            value={station}
            onChange={(event) => setStation(event.target.value as 'all' | KitchenStation)}
          >
            <option value="all">All stations</option>
            <option value="general">General</option>
            <option value="hot">Hot kitchen</option>
            <option value="cold">Cold kitchen</option>
            <option value="bar">Bar</option>
            <option value="pastry">Pastry</option>
          </select>
        </label>
        {selected ? (
          <strong>
            {selected.isAcceptingOrders ? 'Accepting orders' : `Paused: ${selected.pausedReason}`}
          </strong>
        ) : null}
        {selected && canPause ? (
          <button
            disabled={action.isPending}
            onClick={() => {
              if (selected.isAcceptingOrders) {
                const reason = window.prompt('Guest-facing pause reason');
                if (reason?.trim()) {
                  action.mutate({
                    path: `/api/v1/staff/outlet/${outletId}/pause`,
                    body: { reason },
                  });
                }
              } else {
                action.mutate({
                  path: `/api/v1/staff/outlet/${outletId}/pause`,
                  method: 'DELETE',
                });
              }
            }}
          >
            {selected.isAcceptingOrders ? 'Pause outlet' : 'Resume outlet'}
          </button>
        ) : null}
        {selected && canPause ? (
          <div className="daypart-override-controls">
            <select
              aria-label="Daypart override"
              value={overrideDaypart}
              onChange={(event) => setOverrideDaypart(event.target.value)}
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
              <option value="late_night">Late night</option>
              <option value="all_day">All day</option>
            </select>
            <button
              disabled={action.isPending}
              onClick={() =>
                action.mutate({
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
            {selected.daypartOverride ? (
              <button
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({
                    path: `/api/v1/staff/outlet/${outletId}/daypart-override`,
                    method: 'DELETE',
                  })
                }
              >
                Clear {selected.daypartOverride}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {action.error ? <p className="form-error">{action.error.message}</p> : null}
      <section className="ticket-grid" aria-live="polite">
        {sorted.map((ticket) => (
          <TicketCard
            key={ticket.id}
            ticket={ticket}
            busy={action.isPending}
            run={(path, method, body) => action.mutate({ path, method, body })}
          />
        ))}
        {!tickets.isLoading && sorted.length === 0 ? (
          <p className="panel-empty">No active kitchen tickets.</p>
        ) : null}
      </section>
    </main>
  );
}

function TicketCard({
  ticket,
  busy,
  run,
}: {
  ticket: Ticket;
  busy: boolean;
  run: (path: string, method?: string, body?: unknown) => void;
}) {
  const age = Math.max(0, Math.floor((Date.now() - new Date(ticket.placedAt).getTime()) / 60_000));
  const advance =
    ticket.status === 'placed' ? 'accept' : ticket.status === 'accepted' ? 'preparing' : 'ready';
  return (
    <article className={`ticket ticket--${ticket.status}`}>
      <header>
        <div>
          <span>#{ticket.number}</span>
          <h2>{ticket.status.replaceAll('_', ' ')}</h2>
        </div>
        <strong>{age} min</strong>
      </header>
      {ticket.scheduledFor ? (
        <p className="instruction-flag">
          Scheduled for {new Date(ticket.scheduledFor).toLocaleString()}
        </p>
      ) : null}
      <ul>
        {ticket.items.map((item) => (
          <li
            key={item.id}
            className={(item.menuItemSnapshot.allergenTags?.length ?? 0) > 0 ? 'has-allergen' : ''}
          >
            <div>
              <strong>
                {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'}
              </strong>
              <span>
                {item.outletMenuItem.kitchenStation} · {item.status}
              </span>
            </div>
            {item.menuItemSnapshot.allergenTags?.length ? (
              <p className="allergen-flag">
                Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}
              </p>
            ) : null}
            {ticket.status !== 'placed' ? (
              <div className="item-actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(`/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`, 'PATCH', {
                      status: 'preparing',
                    })
                  }
                >
                  Preparing
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(`/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`, 'PATCH', {
                      status: 'done',
                    })
                  }
                >
                  Done
                </button>
              </div>
            ) : null}
            <div className="item-actions">
              {item.outletMenuItem.availability86s.length ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(`/api/v1/staff/outlet-menu/${item.outletMenuItemId}/86`, 'DELETE')
                  }
                >
                  Re-enable item
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() => {
                    const reason = window.prompt('Why is this item unavailable?');
                    if (reason?.trim()) {
                      run(`/api/v1/staff/outlet-menu/${item.outletMenuItemId}/86`, 'POST', {
                        reason,
                      });
                    }
                  }}
                >
                  86 item
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {ticket.notes ? (
        <p className="instruction-flag">Special instruction: {ticket.notes}</p>
      ) : null}
      {ticket.printJob ? (
        <p className={ticket.printJob.status === 'printed' ? 'status-note' : 'instruction-flag'}>
          Thermal printer: {ticket.printJob.status.replaceAll('_', ' ')}
          {ticket.printJob.lastError ? ` — ${ticket.printJob.lastError}` : ''}
        </p>
      ) : null}
      <KitchenAllergyChat orderId={ticket.id} />
      <footer>
        {advance === 'accept' ? (
          <button disabled={busy} onClick={() => run(`/api/v1/staff/orders/${ticket.id}/accept`)}>
            Accept ticket
          </button>
        ) : (
          <button
            disabled={busy}
            onClick={() =>
              run(`/api/v1/staff/orders/${ticket.id}/status`, 'PATCH', { status: advance })
            }
          >
            Mark {advance}
          </button>
        )}
        {ticket.status === 'placed' ? (
          <button
            className="reject-button"
            disabled={busy}
            onClick={() => {
              const reason = window.prompt('Why can this order not be fulfilled?');
              if (reason?.trim())
                run(`/api/v1/staff/orders/${ticket.id}/reject`, 'POST', { reason });
            }}
          >
            Reject
          </button>
        ) : null}
        {ticket.printJob && ['failed', 'dlq'].includes(ticket.printJob.status) ? (
          <button
            disabled={busy}
            onClick={() => run(`/api/v1/staff/orders/${ticket.id}/print/retry`)}
          >
            Retry thermal print
          </button>
        ) : null}
        <button type="button" className="secondary" onClick={() => window.print()}>
          Browser print fallback
        </button>
      </footer>
    </article>
  );
}

function KitchenAllergyChat({ orderId }: { orderId: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const messages = useQuery({
    queryKey: ['allergy-chat', orderId],
    queryFn: () => api<AllergyMessage[]>(`/api/v1/staff/orders/${orderId}/allergy-chat`),
    enabled: open,
  });
  const send = useMutation({
    mutationFn: () =>
      api<AllergyMessage>(`/api/v1/staff/orders/${orderId}/allergy-chat`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: async () => {
      setBody('');
      await client.invalidateQueries({ queryKey: ['allergy-chat', orderId] });
    },
  });
  return (
    <details
      className="kitchen-allergy-chat"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        Allergy clarification
        {messages.data?.length ? ` (${messages.data.length})` : ''}
      </summary>
      <div className="kitchen-allergy-chat__messages">
        {(messages.data ?? []).map((message) => (
          <p key={message.id}>
            <strong>{message.senderName}</strong>
            <span>{message.body}</span>
          </p>
        ))}
        {!messages.isLoading && !messages.data?.length ? <small>No messages yet.</small> : null}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (body.trim()) send.mutate();
        }}
      >
        <label>
          Reply to guest
          <textarea
            required
            maxLength={1000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <button disabled={send.isPending} type="submit">
          {send.isPending ? 'Sending…' : 'Send reply'}
        </button>
        {send.error ? <small className="form-error">{send.error.message}</small> : null}
      </form>
    </details>
  );
}

function readQueue(): OfflineOperation[] {
  return parseOfflineQueue(localStorage.getItem(queueKey));
}

function writeQueue(queue: OfflineOperation[]) {
  localStorage.setItem(queueKey, serializeOfflineQueue(queue));
}

async function flushQueue(
  client: ReturnType<typeof useQueryClient>,
  outletId: string,
  setQueuedCount: (count: number) => void,
) {
  if (!navigator.onLine) return;
  const queue = readQueue();
  const { remaining } = await replayOfflineQueue(queue, async (operation) => {
    await api(operation.path, {
      method: operation.method,
      body: operation.body ? JSON.stringify(operation.body) : undefined,
    });
  });
  writeQueue(remaining);
  setQueuedCount(remaining.length);
  if (outletId && remaining.length === 0) {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['kds', outletId] }),
      client.invalidateQueries({ queryKey: ['staff-outlets'] }),
    ]);
  }
}
