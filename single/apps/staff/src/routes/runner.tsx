import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';

export const Route = createFileRoute('/runner')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: RunnerPage,
});

interface Outlet {
  id: string;
  nameI18n: Record<string, string>;
}
interface RunnerTicket {
  id: string;
  number: string;
  status: string;
  readyAt: string | null;
  claimedByStaff: string | null;
  roomId: string | null;
  tableId: string | null;
  items: Array<{
    id: string;
    quantity: number;
    menuItemSnapshot: { name?: string; allergenTags?: string[] };
  }>;
}

function RunnerPage() {
  const client = useQueryClient();
  const user = currentUser();
  const [outletId, setOutletId] = useState('');
  const outlets = useQuery({
    queryKey: ['staff-outlets'],
    queryFn: () => api<Outlet[]>('/api/v1/staff/outlets'),
  });
  useEffect(() => {
    if (!outletId && outlets.data?.[0]) setOutletId(outlets.data[0].id);
  }, [outletId, outlets.data]);
  const queue = useQuery({
    queryKey: ['runner', outletId],
    queryFn: () => api<RunnerTicket[]>(`/api/v1/staff/outlet/${outletId}/ready-queue`),
    enabled: Boolean(outletId),
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!outletId) return;
    const socket = connectStaffRealtime();
    socket.emit('join', { room: `runner:${outletId}` });
    const refresh = () => void client.invalidateQueries({ queryKey: ['runner', outletId] });
    socket.on('ticket.ready', refresh);
    socket.on('ticket.claimed', refresh);
    socket.on('ticket.revoked', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.disconnect();
    };
  }, [client, outletId]);
  const action = useMutation({
    mutationFn: (path: string) => api(path, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['runner', outletId] }),
  });
  return (
    <main className="staff-page ops-page runner-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Runner</span>
          <h1>Delivery queue</h1>
          <p>Claim once, then update the guest as you move.</p>
        </div>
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
      </div>
      {action.error ? <p className="form-error">{action.error.message}</p> : null}
      <section className="runner-list">
        {(queue.data ?? []).map((ticket) => {
          const mine = ticket.claimedByStaff === user?.id;
          return (
            <article className="runner-ticket" key={ticket.id}>
              <header>
                <div>
                  <span>#{ticket.number}</span>
                  <h2>{ticket.status.replaceAll('_', ' ')}</h2>
                </div>
                <strong>
                  {ticket.roomId ? 'Room order' : ticket.tableId ? 'Table order' : 'Outlet pickup'}
                </strong>
              </header>
              <ul>
                {ticket.items.map((item) => (
                  <li key={item.id}>
                    {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'}
                    {item.menuItemSnapshot.allergenTags?.length ? (
                      <em>Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}</em>
                    ) : null}
                  </li>
                ))}
              </ul>
              <footer>
                {!ticket.claimedByStaff ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate(`/api/v1/staff/orders/${ticket.id}/claim`)}
                  >
                    Claim
                  </button>
                ) : mine && ticket.status === 'ready' ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate(`/api/v1/staff/orders/${ticket.id}/out`)}
                  >
                    On the way
                  </button>
                ) : mine && ticket.status === 'out_for_delivery' ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate(`/api/v1/staff/orders/${ticket.id}/delivered`)}
                  >
                    Delivered
                  </button>
                ) : (
                  <span>Claimed by another runner</span>
                )}
              </footer>
            </article>
          );
        })}
        {!queue.isLoading && !queue.data?.length ? (
          <p className="panel-empty">No tickets ready for delivery.</p>
        ) : null}
      </section>
    </main>
  );
}
