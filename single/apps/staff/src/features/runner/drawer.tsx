import { OrderTimes } from '../order-times';
import { ReasonField } from '@hotelqr/report-ui';
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, MapPin, ShieldAlert, Truck, X } from 'lucide-react';
import {
  destination,
  locationDetails,
  mapUrl,
  stageName,
  type ReplacementItem,
  type RunnerItem,
  type RunnerOperation,
  type RunnerTicket,
} from './types.js';
export function DeliveryDrawer({
  ticket,
  userId,
  initialConfirm,
  missing,
  stale,
  offline,
  busy,
  submitting,
  canSupport,
  replacements,
  replacementsLoading,
  replacementsError,
  retryReplacements,
  run,
  upload,
  uploadStep,
  close,
}: {
  ticket: RunnerTicket;
  userId: string;
  initialConfirm: boolean;
  missing: boolean;
  stale: boolean;
  offline: boolean;
  busy: boolean;
  submitting: boolean;
  canSupport: boolean;
  replacements: ReplacementItem[];
  replacementsLoading: boolean;
  replacementsError: boolean;
  retryReplacements: () => void;
  run: (op: RunnerOperation) => Promise<unknown>;
  upload: (ticket: RunnerTicket, file: File) => Promise<unknown>;
  uploadStep: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(''),
    [confirming, setConfirming] = useState(initialConfirm),
    [received, setReceived] = useState(''),
    [resolving, setResolving] = useState<RunnerItem | null>(null);
  const mine = ticket.claimedByStaff === userId,
    available = !ticket.claimedByStaff && ticket.status === 'ready',
    url = mapUrl(ticket),
    disabled = busy || missing || stale;
  const handoffKey = JSON.stringify([
    ticket.id,
    ticket.status,
    ticket.claimedByStaff,
    destination(ticket),
    ticket.notes,
    ticket.items,
    ticket.deliveryExceptions,
  ]);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function command(op: RunnerOperation, finish = false) {
    setError('');
    try {
      await run(op);
      if (finish) ref.current?.close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The update could not be saved. Please try again.');
    }
  }
  return (
    <dialog
      ref={ref}
      className="runner-drawer"
      aria-labelledby="runner-delivery-title"
      onClose={close}
      onCancel={(e) => {
        if (submitting) e.preventDefault();
      }}
    >
      <header>
        <div>
          <span>Delivery #{ticket.number}</span>
          <OrderTimes order={ticket} />
          <h2 id="runner-delivery-title">{destination(ticket)}</h2>
        </div>
        <button
          className="runner-icon-button"
          aria-label="Close delivery details"
          disabled={submitting}
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="runner-drawer-body">
        {offline && (
          <p className="runner-feedback is-warning" role="status">
            You are offline. Reconnect and refresh before updating this delivery.
          </p>
        )}
        {missing && (
          <p className="runner-feedback is-warning" role="status">
            This delivery is no longer in the active queue. Its final status has not been confirmed
            here. Close details and refresh.
          </p>
        )}
        {stale && (
          <p className="runner-feedback is-warning" role="status">
            The latest refresh failed. Details from the last successful snapshot are shown; updates
            are paused.
          </p>
        )}
        {!missing && (
          <p className="runner-detail-status">
            <span className={`runner-stage is-${ticket.status}`}>{stageName(ticket)}</span>
            <span>
              {mine
                ? 'Assigned to you'
                : ticket.claimedByStaff
                  ? 'Assigned to another runner'
                  : 'Available to claim'}
            </span>
          </p>
        )}
        <section className="runner-detail-section">
          <h3>
            <MapPin aria-hidden="true" />
            Destination
          </h3>
          <p>{locationDetails(ticket)}</p>
          {(ticket.room ?? ticket.table)?.directions && (
            <p className="runner-directions">{(ticket.room ?? ticket.table)?.directions}</p>
          )}
          {url && (
            <a className="runner-map-link" href={url} target="_blank" rel="noopener noreferrer">
              Open property map ↗
            </a>
          )}
          {ticket.readyAt && (
            <p className="runner-detail-muted">
              Ready since {new Date(ticket.readyAt).toLocaleString()}
            </p>
          )}
        </section>
        {ticket.notes && (
          <section className="runner-detail-section">
            <h3>Order note</h3>
            <p>{ticket.notes}</p>
          </section>
        )}
        <section className="runner-detail-section">
          <h3>
            Order items <span>{ticket.items.length} lines</span>
          </h3>
          <ul className="runner-detail-items">
            {ticket.items.map((item) => {
              const exception = ticket.deliveryExceptions?.find((e) => e.orderItemId === item.id);
              return (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.quantity} × {item.menuItemSnapshot.name ?? 'Item'}
                    </strong>
                    <span className="runner-line-status">{item.status.replaceAll('_', ' ')}</span>
                  </div>
                  {item.menuItemSnapshot.notes && (
                    <p>
                      <strong>Item note:</strong> {item.menuItemSnapshot.notes}
                    </p>
                  )}
                  {item.menuItemSnapshot.allergenTags?.length ? (
                    <p className="runner-allergen">
                      <ShieldAlert aria-hidden="true" />
                      Allergens: {item.menuItemSnapshot.allergenTags.join(', ')}
                    </p>
                  ) : null}
                  {item.menuItemSnapshot.allergenAcknowledgements?.length ? (
                    <p className="runner-allergen">
                      Guest allergy acknowledgement:{' '}
                      {item.menuItemSnapshot.allergenAcknowledgements.join(', ')}
                    </p>
                  ) : null}
                  {exception && (
                    <div className="runner-resolution-record">
                      <strong>
                        {exception.type === 'missing' ? 'Missing item' : 'Replacement recorded'} ·{' '}
                        {exception.status}
                      </strong>
                      {exception.substituteSnapshot?.name && (
                        <p>Replacement: {exception.substituteSnapshot.name}</p>
                      )}
                      {exception.substituteSnapshot?.allergenTags?.length ? (
                        <p>
                          Replacement allergens:{' '}
                          {exception.substituteSnapshot.allergenTags.join(', ')}
                        </p>
                      ) : null}
                      <p>{exception.reason}</p>
                    </div>
                  )}
                  {mine &&
                    canSupport &&
                    !['missing', 'substituted', 'void'].includes(item.status) &&
                    !exception && (
                      <button
                        className="runner-button"
                        disabled={disabled}
                        onClick={() => {
                          setResolving(item);
                          setConfirming(false);
                          setReceived('');
                        }}
                      >
                        Resolve item
                      </button>
                    )}
                </li>
              );
            })}
          </ul>
        </section>
        {resolving && mine && canSupport && (
          <ResolutionForm
            key={resolving.id}
            item={resolving}
            ticket={ticket}
            replacements={replacements}
            pending={replacementsLoading}
            failed={replacementsError}
            retry={retryReplacements}
            disabled={disabled}
            run={run}
            close={() => setResolving(null)}
          />
        )}
        {mine && canSupport && (
          <section className="runner-detail-section runner-photo">
            <h3>
              <Camera aria-hidden="true" />
              Delivery photo <span>Optional</span>
            </h3>
            {ticket.deliveryProof?.status === 'confirmed' ? (
              <p className="runner-photo-confirmed">
                <Check aria-hidden="true" />
                Delivery photo confirmed
              </p>
            ) : (
              <>
                <p>
                  JPEG, PNG or WebP · up to 5 MB. Add a photo if your service procedure requires
                  one.
                </p>
                <label>
                  Add delivery photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    disabled={disabled}
                    onChange={async (e) => {
                      const file = e.currentTarget.files?.[0];
                      e.currentTarget.value = '';
                      if (file) {
                        setError('');
                        try {
                          await upload(ticket, file);
                        } catch (error) {
                          setError(error instanceof Error ? error.message : 'Photo upload failed');
                        }
                      }
                    }}
                  />
                </label>
              </>
            )}
            {uploadStep && (
              <p className="runner-detail-muted" role="status">
                {uploadStep}
              </p>
            )}
          </section>
        )}
        {!mine && resolving && (
          <p className="runner-feedback is-warning" role="status">
            This ticket is no longer assigned to you. Item updates are unavailable.
          </p>
        )}
        {confirming && mine && ticket.status === 'out_for_delivery' && (
          <section className="runner-delivery-confirmation">
            <h3>Confirm handoff</h3>
            <p>
              Mark this delivery complete only after the guest has received the order at{' '}
              {destination(ticket)}. It will leave your active queue.
            </p>
            <label>
              <input
                type="checkbox"
                checked={received === handoffKey}
                onChange={(e) => setReceived(e.target.checked ? handoffKey : '')}
              />
              I confirm the order has reached the guest.
            </label>
          </section>
        )}
        {error && (
          <p className="runner-feedback is-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        <button
          className="runner-button"
          disabled={submitting}
          onClick={() => ref.current?.close()}
        >
          Close
        </button>
        {available ? (
          <button
            className="runner-button is-primary"
            disabled={disabled}
            onClick={() =>
              void command({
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
            disabled={disabled}
            onClick={() =>
              void command({
                path: `/api/v1/staff/orders/${ticket.id}/out`,
                label: `Delivery #${ticket.number} is on the way.`,
              })
            }
          >
            <Truck aria-hidden="true" />
            {ticket.status === 'partial_void' ? 'Resume delivery' : 'On the way'}
          </button>
        ) : mine && ticket.status === 'out_for_delivery' ? (
          confirming ? (
            <button
              className="runner-button is-primary"
              disabled={disabled || received !== handoffKey}
              onClick={() =>
                void command(
                  {
                    path: `/api/v1/staff/orders/${ticket.id}/delivered`,
                    label: `Delivery #${ticket.number} marked delivered.`,
                  },
                  true,
                )
              }
            >
              Mark delivered
            </button>
          ) : (
            <button
              className="runner-button is-primary"
              disabled={disabled}
              onClick={() => {
                setConfirming(true);
                setReceived('');
                setResolving(null);
              }}
            >
              Confirm delivery
            </button>
          )
        ) : null}
      </footer>
    </dialog>
  );
}
function ResolutionForm({
  item,
  ticket,
  replacements,
  pending,
  failed,
  retry,
  disabled,
  run,
  close,
}: {
  item: RunnerItem;
  ticket: RunnerTicket;
  replacements: ReplacementItem[];
  pending: boolean;
  failed: boolean;
  retry: () => void;
  disabled: boolean;
  run: (op: RunnerOperation) => Promise<unknown>;
  close: () => void;
}) {
  const [kind, setKind] = useState<'missing' | 'substituted'>('missing'),
    [replacement, setReplacement] = useState(''),
    [reason, setReason] = useState(''),
    [acknowledged, setAcknowledged] = useState(''),
    [error, setError] = useState('');
  const candidate = replacements.find(
      (r) => r.id === replacement && r.id !== item.outletMenuItemId,
    ),
    fresh = ticket.items.find((i) => i.id === item.id),
    resolved =
      !fresh ||
      ['missing', 'substituted', 'void'].includes(fresh.status) ||
      ticket.deliveryExceptions?.some((e) => e.orderItemId === item.id),
    allergens = candidate?.allergenTags ?? [];
  const disclosureKey = JSON.stringify(
    candidate ? [candidate.id, candidate.name, candidate.allergenTags] : [],
  );
  return (
    <section className="runner-resolution-form" aria-labelledby="runner-resolution-title">
      <h3 id="runner-resolution-title">Resolve {item.menuItemSnapshot.name ?? 'item'}</h3>
      <p>
        Record a missing item or a replacement agreed with the guest. Existing adjustments remain in
        the order history.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError('');
          if (
            resolved ||
            disabled ||
            reason.trim().length < 3 ||
            (kind === 'substituted' &&
              (!candidate || failed || (allergens.length > 0 && acknowledged !== disclosureKey)))
          )
            return;
          try {
            await run({
              path: `/api/v1/staff/orders/${ticket.id}/delivery-exception`,
              label: 'Item resolution recorded.',
              body: {
                itemId: item.id,
                type: kind,
                reason: reason.trim(),
                substituteOutletMenuItemId: kind === 'substituted' ? candidate?.id : null,
                allergenAcknowledgements: kind === 'substituted' ? allergens : [],
              },
            });
            close();
          } catch (error) {
            setError(error instanceof Error ? error.message : 'Item resolution could not be saved');
          }
        }}
      >
        <fieldset disabled={disabled}>
          <legend>Resolution type</legend>
          <label>
            <input
              type="radio"
              name="resolution-type"
              value="missing"
              checked={kind === 'missing'}
              onChange={() => {
                setKind('missing');
                setAcknowledged('');
              }}
            />
            Missing item
          </label>
          <label>
            <input
              type="radio"
              name="resolution-type"
              value="substituted"
              checked={kind === 'substituted'}
              onChange={() => {
                setKind('substituted');
                setAcknowledged('');
              }}
            />
            Replacement
          </label>
        </fieldset>
        {kind === 'substituted' && (
          <>
            {failed ? (
              <p className="runner-feedback is-error" role="alert">
                Replacement options could not be loaded.{' '}
                <button type="button" className="runner-button" onClick={retry}>
                  Retry replacements
                </button>
              </p>
            ) : (
              <label>
                Replacement item
                <select
                  value={replacement}
                  required
                  disabled={disabled || pending}
                  onChange={(e) => {
                    setReplacement(e.target.value);
                    setAcknowledged('');
                  }}
                >
                  <option value="">
                    {pending ? 'Loading replacements…' : 'Choose an available item…'}
                  </option>
                  {replacements
                    .filter((r) => r.id !== item.outletMenuItemId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {!failed && !pending && !replacements.some((r) => r.id !== item.outletMenuItemId) && (
              <p>No other replacement items are available for this outlet.</p>
            )}
            {allergens.length > 0 && (
              <>
                <p className="runner-allergen">
                  <ShieldAlert aria-hidden="true" />
                  Replacement allergens: {allergens.join(', ')}
                </p>
                <label className="runner-consent">
                  <input
                    type="checkbox"
                    checked={acknowledged === disclosureKey}
                    onChange={(e) => setAcknowledged(e.target.checked ? disclosureKey : '')}
                    required
                  />
                  I disclosed these allergens and the guest explicitly accepted this replacement.
                </label>
              </>
            )}
          </>
        )}
        <label>
          Guest agreement or reason
          <ReasonField
            category="order"
            autoFocus
            required
            minLength={3}
            maxLength={500}
            value={reason}
            onValueChange={(reasonText) => setReason(reasonText)}
            disabled={disabled}
          />
        </label>
        {resolved && (
          <p className="runner-feedback is-warning" role="status">
            This item has already been resolved or is no longer available. Close this form and
            review the updated order.
          </p>
        )}
        {error && (
          <p className="runner-feedback is-error" role="alert">
            {error}
          </p>
        )}
        <div className="runner-resolution-actions">
          <button type="button" className="runner-button" disabled={disabled} onClick={close}>
            Cancel resolution
          </button>
          <button
            type="submit"
            className="runner-button is-primary"
            disabled={
              disabled ||
              Boolean(resolved) ||
              reason.trim().length < 3 ||
              (kind === 'substituted' &&
                (!candidate || failed || (allergens.length > 0 && acknowledged !== disclosureKey)))
            }
          >
            {kind === 'missing' ? 'Record missing item' : 'Record replacement'}
          </button>
        </div>
      </form>
    </section>
  );
}
