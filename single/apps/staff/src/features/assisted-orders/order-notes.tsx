import { OrderTimes } from '../order-times';
import { ReasonField } from '@hotelqr/report-ui';
import { NotebookPen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import '../../desktop/profiles.css';
import './order-notes.css';

type Props = { outletId: string; reference: string };
type Details = {
  placedAt: string;
  number: string;
  outlet: string;
  timeZone: string;
  canLink: boolean;
  links: { number: string; outlet: string; kind: string; reason?: string }[];
  notes: { author: string; message: string; createdAt: string }[];
};
type Bill = {
  number: string;
  outlet: string;
  placedAt: string;
  currency: string;
  totalMinor: number;
  items: { name: string; quantity: number; options: string; notes: string }[];
};
type Review = { review: string; comparison: { original: Bill; duplicate: Bill } };

export function OrderNotes(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ops-button order-action action-notes pos-notes-open"
        disabled={!props.reference.trim() || !props.outletId}
        onClick={() => toggle(true)}
      >
        <NotebookPen size={17} aria-hidden /> Notes
      </button>
      {open &&
        createPortal(
          <NotesDialog
            key={props.reference + props.outletId}
            {...props}
            close={() => toggle(false)}
          />,
          document.body,
        )}
    </>
  );
}
function NotesDialog({ outletId, reference, close }: Props & { close: () => void }) {
  const client = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const [data, show] = useState<Details>();
  const [pending, wait] = useState(false);
  const [error, tell] = useState('');
  const [message, write] = useState('');
  const [original, choose] = useState('');
  const [reason, explain] = useState('');
  const [review, compare] = useState<Review>();
  const [done, finish] = useState(false);
  const path = '/api/v1/staff/assisted-orders/outlets/' + outletId + '/notes';
  useEffect(() => {
    const controller = new AbortController();
    ref.current?.showModal();
    void api<Details>(path, {
      method: 'POST',
      body: JSON.stringify({ reference, action: 'read' }),
      signal: controller.signal,
    })
      .then(show)
      .catch((e) => {
        if (!controller.signal.aborted) tell(e.message);
      });
    return () => controller.abort();
  }, [path, reference]);
  async function submit(action: 'comment' | 'preview' | 'confirm') {
    if (pending) return;
    wait(true);
    tell('');
    try {
      const body = JSON.stringify({
        reference,
        action,
        ...(action === 'comment'
          ? { message }
          : { original: original.trim().toUpperCase(), reason, review: review?.review }),
      });
      if (action === 'preview') compare(await api<Review>(path, { method: 'POST', body }));
      else {
        show(await api<Details>(path, { method: 'POST', body }));
        if (action === 'comment') write('');
        if (action === 'confirm') {
          compare(undefined);
          finish(true);
          void client.invalidateQueries();
        }
      }
    } catch (err) {
      tell(err instanceof Error ? err.message : 'Unable to save. Check your connection.');
      compare(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      className="pos-notes"
      aria-label="Order notes and links"
      ref={ref}
      onClose={(e) => {
        e.stopPropagation();
        close();
      }}
      onCancel={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <header>
        <strong>Order notes &amp; links</strong>
        <button type="button" disabled={pending} onClick={() => ref.current?.close()}>
          Close
        </button>
      </header>
      {!data && !error && <p>Opening order…</p>}
      {data && (
        <section>
          <strong>
            {data.outlet} · {data.number}
            <OrderTimes order={data} zone={data.timeZone} />
          </strong>
          {done && (
            <strong role="status">
              Duplicate cancelled and linked. The original payment is unchanged.
            </strong>
          )}
          {data.links.map((l) => (
            <article key={l.number}>
              {l.kind} · {l.outlet} · {l.number}
              {l.reason && <p>{l.reason}</p>}
            </article>
          ))}
          {data.canLink && (
            <details>
              <summary>Link this duplicate to a paid order</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(review ? 'confirm' : 'preview');
                }}
              >
                <small>
                  Start from the unpaid duplicate, before preparation. Only managers with access to
                  both outlets can link orders.
                </small>
                <label>
                  Paid order number
                  <input
                    required
                    maxLength={80}
                    value={original}
                    disabled={pending || !!review}
                    onChange={(e) => choose(e.target.value)}
                  />
                </label>
                <label>
                  Reason for linking
                  <ReasonField
                    category="link"
                    required
                    minLength={5}
                    maxLength={300}
                    value={reason}
                    disabled={pending || !!review}
                    onValueChange={(reasonText) => explain(reasonText)}
                  />
                </label>
                {review && (
                  <>
                    <div className="compare-bills">
                      {(['original', 'duplicate'] as const).map((key) => {
                        const b = review.comparison[key];
                        return (
                          <article key={key}>
                            <strong>
                              {key === 'original'
                                ? 'Keep paid original'
                                : 'Cancel unpaid duplicate'}
                            </strong>
                            <p>
                              {b.outlet} · {b.number}
                            </p>
                            <small>
                              <OrderTimes order={b} zone={data.timeZone} />
                            </small>
                            {b.items.map((i, index) => (
                              <p key={index}>
                                {i.quantity} × {i.name} {i.options} {i.notes}
                              </p>
                            ))}
                            <strong>
                              {b.currency} {(b.totalMinor / 100).toFixed(2)}
                            </strong>
                          </article>
                        );
                      })}
                    </div>
                    <small>
                      Confirm these are the same purchase. This cancels the unpaid entry and
                      releases its stock. No payment will move.
                    </small>
                    <button type="button" disabled={pending} onClick={() => compare(undefined)}>
                      Back to details
                    </button>
                  </>
                )}
                <button type="submit" disabled={pending}>
                  {review ? 'Cancel duplicate and link orders' : 'Compare orders'}
                </button>
              </form>
            </details>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit('comment');
            }}
          >
            <label>
              Internal comment
              <textarea
                value={message}
                disabled={pending}
                onChange={(e) => write(e.target.value)}
                rows={2}
                required
                maxLength={500}
              />
            </label>
            <small>Visible to authorised staff only. Leave out card and personal details.</small>
            <button disabled={pending || !message.trim()} type="submit">
              Add comment
            </button>
          </form>
          {data.notes.map((n, index) => (
            <article key={index}>
              <strong>{n.author}</strong> ·{' '}
              <small>
                {new Date(n.createdAt).toLocaleString('en-GB', { timeZone: data.timeZone })}
              </small>
              <p>{n.message}</p>
            </article>
          ))}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
