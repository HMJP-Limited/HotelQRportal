import { Labels } from './labels.js';
import { advanceTicket } from './types.js';
import { OrderTimes } from '../order-times';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChefHat,
  ChevronDown,
  Clock3,
  MessageCircle,
  Printer,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import {
  ageMinutes,
  duration,
  hasPrintIssue,
  stationName,
  type AllergyMessage,
  type KitchenCommand,
  type KitchenPrompt,
  type Ticket,
  type TicketItem,
} from './types.js';

export function KitchenTicket({
  ticket,
  items,
  now,
  busy,
  station,
  run,
  prompt,
  print,
  canReject,
  canAvailability,
  canAdvance,
  canPrepare,
  canSupport,
}: {
  ticket: Ticket;
  items: TicketItem[];
  now: number;
  busy: boolean;
  station: string;
  run: (command: KitchenCommand) => void;
  prompt: (prompt: KitchenPrompt) => void;
  print: () => void;
  canReject: boolean;
  canAvailability: boolean;
  canAdvance: boolean;
  canPrepare: boolean;
  canSupport: boolean;
}) {
  const done = items.filter((item) => item.status === 'done').length;
  const age = ageMinutes(ticket, now);
  const title =
    ticket.status === 'placed'
      ? 'New ticket'
      : ticket.status === 'accepted'
        ? 'Accepted'
        : 'Preparing';
  return (
    <article
      className={`kitchen-ticket is-${ticket.status}`}
      aria-label={`Ticket ${ticket.number}`}
    >
      <header>
        <div>
          <span className="kitchen-ticket-stage">{title}</span>
          <h3>#{ticket.number}</h3>
        </div>
        <div className={`kitchen-ticket-age${age !== null && age >= 1440 ? ' is-old' : ''}`}>
          <Clock3 aria-hidden="true" />
          <strong>{duration(age)}</strong>
          <small>since placed</small>
        </div>
      </header>
      <Labels row={ticket} />
      {ticket.route && <small>{ticket.route.origin}</small>}
      <OrderTimes order={ticket} />
      <div className="kitchen-ticket-meta">
        <span>
          {items.reduce((count, item) => count + item.quantity, 0)} items · {items.length}{' '}
          {items.length === 1 ? 'line' : 'lines'}
        </span>
        <span>
          {station === 'all'
            ? 'All visible stations'
            : `${stationName(station)} · ${items.length} of ${ticket.items.length} lines`}
        </span>
      </div>
      {ticket.scheduledFor && (
        <p className="kitchen-ticket-note">
          <Clock3 aria-hidden="true" />
          <span>Scheduled for {new Date(ticket.scheduledFor).toLocaleString()}</span>
        </p>
      )}
      {ticket.notes && (
        <p className="kitchen-ticket-note">
          <MessageCircle aria-hidden="true" />
          <span>
            <strong>Order note</strong>
            {ticket.notes}
          </span>
        </p>
      )}
      <div className="kitchen-item-progress">
        <span>
          {done} of {items.length} visible {items.length === 1 ? 'line' : 'lines'} done
        </span>
        <span aria-hidden="true">
          <i style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
        </span>
      </div>
      <ul className="kitchen-items">
        {items.map((item) => (
          <li
            key={item.id}
            className={
              item.menuItemSnapshot.allergenTags?.length ||
              item.menuItemSnapshot.allergenAcknowledgements?.length
                ? 'has-allergen'
                : ''
            }
          >
            <div className="kitchen-item-title">
              <span className="kitchen-quantity">{item.quantity}×</span>
              <div>
                <strong>{item.menuItemSnapshot.name ?? 'Item'}</strong>
                <small>
                  {item.menuItemSnapshot.serviceType
                    ? 'Routed to Service Centre'
                    : stationName(item.outletMenuItem.kitchenStation)}
                </small>
              </div>
              <span className={`kitchen-item-status is-${item.status}`}>
                {item.status === 'done' ? <Check aria-hidden="true" /> : null}
                {item.status}
              </span>
            </div>
            {item.menuItemSnapshot.allergenTags?.length ? (
              <p className="kitchen-allergen">
                <ShieldAlert aria-hidden="true" />
                <span>Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}</span>
              </p>
            ) : null}
            {item.menuItemSnapshot.allergenAcknowledgements?.length ? (
              <p className="kitchen-allergen">
                <ShieldAlert aria-hidden="true" />
                <span>
                  Guest allergy acknowledgement:{' '}
                  {item.menuItemSnapshot.allergenAcknowledgements.join(', ')}
                </span>
              </p>
            ) : null}
            {item.menuItemSnapshot.notes && (
              <p className="kitchen-item-note">
                <strong>Item note:</strong> {item.menuItemSnapshot.notes}
              </p>
            )}
            <div className="kitchen-item-actions">
              {canPrepare && !item.menuItemSnapshot.serviceType && ticket.status !== 'placed' && (
                <>
                  <button
                    className="kitchen-button"
                    disabled={busy || item.status === 'preparing' || item.status === 'done'}
                    onClick={() =>
                      run({
                        path: `/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`,
                        method: 'PATCH',
                        body: { status: 'preparing' },
                      })
                    }
                  >
                    <ChefHat aria-hidden="true" />
                    Preparing
                  </button>
                  <button
                    className={`kitchen-button${item.status === 'done' ? ' is-complete' : ''}`}
                    disabled={busy || item.status === 'done'}
                    onClick={() =>
                      run({
                        path: `/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`,
                        method: 'PATCH',
                        body: { status: 'done' },
                      })
                    }
                  >
                    <Check aria-hidden="true" />
                    Done
                  </button>
                </>
              )}
            </div>
            {item.outletMenuItem.availability86s.length > 0 && (
              <p className="kitchen-unavailable">
                <AlertTriangle aria-hidden="true" />
                Unavailable for new orders
                {item.outletMenuItem.availability86s[0]?.reason
                  ? ` · ${item.outletMenuItem.availability86s[0].reason}`
                  : ''}
              </p>
            )}
            <details className="kitchen-item-options">
              <summary>Item availability</summary>
              <p>Controls new orders; this ticket remains active.</p>
              {item.outletMenuItem.availability86s.length ? (
                <button
                  className="kitchen-button"
                  disabled={busy || !canAvailability}
                  onClick={() =>
                    run({
                      path: `/api/v1/staff/outlet-menu/${item.outletMenuItemId}/86`,
                      method: 'DELETE',
                    })
                  }
                >
                  Re-enable item
                </button>
              ) : (
                <button
                  className="kitchen-button"
                  disabled={busy || !canAvailability}
                  onClick={() =>
                    prompt({
                      title: 'Make item unavailable',
                      description: `Stop new orders for ${item.menuItemSnapshot.name ?? 'this item'}. Existing tickets stay in the queue.`,
                      confirm: 'Mark unavailable',
                      reason: true,
                      danger: true,
                      ticketId: ticket.id,
                      path: `/api/v1/staff/outlet-menu/${item.outletMenuItemId}/86`,
                    })
                  }
                >
                  86 item
                </button>
              )}
            </details>
          </li>
        ))}
      </ul>
      {ticket.printJob && (
        <div className={`kitchen-printer${hasPrintIssue(ticket) ? ' is-error' : ''}`}>
          <Printer aria-hidden="true" />
          <div>
            <strong>Thermal printer · {ticket.printJob.status}</strong>
            {ticket.printJob.lastError && <p>{ticket.printJob.lastError}</p>}
          </div>
          {hasPrintIssue(ticket) && canSupport && (
            <button
              className="kitchen-button"
              disabled={busy}
              onClick={() => run({ path: `/api/v1/staff/orders/${ticket.id}/print/retry` })}
            >
              Retry print
            </button>
          )}
        </div>
      )}
      {canSupport && ticket.allergensEnabled !== false && (
        <KitchenAllergyChat orderId={ticket.id} />
      )}
      <footer>
        {canAdvance ? (
          <>
            {ticket.status === 'placed' ? (
              <button
                className="kitchen-button is-primary"
                disabled={busy}
                onClick={() => run(advanceTicket(ticket, 'accepted'))}
              >
                <Check aria-hidden="true" />
                Accept ticket
              </button>
            ) : ticket.status === 'accepted' ? (
              <button
                className="kitchen-button is-primary"
                disabled={busy}
                onClick={() => run(advanceTicket(ticket, 'preparing'))}
              >
                <ChefHat aria-hidden="true" />
                Start preparing
              </button>
            ) : (
              <button
                className="kitchen-button is-primary"
                disabled={busy}
                onClick={() =>
                  prompt({
                    title: `Mark #${ticket.number} ready`,
                    description: ticket.route
                      ? 'Confirm that all items on this kitchen ticket are ready for pickup.'
                      : 'This marks the entire order ready for delivery, including items at other stations. Confirm every station has finished before continuing.',
                    confirm: 'Mark ticket ready',
                    ticketId: ticket.id,
                    ...advanceTicket(ticket, 'ready'),
                  })
                }
              >
                <Check aria-hidden="true" />
                Mark ready
              </button>
            )}
            {canReject && ticket.status === 'placed' && (
              <button
                className="kitchen-button is-danger"
                disabled={busy}
                onClick={() =>
                  prompt({
                    title: `Reject #${ticket.number}`,
                    description:
                      'Reject the whole order only when it cannot be fulfilled. The reason is recorded and any eligible payment reversal is handled by the system.',
                    confirm: 'Reject ticket',
                    reason: true,
                    danger: true,
                    ticketId: ticket.id,
                    path: `/api/v1/staff/orders/${ticket.id}/reject`,
                  })
                }
              >
                Reject
              </button>
            )}
          </>
        ) : (
          <small className="kitchen-role-note">
            {canPrepare
              ? 'Update your station’s items. A kitchen lead or manager advances the whole ticket.'
              : 'You can monitor this queue. A kitchen lead or manager updates ticket preparation.'}
          </small>
        )}
        <button
          className="kitchen-button kitchen-print-button"
          disabled={items.every((i) => i.menuItemSnapshot.serviceType)}
          onClick={print}
          aria-label={`Print ticket ${ticket.number}`}
        >
          <Printer aria-hidden="true" />
          <span>Print</span>
        </button>
      </footer>
      {station !== 'all' && (
        <p className="kitchen-whole-ticket">Ticket actions apply to the whole order.</p>
      )}
    </article>
  );
}
function KitchenAllergyChat({ orderId }: { orderId: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false),
    [body, setBody] = useState('');
  const messages = useQuery({
    queryKey: ['allergy-chat', orderId],
    queryFn: () => api<AllergyMessage[]>(`/api/v1/staff/orders/${orderId}/allergy-chat`),
    enabled: open,
    refetchInterval: open ? 15_000 : false,
  });
  const send = useMutation({
    mutationFn: () =>
      api<AllergyMessage>(`/api/v1/staff/orders/${orderId}/allergy-chat`, {
        method: 'POST',
        body: JSON.stringify({ body: body.trim() }),
      }),
    onSuccess: async () => {
      setBody('');
      await client.invalidateQueries({ queryKey: ['allergy-chat', orderId] });
    },
  });
  return (
    <details
      className="kitchen-chat"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <MessageCircle aria-hidden="true" />
        Allergy clarification{messages.data?.length ? ` (${messages.data.length})` : ''}
        <ChevronDown className="kitchen-chat-chevron" aria-hidden="true" />
      </summary>
      {open && (
        <div className="kitchen-chat-body">
          <div className="kitchen-chat-messages" aria-live="polite">
            {messages.isPending && <LoadingSkeleton label="Loading messages…" />}
            {messages.isError ? (
              <p className="kitchen-feedback is-error" role="alert">
                Messages could not be refreshed.{' '}
                <button className="kitchen-button" onClick={() => void messages.refetch()}>
                  Retry messages
                </button>
              </p>
            ) : !messages.isPending && !messages.data?.length ? (
              <p>No messages yet.</p>
            ) : null}
            {messages.data?.map((message) => (
              <div key={message.id}>
                <strong>{message.senderName}</strong>
                <time dateTime={message.createdAt}>
                  {new Date(message.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                <p>{message.body}</p>
              </div>
            ))}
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
            <button className="kitchen-button" disabled={send.isPending || !body.trim()}>
              {send.isPending ? 'Sending…' : 'Send reply'}
            </button>
            {send.error && (
              <p className="kitchen-feedback is-error" role="alert">
                {send.error.message}
              </p>
            )}
          </form>
        </div>
      )}
    </details>
  );
}
export function KitchenPrintSheet({ ticket, outlet }: { ticket: Ticket; outlet: string }) {
  return (
    <section className="kitchen-print-sheet">
      <h1>Kitchen ticket #{ticket.number}</h1>
      {ticket.dailyNumber && (
        <strong>
          <span className="record-label">Record ID:</span> {ticket.dailyNumber}
        </strong>
      )}
      <p>
        {outlet} · {ticket.status}
        <Labels row={ticket} />
        {ticket.route && <small>{ticket.route.origin}</small>}
        <OrderTimes order={ticket} />
      </p>
      {ticket.scheduledFor && <p>Scheduled: {new Date(ticket.scheduledFor).toLocaleString()}</p>}
      {ticket.notes && (
        <p>
          <strong>Order note: </strong>
          {ticket.notes}
        </p>
      )}
      <ul>
        {ticket.items.map((item) => (
          <li key={item.id}>
            <strong>
              {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'}
            </strong>
            <p>
              {stationName(item.outletMenuItem.kitchenStation)} · {item.status}
            </p>
            {item.menuItemSnapshot.notes && <p>Item note: {item.menuItemSnapshot.notes}</p>}
            {item.menuItemSnapshot.allergenTags?.length ? (
              <p>Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}</p>
            ) : null}
            {item.menuItemSnapshot.allergenAcknowledgements?.length ? (
              <p>
                Guest allergy acknowledgement:{' '}
                {item.menuItemSnapshot.allergenAcknowledgements.join(', ')}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {ticket.items.some((i) => i.outletMenuItem.kitchenStation !== 'bar') && (
        <section style={{ breakInside: 'avoid' }}>
          <p>KITCHEN COPY - NOT A RECEIPT</p>
          <p>
            I certify that I checked the prepared items, quantities, changes and allergy
            instructions against this order before handover.
          </p>
          <p>Kitchen staff: ______________</p>
          <p>Signature: __________________</p>
          <p>Date / time: ________________</p>
        </section>
      )}
      <p>All visible stations included. Printed {new Date().toLocaleString()}.</p>
    </section>
  );
}
