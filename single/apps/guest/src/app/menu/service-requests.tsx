'use client';

import { ServiceRequestSchema, type ServiceRequestType } from '@hotelqr/contracts';
import { useState } from 'react';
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

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setState('Sending request…');
    try {
      const request = ServiceRequestSchema.parse(
        await guestClient('service/requests', {
          method: 'POST',
          body: JSON.stringify({
            type,
            details: details.trim() || null,
            quantity: type === 'towels' ? Number(quantity) : null,
            requestedFor:
              type === 'spa' && requestedFor ? new Date(requestedFor).toISOString() : null,
          }),
        }),
      );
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
    <details className="service-menu-panel">
      <summary>Hotel services</summary>
      <form onSubmit={submit}>
        <label className="field-label">
          What can we help with?
          <select
            value={type}
            onChange={(event) => setType(event.target.value as ServiceRequestType)}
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
              maxLength={1000}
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
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? 'Sending…' : 'Send request'}
        </button>
        {state ? <p role="status">{state}</p> : null}
      </form>
    </details>
  );
}
