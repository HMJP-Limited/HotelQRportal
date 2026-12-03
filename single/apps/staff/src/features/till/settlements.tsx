import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
type Line = {
  id: string;
  reference: string;
  amountMinor: number;
  currency: string;
  paymentId: string | null;
  batch: string;
};
export function Settlements({ outletId }: { outletId: string }) {
  const base = '/api/v1/staff/outlets/' + outletId + '/settlements';
  const q = useQuery({
    queryKey: ['settlement', currentUser()?.id, outletId],
    queryFn: () => api<Line[]>(base),
  });
  const [notice, say] = useState(''),
    [busy, working] = useState(false);
  return (
    <details className="assisted-panel">
      <summary>Reconcile a processor statement</summary>
      <form
        className="assisted-editor"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          working(true);
          say('');
          try {
            const lines = String(f.get('lines'))
              .trim()
              .split(/\r?\n/)
              .map((row) => {
                const [reference, currency, amount, ...extra] = row.split(',').map((s) => s.trim());
                if (
                  !reference ||
                  !currency ||
                  !amount ||
                  extra.length ||
                  !/^\d+(\.\d{1,2})?$/.test(amount)
                )
                  throw Error('Use one reference, currency and gross amount per line.');
                return { reference, currency, amountMinor: Math.round(Number(amount) * 100) };
              });
            const result = await api<{ matched: number; unmatched: number }>(base, {
              method: 'POST',
              body: JSON.stringify({ provider: f.get('provider'), batch: f.get('batch'), lines }),
            });
            say(result.matched + ' matched · ' + result.unmatched + ' require review');
            await q.refetch();
          } catch (err) {
            say(err instanceof Error ? err.message : 'Could not import statement.');
          } finally {
            working(false);
          }
        }}
      >
        <label>
          Processor
          <select name="provider">
            {['paystack', 'stripe', 'flutterwave'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          Statement batch reference
          <input name="batch" required maxLength={100} />
        </label>
        <label>
          Statement rows · reference, currency, gross amount
          <textarea required name="lines" placeholder="Transaction reference, NGN, 3500.00" />
        </label>
        <button className="ops-button" disabled={busy}>
          Match statement
        </button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {q.isError && <p role="alert">Could not load previous imports.</p>}
      <ul>
        {q.data?.map((l) => (
          <li key={l.id}>
            <span>
              {l.reference} · {l.currency} {(l.amountMinor / 100).toFixed(2)}
            </span>
            <strong>{l.paymentId ? 'Matched' : 'Review'}</strong>
          </li>
        ))}
      </ul>
    </details>
  );
}
