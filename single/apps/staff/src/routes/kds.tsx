import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';

export const Route = createFileRoute('/kds')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: KdsPage,
});

interface Outlet {
  id: string;
  nameI18n: Record<string, string>;
  isAcceptingOrders: boolean;
  pausedReason: string | null;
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
  outletMenuItem: { availability86s: Array<{ id: string; reason: string | null }> };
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
}

function KdsPage() {
  const client = useQueryClient();
  const [outletId, setOutletId] = useState('');
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (!outletId && outlets.data?.[0]) setOutletId(outlets.data[0].id);
  }, [outletId, outlets.data]);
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
    socket.on('connect', refresh);
    return () => {
      socket.disconnect();
    };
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
    }) => api(path, { method, body: body ? JSON.stringify(body) : undefined }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['kds', outletId] }),
        client.invalidateQueries({ queryKey: ['staff-outlets'] }),
      ]);
    },
  });
  const selected = outlets.data?.find((outlet) => outlet.id === outletId);
  const canPause = currentUser()?.roles.some((role) =>
    ['manager', 'property_admin', 'group_admin'].includes(role.role),
  );
  const sorted = useMemo(() => tickets.data ?? [], [tickets.data]);

  return (
    <main className="staff-page ops-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Kitchen display</span>
          <h1>Live tickets</h1>
          <p>New tickets alert here and re-sync every 15 seconds.</p>
        </div>
        <span className={`connection-chip ${tickets.isFetching ? 'is-syncing' : ''}`}>
          {tickets.isFetching ? 'Syncing' : 'Live'}
        </span>
      </header>
      <div className="scope-bar">
        <label>
          Outlet
          <select value={outletId} onChange={(event) => setOutletId(event.target.value)}>
            {(outlets.data ?? []).map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0]}
              </option>
            ))}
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
              <span>{item.status}</span>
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
      </footer>
    </article>
  );
}
