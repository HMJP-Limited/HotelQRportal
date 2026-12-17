import { useState } from 'react';
import { vault } from '../../desktop/bridge.js';
import { api } from '../../lib/api.js';
import { destination, type RunnerTicket } from './types.js';
import { nextStep, canSend, type DeliveryDraft } from './delivery-drafts.js';

const labels = { claim: 'Claim', out: 'On the way', delivered: 'Confirm delivered' };
export function OfflineDeliveries({
  outlet,
  user,
  tickets,
  online,
  done,
}: {
  outlet: string;
  user: string;
  tickets: RunnerTicket[];
  online: boolean;
  done: () => void;
}) {
  const key = 'hotelqr.delivery.' + user + '.' + outlet;
  const [list, set] = useState<DeliveryDraft[]>(() => JSON.parse(vault.getItem(key) ?? '[]'));
  const [message, note] = useState('');
  const [busy, wait] = useState(false);
  const save = (rows: DeliveryDraft[]) => {
    try {
      if (rows.length) vault.setItem(key, JSON.stringify(rows));
      else vault.removeItem(key);
      set(rows);
      note('');
    } catch {
      note('Storage unavailable. Verify delivery status before retrying.');
    }
  };
  async function sync() {
    wait(true);
    try {
      const rows = await api<RunnerTicket[]>(
        '/api/v1/staff/outlet/' + encodeURIComponent(outlet) + '/ready-queue',
      );
      const draft = list[0]!;
      if (!canSend(draft, rows, user) || !navigator.onLine) {
        note(
          'Assignment changed or older than 30 minutes. Review the current ticket and discard this pending action.',
        );
        return;
      }
      await api('/api/v1/staff/orders/' + encodeURIComponent(draft.id) + '/' + draft.step, {
        method: 'POST',
        body: '{}',
      });
      save(list.slice(1));
      done();
    } catch {
      note('Delivery not confirmed. Refresh and verify before retrying.');
    } finally {
      wait(false);
    }
  }
  if (online && !list.length && !message) return null;
  return (
    <section className="runner-feedback is-warning" style={{ display: 'grid', gap: 10 }}>
      <strong>Pending deliveries · {list.length}</strong>
      {!online && (
        <>
          <span>
            Saved on this device. Return to this outlet and sync within 30 minutes. Only confirmed
            server changes count.
          </span>
          {tickets.map((t) => {
            const step = nextStep(t, user);
            if (!step || list.some((d) => d.id === t.id)) return null;
            return (
              <button
                type="button"
                className="runner-button"
                key={t.id}
                disabled={busy || list.length >= 50}
                onClick={() => {
                  if (
                    step === 'delivered' &&
                    !window.confirm('Has the guest received order ' + t.number + '?')
                  )
                    return;
                  save([
                    ...list,
                    { id: t.id, at: Date.now(), revision: t.revision!, status: t.status, step },
                  ]);
                }}
              >
                Queue {labels[step]} · #{t.number} · {destination(t)}
              </button>
            );
          })}
        </>
      )}
      {list.map((d, i) => (
        <div key={d.id}>
          {labels[d.step]} · {tickets.find((t) => t.id === d.id)?.number ?? 'Review ticket'} ·{' '}
          {new Date(d.at).toLocaleTimeString()}{' '}
          {online && i === 0 && (
            <button
              className="runner-button"
              type="button"
              disabled={busy}
              onClick={() => void sync()}
            >
              Check and sync
            </button>
          )}
          <button
            type="button"
            className="runner-button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Discard this pending action?'))
                save(list.filter((item) => item !== d));
            }}
          >
            Discard
          </button>
        </div>
      ))}
      {!!message && <span role="alert">{message}</span>}
    </section>
  );
}
