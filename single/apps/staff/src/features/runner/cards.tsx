import { OrderTimes } from '../order-times';
import { team } from './departments.js';
import { ArrowUpRight, Check, Clock3, MapPin, ShieldAlert, Truck, UserRound } from 'lucide-react';
import {
  destination,
  duration,
  elapsed,
  hasAllergens,
  hasIssue,
  locationDetails,
  mapUrl,
  requestLabels,
  stageName,
  type RunnerOperation,
  type RunnerTicket,
  type ServiceRequest,
} from './types.js';
export function DeliveryCard({
  ticket,
  userId,
  now,
  busy,
  run,
  open,
}: {
  ticket: RunnerTicket;
  userId: string;
  now: number;
  busy: boolean;
  run: (op: RunnerOperation) => void;
  open: (confirm?: boolean) => void;
}) {
  const mine = ticket.claimedByStaff === userId,
    available = !ticket.claimedByStaff && ticket.status === 'ready',
    url = mapUrl(ticket);
  return (
    <article
      className={`delivery-card${mine ? ' is-mine' : ''}`}
      aria-label={`Delivery ${ticket.number}`}
    >
      <header>
        <span className={`runner-stage is-${ticket.status}`}>
          <Truck aria-hidden="true" />
          {stageName(ticket)}
        </span>
        <span className="runner-elapsed">
          <Clock3 aria-hidden="true" />
          {duration(elapsed(ticket.readyAt, now))}
          <span className="runner-sr-only"> since ready</span>
        </span>
      </header>
      <div className="delivery-destination">
        <MapPin aria-hidden="true" />
        <div>
          <h3>{destination(ticket)}</h3>
          <p>{locationDetails(ticket)}</p>
        </div>
        {ticket.routeRank ? <span className="runner-stop">Stop {ticket.routeRank}</span> : null}
      </div>
      <div className="delivery-reference">
        <strong>#{ticket.number}</strong>
        <OrderTimes order={ticket} />
        <span>{ticket.items.reduce((count, i) => count + i.quantity, 0)} items</span>
      </div>
      <p className={`runner-ownership${mine ? ' is-mine' : ''}`}>
        <UserRound aria-hidden="true" />
        {mine
          ? 'Assigned to you'
          : ticket.claimedByStaff
            ? 'Assigned to another runner'
            : ticket.recommendedForCurrentRunner
              ? 'Recommended for you'
              : ticket.recommendedRunnerId
                ? 'Suggested for another runner'
                : 'Available to claim'}
      </p>
      {(ticket.room ?? ticket.table)?.directions && (
        <p className="delivery-guidance">{(ticket.room ?? ticket.table)?.directions}</p>
      )}
      {url && (
        <a className="runner-map-link" href={url} target="_blank" rel="noopener noreferrer">
          Property map <ArrowUpRight aria-hidden="true" />
        </a>
      )}
      {hasAllergens(ticket) && (
        <p className="runner-allergen">
          <ShieldAlert aria-hidden="true" />
          Allergy information — review all items before handoff
        </p>
      )}
      <ul className="delivery-item-preview">
        {ticket.items.slice(0, 3).map((item) => (
          <li key={item.id}>
            <strong>{item.quantity}×</strong>
            <span>{item.menuItemSnapshot.name ?? 'Item'}</span>
            {['missing', 'substituted', 'void'].includes(item.status) && <em>{item.status}</em>}
          </li>
        ))}
      </ul>
      {ticket.items.length > 3 && (
        <p className="runner-more-items">
          +{ticket.items.length - 3} more lines in delivery details
        </p>
      )}
      {hasIssue(ticket) && (
        <p className="runner-adjustment">Item resolution recorded — review delivery details</p>
      )}
      <footer>
        {available ? (
          <button
            className="runner-button is-primary"
            disabled={busy}
            onClick={() =>
              run({
                path: `/api/v1/staff/orders/${ticket.id}/claim`,
                label: `Delivery #${ticket.number} claimed.`,
              })
            }
          >
            Claim delivery
          </button>
        ) : mine && ['ready', 'partial_void'].includes(ticket.status) ? (
          <button
            className="runner-button is-primary"
            disabled={busy}
            onClick={() =>
              run({
                path: `/api/v1/staff/orders/${ticket.id}/out`,
                label: `Delivery #${ticket.number} is on the way.`,
              })
            }
          >
            <Truck aria-hidden="true" />
            {ticket.status === 'partial_void' ? 'Resume delivery' : 'On the way'}
          </button>
        ) : mine && ticket.status === 'out_for_delivery' ? (
          <button className="runner-button is-primary" disabled={busy} onClick={() => open(true)}>
            <Check aria-hidden="true" />
            Confirm delivery
          </button>
        ) : (
          <span className="runner-claimed-note">This delivery is assigned to a teammate.</span>
        )}
        <button
          className="runner-button"
          aria-label={`View delivery ${ticket.number}`}
          onClick={() => open(false)}
        >
          Details
          <ArrowUpRight aria-hidden="true" />
        </button>
      </footer>
    </article>
  );
}
export function GuestRequestCard({
  request,
  userId,
  now,
  busy,
  canAct,
  run,
}: {
  request: ServiceRequest;
  userId: string;
  now: number;
  busy: boolean;
  canAct: boolean;
  run: (op: RunnerOperation) => void;
}) {
  const mine = request.assignedStaffId === userId;
  return (
    <article
      className="runner-request-card"
      aria-label={`Request ${request.locationLabel} ${requestLabels[request.type]}`}
    >
      <header>
        <h3>
          {request.team || team(request.type, request.details)} · {requestLabels[request.type]}
        </h3>
        <span className="runner-stage">
          {request.status === 'open' ? 'Open' : mine ? 'Assigned to you' : 'Assigned to a teammate'}
        </span>
      </header>
      <p className="runner-request-location">
        <MapPin aria-hidden="true" />
        <strong>{request.locationLabel}</strong>
        {request.assignedSection && <span>{request.assignedSection}</span>}
      </p>
      {request.details && <p>{request.details}</p>}
      <dl>
        {request.quantity && (
          <>
            <dt>Quantity</dt>
            <dd>{request.quantity}</dd>
          </>
        )}
        {request.requestedFor && (
          <>
            <dt>Preferred time</dt>
            <dd>{new Date(request.requestedFor).toLocaleString()}</dd>
          </>
        )}
        <dt>Waiting</dt>
        <dd>{duration(elapsed(request.createdAt, now))}</dd>
      </dl>
      {request.reviewAt && <p>Awaiting supervisor approval</p>}
      {canAct && !request.reviewAt && (request.status === 'open' || mine) && (
        <footer>
          <button
            className="runner-button is-primary"
            disabled={busy}
            onClick={() =>
              run({
                path: `/api/v1/staff/service-requests/${request.id}/${request.status === 'open' ? 'claim' : 'complete'}`,
                label:
                  request.status === 'open' ? 'Guest request claimed.' : 'Completion submitted.',
              })
            }
          >
            {request.status === 'open' ? 'Claim request' : 'Complete request'}
          </button>
        </footer>
      )}
    </article>
  );
}
