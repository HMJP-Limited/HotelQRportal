import { ReasonField } from '@hotelqr/report-ui';
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import type { StockBalance } from './types.js';
export function StoreOperations({
  id,
  locations,
  balances,
  onSave,
}: {
  id: string;
  locations: { key: string; name: string }[];
  balances: StockBalance[];
  onSave: () => Promise<unknown>;
}) {
  const [kind, action] = useState('receive'),
    [source, from] = useState('shared'),
    [busy, working] = useState(false),
    [notice, say] = useState('');
  const request = useRef<{ signature: string; requestId: string } | null>(null);
  return (
    <details>
      <summary>Receive packs, transfer, count or record waste</summary>
      <form
        className="catalog-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            fields = new FormData(form);
          working(true);
          say('');
          const payload = {
            kind,
            source,
            ...(kind === 'transfer' ? { destination: fields.get('destination') } : {}),
            quantity: Number(fields.get('quantity')),
            unitsPerPack: Number(fields.get('units')),
            reason: String(fields.get('reason') ?? '').trim(),
            revision: balances.find((b) => b.locationKey === source)?.revision ?? 0,
          };
          const signature = JSON.stringify(payload);
          if (request.current?.signature !== signature)
            request.current = { signature, requestId: crypto.randomUUID() };
          try {
            await api('/api/v1/admin/menu-items/' + id + '/store-operations', {
              method: 'POST',
              body: JSON.stringify({ ...payload, requestId: request.current.requestId }),
            });
            form.reset();
            action('receive');
            from('shared');
            request.current = null;
            say('Stock movement recorded.');
            await onSave();
          } catch (err) {
            say(err instanceof Error ? err.message : 'Could not save movement.');
          } finally {
            working(false);
          }
        }}
      >
        <label>
          Operation
          <select value={kind} onChange={(e) => action(e.target.value)}>
            <option value="receive">Receive delivery</option>
            <option value="transfer">Transfer stock</option>
            <option value="count">Physical count</option>
            <option value="waste">Record waste</option>
          </select>
        </label>
        <label>
          Location
          <select value={source} onChange={(e) => from(e.target.value)}>
            {locations.map((l) => (
              <option key={l.key} value={l.key}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {kind === 'transfer' && (
          <label>
            Destination
            <select name="destination" required>
              {locations
                .filter((l) => l.key !== source)
                .map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          {kind === 'count' ? 'Actual packs counted' : 'Packs or single units'}
          <input
            type="number"
            step="1"
            min={kind === 'count' ? 0 : 1}
            max="1000000"
            name="quantity"
            required
          />
        </label>
        <label>
          Units per pack
          <input
            name="units"
            type="number"
            min="1"
            max="10000"
            step="1"
            defaultValue="1"
            required
          />
        </label>
        <label>
          Reference or reason
          <ReasonField category="stock" name="reason" minLength={3} maxLength={300} required />
        </label>
        <button className="ops-button" disabled={busy}>
          Record movement
        </button>
        {notice && <p role="status">{notice}</p>}
      </form>
    </details>
  );
}
