import { useWorkspaceScope, validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { connectStaffRealtime } from '../lib/realtime.js';

export const Route = createFileRoute('/runner')({
  validateSearch: validateWorkspaceSearch,
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: RunnerPage,
});

interface Outlet {
  propertyId: string;
  id: string;
  nameI18n: Record<string, string>;
}
interface RunnerTicket {
  id: string;
  number: string;
  status: string;
  readyAt: string | null;
  claimedByStaff: string | null;
  routeRank: number;
  routeGroup: string;
  recommendedRunnerId: string;
  recommendedForCurrentRunner: boolean;
  roomId: string | null;
  tableId: string | null;
  room: {
    number: string;
    floor: string | null;
    wing: string | null;
    section: string | null;
    directions: string | null;
    mapUrl: string | null;
  } | null;
  table: {
    label: string;
    section: string | null;
    directions: string | null;
    mapUrl: string | null;
  } | null;
  items: Array<{
    id: string;
    quantity: number;
    outletMenuItemId: string;
    status: string;
    menuItemSnapshot: { name?: string; allergenTags?: string[] };
  }>;
  deliveryProof: {
    id: string;
    status: 'pending' | 'confirmed';
  } | null;
}
interface ReplacementItem {
  id: string;
  name: string;
  allergenTags: string[];
}
interface ServiceRequest {
  id: string;
  type: 'waiter' | 'bill' | 'housekeeping' | 'towels' | 'concierge' | 'spa';
  status: 'open' | 'claimed' | 'completed';
  locationLabel: string;
  assignedSection: string | null;
  assignedStaffId: string | null;
  details: string | null;
  quantity: number | null;
  requestedFor: string | null;
  createdAt: string;
}

const serviceRequestLabels: Record<ServiceRequest['type'], string> = {
  waiter: 'Team member requested',
  bill: 'Bill requested',
  housekeeping: 'Housekeeping requested',
  towels: 'Fresh towels requested',
  concierge: 'Concierge request',
  spa: 'Spa appointment request',
};

function RunnerPage() {
  const requestedOutlet = Route.useSearch().outletId;
  const navigate = Route.useNavigate();
  const client = useQueryClient();
  const user = currentUser();
  const [outletId, setOutletId] = useState('');
  const [substitutes, setSubstitutes] = useState<Record<string, string>>({});
  const [proofState, setProofState] = useState<Record<string, string>>({});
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
  const scopeOutlet = outlets.data?.find((outlet) => outlet.id === outletId);
  useWorkspaceScope({
    propertyId: scopeOutlet?.propertyId,
    outletId: scopeOutlet?.id,
    outletName: scopeOutlet?.nameI18n.en,
  });
  const queue = useQuery({
    queryKey: ['runner', outletId],
    queryFn: () => api<RunnerTicket[]>(`/api/v1/staff/outlet/${outletId}/ready-queue`),
    enabled: Boolean(outletId),
    refetchInterval: 15_000,
  });
  const serviceRequests = useQuery({
    queryKey: ['service-requests', outletId],
    queryFn: () => api<ServiceRequest[]>(`/api/v1/staff/service-requests?outletId=${outletId}`),
    enabled: Boolean(outletId),
    refetchInterval: 15_000,
  });
  const replacements = useQuery({
    queryKey: ['replacement-items', outletId],
    queryFn: () => api<ReplacementItem[]>(`/api/v1/staff/outlet/${outletId}/replacement-items`),
    enabled: Boolean(outletId),
  });
  useEffect(() => {
    if (!outletId) return;
    const socket = connectStaffRealtime();
    socket.emit('join', { room: `runner:${outletId}` });
    const refresh = () => void client.invalidateQueries({ queryKey: ['runner', outletId] });
    const refreshServices = () =>
      void client.invalidateQueries({ queryKey: ['service-requests', outletId] });
    socket.on('ticket.ready', refresh);
    socket.on('ticket.claimed', refresh);
    socket.on('ticket.revoked', refresh);
    socket.on('service.request', refreshServices);
    socket.on('service.claimed', refreshServices);
    socket.on('service.completed', refreshServices);
    socket.on('connect', refresh);
    return () => {
      socket.disconnect();
    };
  }, [client, outletId]);
  const action = useMutation({
    mutationFn: (operation: string | { path: string; body?: unknown }) => {
      const path = typeof operation === 'string' ? operation : operation.path;
      const body = typeof operation === 'string' ? undefined : operation.body;
      return api(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['runner', outletId] }),
        client.invalidateQueries({ queryKey: ['service-requests', outletId] }),
      ]);
    },
  });

  async function uploadProof(ticket: RunnerTicket, file: File) {
    setProofState((value) => ({ ...value, [ticket.id]: 'Preparing secure upload…' }));
    try {
      const upload = await api<{
        proofId: string;
        uploadUrl: string;
        requiredHeaders: Record<string, string>;
      }>(`/api/v1/staff/orders/${ticket.id}/delivery-proof/upload`, {
        method: 'POST',
        body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
      });
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: upload.requiredHeaders,
        body: file,
      });
      if (!response.ok) throw new Error(`Photo upload failed (${response.status})`);
      await api(`/api/v1/staff/orders/${ticket.id}/delivery-proof/confirm`, {
        method: 'POST',
        body: JSON.stringify({ proofId: upload.proofId }),
      });
      setProofState((value) => ({ ...value, [ticket.id]: 'Delivery photo confirmed' }));
      await client.invalidateQueries({ queryKey: ['runner', outletId] });
    } catch (error) {
      setProofState((value) => ({
        ...value,
        [ticket.id]: error instanceof Error ? error.message : 'Photo upload failed',
      }));
    }
  }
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
      </div>
      {action.error ? <p className="form-error">{action.error.message}</p> : null}
      <section className="staff-panel service-request-panel">
        <div className="panel-heading">
          <div>
            <span className="staff-eyebrow">Section calls</span>
            <h2>Guest requests</h2>
          </div>
          <span>{serviceRequests.data?.length ?? 0} open</span>
        </div>
        <div className="service-request-list">
          {(serviceRequests.data ?? []).map((request) => {
            const mine = request.assignedStaffId === user?.id;
            return (
              <article key={request.id}>
                <div>
                  <strong>{serviceRequestLabels[request.type]}</strong>
                  <span>
                    {request.locationLabel}
                    {request.assignedSection ? ` · ${request.assignedSection}` : ''}
                  </span>
                  {request.quantity ? <span>Quantity: {request.quantity}</span> : null}
                  {request.details ? <span>{request.details}</span> : null}
                  {request.requestedFor ? (
                    <span>Preferred: {new Date(request.requestedFor).toLocaleString()}</span>
                  ) : null}
                </div>
                {request.status === 'open' ? (
                  <button
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate(`/api/v1/staff/service-requests/${request.id}/claim`)
                    }
                  >
                    Claim
                  </button>
                ) : mine ? (
                  <button
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate(`/api/v1/staff/service-requests/${request.id}/complete`)
                    }
                  >
                    Complete
                  </button>
                ) : (
                  <span>Claimed</span>
                )}
              </article>
            );
          })}
          {!serviceRequests.isLoading && !serviceRequests.data?.length ? (
            <p className="panel-empty">No guest requests waiting.</p>
          ) : null}
        </div>
      </section>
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
                  {ticket.room
                    ? `Room ${ticket.room.number}`
                    : ticket.table
                      ? `Table ${ticket.table.label}`
                      : 'Outlet pickup'}
                </strong>
              </header>
              <p className="route-recommendation">
                Route stop {ticket.routeRank}
                {ticket.recommendedForCurrentRunner
                  ? ' · recommended for you'
                  : ' · balanced to another runner'}
              </p>
              {ticket.room || ticket.table ? (
                <section className="delivery-directions">
                  <strong>
                    {ticket.room
                      ? [
                          ticket.room.floor ? `Floor ${ticket.room.floor}` : null,
                          ticket.room.wing,
                          ticket.room.section,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : (ticket.table?.section ?? 'Dining room')}
                  </strong>
                  {(ticket.room ?? ticket.table)?.directions ? (
                    <p>{(ticket.room ?? ticket.table)?.directions}</p>
                  ) : null}
                  {(ticket.room ?? ticket.table)?.mapUrl ? (
                    <a
                      href={(ticket.room ?? ticket.table)!.mapUrl!}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open property map
                    </a>
                  ) : null}
                </section>
              ) : null}
              <ul>
                {ticket.items.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'} · {item.status}
                    </span>
                    {item.menuItemSnapshot.allergenTags?.length ? (
                      <em>Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}</em>
                    ) : null}
                    {mine && !['missing', 'substituted', 'void'].includes(item.status) ? (
                      <div className="delivery-exception-actions">
                        <button
                          disabled={action.isPending}
                          onClick={() => {
                            const reason = window.prompt('Why is this item missing?');
                            if (reason?.trim()) {
                              action.mutate({
                                path: `/api/v1/staff/orders/${ticket.id}/delivery-exception`,
                                body: {
                                  itemId: item.id,
                                  type: 'missing',
                                  reason,
                                  substituteOutletMenuItemId: null,
                                  allergenAcknowledgements: [],
                                },
                              });
                            }
                          }}
                        >
                          Mark missing
                        </button>
                        <select
                          aria-label={`Replacement for ${item.menuItemSnapshot.name ?? 'item'}`}
                          value={substitutes[item.id] ?? ''}
                          onChange={(event) =>
                            setSubstitutes((value) => ({ ...value, [item.id]: event.target.value }))
                          }
                        >
                          <option value="">Replacement…</option>
                          {(replacements.data ?? [])
                            .filter((candidate) => candidate.id !== item.outletMenuItemId)
                            .map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.name}
                                {candidate.allergenTags.length
                                  ? ` (allergens: ${candidate.allergenTags.join(', ')})`
                                  : ''}
                              </option>
                            ))}
                        </select>
                        <button
                          disabled={action.isPending || !substitutes[item.id]}
                          onClick={() => {
                            const replacement = replacements.data?.find(
                              (candidate) => candidate.id === substitutes[item.id],
                            );
                            if (
                              replacement?.allergenTags.length &&
                              !window.confirm(
                                `Confirm the guest explicitly accepted these replacement allergens: ${replacement.allergenTags.join(', ')}`,
                              )
                            ) {
                              return;
                            }
                            const reason = window.prompt('Record guest agreement or reason');
                            if (reason?.trim()) {
                              action.mutate({
                                path: `/api/v1/staff/orders/${ticket.id}/delivery-exception`,
                                body: {
                                  itemId: item.id,
                                  type: 'substituted',
                                  reason,
                                  substituteOutletMenuItemId: substitutes[item.id],
                                  allergenAcknowledgements: replacement?.allergenTags ?? [],
                                },
                              });
                            }
                          }}
                        >
                          Mark substituted
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {mine && ['ready', 'partial_void', 'out_for_delivery'].includes(ticket.status) ? (
                <div className="delivery-proof-control">
                  <label>
                    {ticket.deliveryProof?.status === 'confirmed'
                      ? 'Delivery photo confirmed'
                      : 'Optional delivery photo'}
                    {ticket.deliveryProof?.status !== 'confirmed' ? (
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) void uploadProof(ticket, file);
                          event.currentTarget.value = '';
                        }}
                      />
                    ) : null}
                  </label>
                  {proofState[ticket.id] ? <small>{proofState[ticket.id]}</small> : null}
                </div>
              ) : null}
              <footer>
                {!ticket.claimedByStaff ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate(`/api/v1/staff/orders/${ticket.id}/claim`)}
                  >
                    {ticket.recommendedForCurrentRunner ? 'Claim next stop' : 'Claim'}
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
                ) : mine && ticket.status === 'partial_void' ? (
                  <button
                    disabled={action.isPending}
                    onClick={() => action.mutate(`/api/v1/staff/orders/${ticket.id}/out`)}
                  >
                    Resume delivery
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
