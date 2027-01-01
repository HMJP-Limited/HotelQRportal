import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { hasAllergy, type Ticket } from './types';

export const steps = [
  { from: 'placed', to: 'accepted', label: 'Accept' },
  { from: 'accepted', to: 'preparing', label: 'Start preparing' },
  { from: 'preparing', to: 'ready', label: 'Mark ready' },
] as const;
type Step = (typeof steps)[number];
export type Batch = { step: Step; tickets: Ticket[] };
export function eligible(t: Ticket) {
  return steps.some((s) => s.from === t.status) && t.items.length > 0 && !hasAllergy(t);
}
export const version = (t: Ticket) =>
  JSON.stringify([t.id, t.status, t.revision, t.notes, t.items]);

export function useBulk(outlet: string, account: string) {
  const client = useQueryClient();
  const [progress, show] = useState('');
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ step, tickets }: Batch) => {
      show('Checking tickets…');
      const live = await api<Ticket[]>('/api/v1/staff/outlet/' + outlet + '/kds');
      const byId = new Map(live.map((t) => [t.id, t]));
      const issues: string[] = [];
      let saved = 0;
      for (const [index, t] of tickets.entries()) {
        if (!navigator.onLine || currentUser()?.id !== account) {
          issues.push(
            'Not sent: ' +
              tickets
                .slice(index)
                .map((t) => t.number)
                .join(', '),
          );
          break;
        }
        const row = byId.get(t.id);
        if (!row || !eligible(row) || row.status !== step.from || version(row) !== version(t)) {
          issues.push('#' + t.number + ' changed or left the queue');
          continue;
        }
        show(step.label + ' · ' + (index + 1) + ' of ' + tickets.length);
        const url = '/api/v1/staff/orders/' + t.id;
        try {
          if (step.to === 'accepted') await api(url + '/accept', { method: 'POST' });
          else
            await api(url + '/status', {
              method: 'PATCH',
              body: JSON.stringify({ status: step.to }),
            });
          saved++;
        } catch (e) {
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            issues.push('#' + t.number + ' declined (' + e.status + ')');
          } else {
            issues.push('#' + t.number + ' unconfirmed. Refresh before retrying.');
            if (index + 1 < tickets.length)
              issues.push(
                'Not sent: ' +
                  tickets
                    .slice(index + 1)
                    .map((t) => t.number)
                    .join(', '),
              );
            break;
          }
        }
      }
      return {
        issues,
        summary: step.label + ' · ' + saved + ' of ' + tickets.length + ' confirmed.',
      };
    },
    onSettled: async () => {
      await Promise.all(
        [
          ['kds', outlet],
          ['staff-outlets'],
          ['kitchen-ops', account, outlet],
          ['kitchen-day', account, outlet],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
  const { data, isPending, isError, reset } = mutation;
  const warning = isError || Boolean(data?.issues.length);
  const feedback = !mutation.isIdle && (
    <div
      className={'kitchen-feedback ' + (warning ? 'is-warning' : 'is-success')}
      role={warning ? 'alert' : 'status'}
    >
      <span>
        {isPending
          ? progress
          : isError
            ? 'Could not check the current queue. No bulk actions sent.'
            : data?.summary}{' '}
        {data?.issues.join(' · ')}
      </span>
      {!isPending && (
        <button className="kitchen-button" onClick={reset}>
          Dismiss
        </button>
      )}
    </div>
  );
  return { feedback, isPending, submit: mutation.mutate, reset };
}

export function BulkReview({
  batch,
  cancel,
  submit,
  busy,
}: {
  batch: Batch;
  cancel: () => void;
  submit: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const { step, tickets } = batch;
  return (
    <dialog
      className="kitchen-dialog"
      aria-label="Review selected tickets"
      ref={ref}
      onCancel={cancel}
    >
      <header>
        <h2>
          {step.label} · {tickets.length} selected
        </h2>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) submit();
        }}
      >
        <p>
          {step.to === 'ready'
            ? 'Confirm every item at every station is ready for pickup.'
            : step.to === 'accepted'
              ? 'Accepted tickets follow the usual automatic printing settings.'
              : 'This starts preparation for each whole ticket.'}
        </p>
        <div className="kds-review">
          {tickets.map((t) => (
            <div key={t.id}>
              <strong>#{t.number}</strong> {t.notes}
              {t.items.map((i) => (
                <div key={i.id}>
                  {i.quantity} × {i.menuItemSnapshot.name || 'Item'} {i.menuItemSnapshot.notes}
                </div>
              ))}
            </div>
          ))}
        </div>
        <footer>
          <button type="button" className="kitchen-button" onClick={cancel}>
            Cancel
          </button>
          <button className="kitchen-button is-primary" disabled={busy}>
            Confirm {step.label.toLowerCase()}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
