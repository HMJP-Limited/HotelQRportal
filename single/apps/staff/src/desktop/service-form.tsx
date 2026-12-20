import { useRef, useState } from 'react';
import type { Context, Item } from '../features/assisted-orders/page.js';
import { api } from '../lib/api.js';
export function ServiceForm({
  item,
  menu,
  destination,
  outletId,
  done,
  working,
  connected,
}: {
  item: Item;
  menu: Context;
  destination: string;
  outletId: string;
  done: () => void;
  working: (v: boolean) => void;
  connected: boolean;
}) {
  const [target, setTarget] = useState(destination === 'pickup' ? '' : destination);
  const [details, setDetails] = useState(''),
    [date, setDate] = useState(''),
    [quantity, count] = useState(1);
  const [error, report] = useState(''),
    [busy, setBusy] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const sending = useRef(false);
  const spa = item.serviceType === 'spa';
  return (
    <form
      className="pos-service-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (sending.current || !connected) return;
        const [kind, location] = target.split('/');
        if (
          date &&
          (Date.parse(date) < Date.now() + 15 * 60000 ||
            Date.parse(date) > Date.now() + 90 * 86400000)
        )
          return report('Choose a time between 15 minutes and 90 days from now.');
        if (['concierge', 'spa'].includes(item.serviceType ?? '') && details.trim().length < 3)
          return report('Enter at least 3 characters.');
        sending.current = true;
        working(true);
        setBusy(true);
        report('');
        try {
          await api('/api/v1/staff/assisted-orders/outlets/' + outletId + '/service-requests', {
            method: 'POST',
            body: JSON.stringify({
              requestId,
              kind,
              location,
              itemId: item.id.startsWith('shortcut-') ? null : item.id,
              request: {
                type: ['maintenance', 'laundry'].includes(item.serviceType ?? '')
                  ? 'housekeeping'
                  : item.serviceType,
                details:
                  (item.name === 'Maintenance'
                    ? '[Maintenance] '
                    : item.name === 'Laundry inquiry'
                      ? '[Laundry] '
                      : '') + details.trim() || null,
                requestedFor: date ? new Date(date).toISOString() : null,
                quantity: item.serviceType === 'towels' ? quantity : null,
              },
            }),
          });
          done();
        } catch (e) {
          report(e instanceof Error ? e.message : 'Could not send service request. Try again.');
        } finally {
          working(false);
          setBusy(false);
          sending.current = false;
        }
      }}
    >
      <p>Send directly to the service team. No charge will be added to the order.</p>
      <label>
        Service destination
        <select required value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose a table or room</option>
          {menu.tables.map((t) => (
            <option key={t.id} value={'table/' + t.id}>
              Table {t.label}
            </option>
          ))}
          {menu.rooms.map((r) => (
            <option key={r.id} value={'room/' + r.id}>
              Room {r.number}
            </option>
          ))}
        </select>
      </label>
      {item.serviceType === 'towels' ? (
        <label>
          Quantity
          <input
            type="number"
            min={1}
            max={10}
            required
            disabled={busy}
            value={quantity}
            onChange={(e) => count(Number(e.target.value))}
          />
        </label>
      ) : null}
      <label>
        {spa ? 'Treatment requested' : 'Request details'}
        <textarea
          required={['concierge', 'spa'].includes(item.serviceType ?? '')}
          minLength={3}
          maxLength={1000}
          disabled={busy}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </label>
      <label>
        Preferred time · local POS time {spa ? '' : '(optional)'}
        <input
          type="datetime-local"
          required={spa}
          disabled={busy}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {(!connected || error) && (
        <p role="alert">{!connected ? 'Connect to the internet to send this request.' : error}</p>
      )}
      <button className="pos-action" disabled={busy || !connected}>
        {busy ? 'Sending…' : 'Send request'}
      </button>
    </form>
  );
}
