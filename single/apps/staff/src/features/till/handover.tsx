import { ReasonField } from '@hotelqr/report-ui';
import { SplitReminder } from '../split-hub.js';
import { Corrections } from './corrections.js';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
type Ticket = {
  id: string;
  number: string;
  revision: number;
  printStatus: string | null;
  status: string;
  owner: string;
  next: string;
  since: string;
  claimedBy: string | null;
};
type Data = {
  orders: Ticket[];
  runners: { id: string; name: string }[];
  nextCursor: string | null;
};
export function Handover({ outletId, property }: { outletId: string; property: string }) {
  const base = '/api/v1/staff/outlets/' + outletId + '/handover';
  const [cursor, page] = useState(''),
    [notice, say] = useState(''),
    [busy, working] = useState(false);
  const query = useQuery({
    queryKey: ['shift-handover', currentUser()?.id, outletId, cursor],
    queryFn: () => api<Data>(base + (cursor ? '?cursor=' + cursor : '')),
    refetchInterval: 15000,
  });
  async function update(url: string, body: unknown) {
    working(true);
    say('');
    try {
      await api(url, { method: 'POST', body: JSON.stringify(body) });
      say('Order updated.');
      await query.refetch();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      working(false);
    }
  }
  return (
    <>
      <section className="assisted-panel">
        <h2>Service handover</h2>
        <SplitReminder property={property} site={outletId} />
        {notice && <p role="status">{notice}</p>}
        {query.isError && <p role="alert">Could not load service handover.</p>}
        {query.data?.orders.length === 0 && <p>No open service actions.</p>}
        {query.data?.orders.map((o) => (
          <details key={o.id}>
            <summary>
              {o.number} · {o.next} ·{' '}
              {Math.max(0, Math.floor((Date.now() - Date.parse(o.since)) / 60000))} min
            </summary>
            <p>
              {o.owner} · {o.status.replaceAll('_', ' ')} · Kitchen print{' '}
              {o.printStatus ?? 'not queued'}
            </p>
            {['dlq', 'failed'].includes(o.printStatus ?? '') && (
              <button
                className="ops-button"
                disabled={busy}
                onClick={() => void update('/api/v1/staff/orders/' + o.id + '/print/retry', {})}
              >
                Retry original kitchen ticket
              </button>
            )}
            {o.status === 'ready' && (
              <form
                className="assisted-editor"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void update(base + '/' + o.id + '/assign', {
                    runnerId: f.get('runner'),
                    reason: f.get('reason'),
                    revision: o.revision,
                  });
                }}
              >
                <label>
                  Runner
                  <select required name="runner" defaultValue={o.claimedBy ?? ''}>
                    <option value="">Select runner</option>
                    {query.data.runners.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Assignment reason
                  <ReasonField
                    category="reassignment"
                    required
                    minLength={3}
                    maxLength={200}
                    name="reason"
                  />
                </label>
                <button className="ops-button" disabled={busy}>
                  Assign runner
                </button>
              </form>
            )}
          </details>
        ))}
        <div>
          {cursor && (
            <button className="ops-button" onClick={() => page('')}>
              First page
            </button>
          )}{' '}
          {query.data?.nextCursor && (
            <button className="ops-button" onClick={() => page(query.data!.nextCursor!)}>
              More orders
            </button>
          )}
        </div>
      </section>
      <Corrections outletId={outletId} />
    </>
  );
}
