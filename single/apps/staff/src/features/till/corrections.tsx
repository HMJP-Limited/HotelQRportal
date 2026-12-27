import { ReasonField } from '@hotelqr/report-ui';
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
type Receipt = {
  id: string;
  number: string;
  currency: string;
  paymentMethod: string;
  status: string;
  totalMinor: number;
  items: { id: string; name: string; quantity: number; lineMinor: number }[];
  actions: { id: string; action: string; amountMinor: number; status: string }[];
  cashCollected: number;
  cashRefunded: number;
};
export function Corrections({ outletId }: { outletId: string }) {
  const [receipt, load] = useState<Receipt | null>(null),
    [busy, working] = useState(false),
    [notice, say] = useState('');
  const key = useRef({ signature: '', id: '' });
  async function find(number: string) {
    const result = await api<Receipt>(
      '/api/v1/staff/outlets/' +
        outletId +
        '/handover/receipt?number=' +
        encodeURIComponent(number),
    );
    load(result);
  }
  return (
    <section className="assisted-panel">
      <h2>Receipt corrections</h2>
      <form
        className="assisted-editor"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = String(new FormData(e.currentTarget).get('number'));
          working(true);
          load(null);
          say('');
          try {
            await find(n);
          } catch (err) {
            say(err instanceof Error ? err.message : 'Receipt unavailable.');
          } finally {
            working(false);
          }
        }}
      >
        <label>
          Receipt number
          <input name="number" maxLength={100} required />
        </label>
        <button className="ops-button" disabled={busy}>
          Find receipt
        </button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {receipt && (
        <>
          <strong>
            {receipt.number} · {receipt.paymentMethod.replaceAll('_', ' ')} · {receipt.currency}{' '}
            {(receipt.totalMinor / 100).toFixed(2)}
          </strong>
          <p>
            Cash received {(receipt.cashCollected / 100).toFixed(2)} · Cash refunded{' '}
            {(receipt.cashRefunded / 100).toFixed(2)}
          </p>
          <ul>
            {receipt.actions.map((a) => (
              <li key={a.id}>
                {a.action} · {a.status} <span>{(a.amountMinor / 100).toFixed(2)}</span>
              </li>
            ))}
          </ul>
          {['completed', 'delivered', 'completed_with_comp'].includes(receipt.status) && (
            <form
              className="assisted-editor"
              onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const line = String(data.get('line') ?? '');
                const body = {
                  action: 'refund',
                  reason: String(data.get('reason') ?? '').trim(),
                  ...(line
                    ? { correctionLineId: line, stockDisposition: data.get('disposition') }
                    : {}),
                };
                const signature = JSON.stringify([receipt.id, body]);
                if (key.current.signature !== signature)
                  key.current = { signature, id: crypto.randomUUID() };
                working(true);
                say('');
                try {
                  const res = await api<{ status: string }>(
                    '/api/v1/staff/orders/' + receipt.id + '/manager-action',
                    {
                      method: 'POST',
                      headers: { 'Idempotency-Key': key.current.id },
                      body: JSON.stringify(body),
                    },
                  );
                  say('Refund request ' + res.status + '.');
                  await find(receipt.number);
                } catch (err) {
                  say(err instanceof Error ? err.message : 'Could not submit correction.');
                } finally {
                  working(false);
                }
              }}
            >
              <label>
                Refund scope
                <select name="line">
                  <option value="">Entire bill</option>
                  {receipt.paymentMethod !== 'room_charge' &&
                    receipt.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.quantity} × {i.name} · {(i.lineMinor / 100).toFixed(2)}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Stock handling for selected item
                <select name="disposition">
                  <option value="none">No stock adjustment</option>
                  <option value="discard">Discard served product</option>
                  <option value="return">Return fulfilled units to stock</option>
                </select>
              </label>
              <label>
                Reason
                <ReasonField
                  category="finance"
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                />
              </label>
              <button className="ops-button" disabled={busy}>
                Submit refund for approval
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
