'use client';

import { type ServiceOffer, type ServiceRequestType } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { guestClient } from '../lib/guest-client';

const serviceLabels: Record<ServiceRequestType, string> = {
  waiter: 'Call a team member',
  bill: 'Request the bill',
  housekeeping: 'Housekeeping',
  towels: 'Fresh towels',
  concierge: 'Concierge',
  spa: 'Spa appointment',
};

export function ServiceRequests() {
  const [type, setType] = useState<ServiceRequestType>('housekeeping');
  const [details, setDetails] = useState('');
  const [quantity, setQuantity] = useState('2');
  const [requestedFor, setRequestedFor] = useState('');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);

  const [open, toggle] = useState(false);
  const [history, show] = useState<
    { id: string; type: string; status: string; receivedAt?: string; createdAt: string }[]
  >([]);
  const [stale, mark] = useState(false);
  useEffect(() => {
    if (!open || busy) return;
    let active = true;
    async function reload() {
      try {
        const data = await guestClient('service/requests');
        if (active && Array.isArray(data)) {
          show(data);
          mark(false);
        }
      } catch {
        if (active) mark(true);
      }
    }
    void reload();
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, busy]);
  const router = useRouter();
  const [offers, setOffers] = useState<ServiceOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const selected = offers.find((o) => o.type === type);
  const paid = !!selected && selected.priceMinor > 0;
  const money = (minor: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: selected!.currency }).format(
      minor / 100,
    );
  async function loadOffers() {
    setLoading(true);
    setState('');
    try {
      const { ServiceOfferSchema } = await import('@hotelqr/contracts');
      setOffers(ServiceOfferSchema.array().parse(await guestClient('service/catalogue')));
    } catch {
      setOffers([]);
      setState('Service prices could not be loaded.');
    } finally {
      setLoading(false);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!selected?.available || busy || loading) return;
    setBusy(true);
    setState('Sending request…');
    try {
      const init = {
        method: 'POST',
        body: JSON.stringify({
          type,
          details: needsDetails ? details.trim() || null : null,
          quantity: type === 'towels' ? Number(quantity) : null,
          requestedFor:
            type === 'spa' && requestedFor ? new Date(requestedFor).toISOString() : null,
        }),
      };
      if (paid) {
        await guestClient('service/cart', init);
        setState('Added to your order.');
        router.push('/cart');
        router.refresh();
        return;
      }
      const { ServiceRequestSchema } = await import('@hotelqr/contracts');
      const request = ServiceRequestSchema.parse(await guestClient('service/requests', init));
      setState(
        request.status === 'claimed'
          ? 'Your request is already assigned to a team member.'
          : 'Your request has been sent to the hotel team.',
      );
    } catch (error) {
      setState(error instanceof Error ? error.message : 'The request could not be sent.');
    } finally {
      setBusy(false);
    }
  }

  const needsDetails = ['housekeeping', 'concierge', 'spa'].includes(type);
  return (
    <details
      className="service-menu-panel"
      onToggle={(event) => {
        toggle(event.currentTarget.open);
        if (event.currentTarget.open) void loadOffers();
        else show([]);
      }}
    >
      <summary>Hotel services</summary>
      <section aria-live="polite">
        {stale && <p>Request updates paused. Reconnecting…</p>}
        {!!history.length && (
          <>
            <h3>Your requests</h3>
            {history.map((r) => (
              <p key={r.id}>
                <strong>{serviceLabels[r.type as ServiceRequestType] ?? r.type}</strong> ·{' '}
                {new Date(r.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                ·{' '}
                {r.status === 'claimed' ? 'Assigned' : r.status === 'open' ? 'Received' : r.status}
                {r.status === 'completed' &&
                  (r.receivedAt ? (
                    ' · Confirmed'
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          await guestClient('service/received', {
                            method: 'POST',
                            body: JSON.stringify({ id: r.id }),
                          });
                          show((rows) =>
                            rows.map((x) =>
                              x.id === r.id ? { ...x, receivedAt: new Date().toISOString() } : x,
                            ),
                          );
                        } catch {
                          mark(true);
                        }
                      }}
                    >
                      Confirm received
                    </button>
                  ))}
              </p>
            ))}
          </>
        )}
      </section>
      <form onSubmit={submit}>
        <label className="field-label">
          What can we help with?
          <select
            value={type}
            onChange={(event) => {
              setType(event.target.value as ServiceRequestType);
              setState('');
            }}
          >
            {Object.entries(serviceLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {type === 'towels' ? (
          <label className="field-label">
            Number of towels
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="10"
              required
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>
        ) : null}
        {needsDetails ? (
          <label className="field-label">
            {type === 'spa' ? 'Preferred treatment' : 'Details'}
            <textarea
              required={type === 'concierge' || type === 'spa'}
              minLength={3}
              maxLength={paid ? 450 : 1000}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
            />
          </label>
        ) : null}
        {type === 'spa' ? (
          <label className="field-label">
            Preferred date and time
            <input
              type="datetime-local"
              required
              value={requestedFor}
              onChange={(event) => setRequestedFor(event.target.value)}
            />
            <small>The hotel will confirm availability after receiving your request.</small>
          </label>
        ) : null}
        <p aria-live="polite">
          {loading
            ? 'Checking availability…'
            : selected
              ? !selected.available
                ? 'Unavailable at this outlet'
                : paid
                  ? money(selected.priceMinor) +
                    ' each · ' +
                    money(selected.priceMinor * (type === 'towels' ? Number(quantity) : 1)) +
                    ' before checkout charges'
                  : 'Complimentary service'
              : ''}
        </p>
        {!selected && !loading && (
          <button type="button" onClick={loadOffers}>
            Reload services
          </button>
        )}
        <button
          className="primary-button"
          disabled={busy || loading || !selected?.available}
          type="submit"
        >
          {busy ? 'Please wait…' : paid ? 'Add to order and review cart' : 'Send request'}
        </button>
        {state ? <p role="status">{state}</p> : null}
      </form>
    </details>
  );
}
