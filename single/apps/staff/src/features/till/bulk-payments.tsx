import { Banknote } from 'lucide-react';
import { SplitLabel } from './split-label.js';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api.js';
import { paymentLabels } from '../payment-filter.js';
import { automaticReceipt, PrintOrder } from '../assisted-orders/print-order.js';
import './bulk-payments.css';
import '../assisted-orders/bulk-order-actions.css';

type Bill = {
  outletId?: string;
  split?: boolean;
  id: string;
  number: string;
  dailyNumber?: string;
  destination?: string;
  dueMinor: number;
  revision: number;
  method?: string;
  currency?: string;
};
type Entry = Bill & { requestId: string; currency: string };
type Props = {
  outletId: string;
  outlets?: { id: string; name: string }[];
  bills: Bill[];
  breakfast?: boolean;
  shiftId?: string;
  currency?: string;
  disabled?: boolean;
  complete?: () => void;
};

export function BulkPayments({
  outletId: defaultOutlet,
  outlets,
  bills,
  shiftId,
  currency,
  disabled,
  complete,
  breakfast,
}: Props) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [outletId, pickOutlet] = useState(defaultOutlet);
  const [batch, setBatch] = useState(''),
    [entries, setEntries] = useState<Entry[]>([]),
    [selected, select] = useState<string[]>([]),
    [refs, edit] = useState<Record<string, string>>({});
  const [stage, show] = useState<'pick' | 'review' | 'saving' | 'saved' | 'uncertain'>('pick');
  const [message, tell] = useState('');
  const [verified, verify] = useState(false);
  const available = bills.filter(
    (b) =>
      b.dueMinor > 0 && (shiftId || b.method === 'manual_pos' || b.method === 'manual_transfer'),
  );
  const chosen = entries.filter((b) => selected.includes(b.id));
  const total = chosen.reduce((s, b) => s + b.dueMinor, 0);
  const unit = chosen[0]?.currency;
  const amount = (n: number, code: string) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency: code }).format(n / 100);
  const busy = stage === 'saving';
  function load(id: string) {
    pickOutlet(id);
    setEntries(
      available
        .filter((b) => !outlets || b.outletId === id)
        .map((b) => ({
          ...b,
          currency: b.currency || currency || 'NGN',
          requestId: crypto.randomUUID(),
        })),
    );
    select([]);
    edit({});
    show('pick');
    tell('');
    verify(false);
    setBatch(crypto.randomUUID());
  }
  function open() {
    load(
      outlets?.find((o) => available.filter((b) => b.outletId === o.id).length >= 2)?.id ??
        defaultOutlet,
    );
    dialog.current?.showModal();
  }
  const invalidate = () =>
    client.invalidateQueries({
      predicate: (q) =>
        [
          'breakfast',
          'breakfast-documents',
          'cashier-till',
          'manual-bills',
          'balance-cash',
          'balance-manual',
          'personal-orders',
          'management-orders',
          'dashboard-live',
        ].includes(String(q.queryKey[0])),
    });
  async function record() {
    if (busy || !verified || chosen.length < 2) return;
    show('saving');
    tell('');
    const lines = chosen.map((b) => ({
      orderId: b.id,
      revision: b.revision,
      amountMinor: b.dueMinor,
      ...(shiftId
        ? { requestId: b.requestId }
        : { expectedMethod: b.method, reference: refs[b.id]?.trim() || undefined }),
    }));
    let result: { drawerFailed?: boolean };
    try {
      result = await api(
        '/api/v1/staff/outlets/' +
          outletId +
          (shiftId
            ? '/till/bulk-collect'
            : breakfast
              ? '/manual-payments/bulk-breakfast-confirm'
              : '/manual-payments/bulk-confirm'),
        {
          method: 'POST',
          body: JSON.stringify({
            batchId: batch,
            shiftId,
            currency: unit,
            verified: true,
            totalMinor: total,
            lines,
          }),
        },
      );
    } catch (err) {
      if (err instanceof ApiError && [400, 401, 403, 404, 409, 422, 429].includes(err.status)) {
        show('review');
        verify(false);
        tell(
          err.message + ' No new payments were saved by this attempt. Refresh before trying again.',
        );
      } else {
        show('uncertain');
        tell(
          'Payment status unknown. Check the bills before collecting again. Retry only to check or finish this exact batch.',
        );
      }
      void invalidate();
      return;
    }
    const notes = new Set<string>();
    if (result.drawerFailed) notes.add('Check the cash drawer.');
    for (const b of chosen) {
      const text = await automaticReceipt(
        outletId,
        b.id,
        shiftId ? 'cash:' + b.requestId : 'manual:' + b.id,
      ).catch(() => 'Check the printer before reprinting.');
      if (text) notes.add(text);
    }
    tell([...notes].join(' '));
    show('saved');
    complete?.();
    void invalidate();
  }
  return (
    <>
      <button
        type="button"
        className="ops-button bulk-order-action bulk-order-pay"
        onClick={open}
        disabled={disabled || (!outlets && available.length < 2)}
      >
        <Banknote size={16} aria-hidden /> {breakfast ? 'Bulk mark paid' : 'Bulk payments'}
      </button>
      {createPortal(
        <dialog
          className="payment-batch"
          ref={dialog}
          aria-labelledby={'batch-heading-' + (shiftId || outletId)}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => {
            setEntries([]);
            select([]);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (stage === 'pick') {
                show('review');
                verify(false);
                tell('');
              } else if (stage === 'review' || stage === 'uncertain') void record();
            }}
          >
            <header>
              <div>
                <h2 id={'batch-heading-' + (shiftId || outletId)}>
                  {stage === 'saved'
                    ? 'Payments recorded'
                    : stage === 'pick'
                      ? 'Select bills'
                      : 'Review payments'}
                </h2>
                <small>
                  {shiftId ? 'Cash · open till' : 'POS & bank transfer'} · {chosen.length} selected{' '}
                  {unit && ' · ' + amount(total, unit)}
                </small>
              </div>
              <button
                className="ops-button"
                type="button"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                Close
              </button>
            </header>
            <div className="batch-lines">
              {outlets && (
                <label>
                  Service outlet
                  <select
                    value={outletId}
                    disabled={stage !== 'pick'}
                    onChange={(e) => load(e.target.value)}
                  >
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <small>{entries.length} eligible · Use the open till for cash.</small>
                </label>
              )}
              {stage === 'pick' && (
                <p>
                  Select 2–25 bills in one currency. Each outstanding balance must be paid in full.
                  Handle shared checks separately.
                </p>
              )}
              {stage === 'pick' && (
                <button
                  type="button"
                  className="ops-button"
                  disabled={entries.length < 2}
                  onClick={() =>
                    select(
                      selected.length
                        ? []
                        : entries
                            .filter((e) => e.currency === entries[0]?.currency)
                            .slice(0, 25)
                            .map((e) => e.id),
                    )
                  }
                >
                  {selected.length
                    ? 'Clear selection'
                    : entries.length > 25
                      ? 'Select first 25'
                      : 'Select all in ' + (entries[0]?.currency ?? '')}
                </button>
              )}
              {(stage === 'pick' ? entries : chosen).map((b) => {
                const checked = selected.includes(b.id);
                return (
                  <div key={b.id} className="batch-line">
                    <label>
                      {stage === 'pick' && (
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={
                            !checked && (chosen.length >= 25 || (!!unit && b.currency !== unit))
                          }
                          onChange={(e) =>
                            select(
                              e.target.checked
                                ? [...selected, b.id]
                                : selected.filter((id) => id !== b.id),
                            )
                          }
                        />
                      )}
                      <span>
                        <strong>
                          #{b.number} <SplitLabel bill={b} />
                          {b.dailyNumber && (
                            <>
                              <br />
                              <span className="record-label">Record ID:</span> {b.dailyNumber}
                            </>
                          )}
                        </strong>
                        <small>
                          {b.destination} ·{' '}
                          {shiftId ? 'Cash' : paymentLabels[b.method as keyof typeof paymentLabels]}
                        </small>
                      </span>
                      <b>{amount(b.dueMinor, b.currency)}</b>
                    </label>
                    {checked && !shiftId && stage === 'review' && (
                      <label>
                        Reference (optional)
                        <input
                          type="text"
                          minLength={4}
                          maxLength={80}
                          pattern="[a-zA-Z0-9][a-zA-Z0-9.\/_\-]+"
                          title="4–80 letters, numbers, dots, underscores, hyphens or slashes"
                          value={refs[b.id] ?? ''}
                          onChange={(e) => edit({ ...refs, [b.id]: e.target.value })}
                        />
                      </label>
                    )}
                    {stage === 'saved' && (
                      <PrintOrder outletId={outletId} reference={b.id} label="Print receipt" />
                    )}
                  </div>
                );
              })}
              {stage === 'review' && (
                <label className="batch-confirm">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => verify(e.target.checked)}
                  />
                  {shiftId
                    ? 'I counted the cash and received the full amount for every selected bill.'
                    : 'I verified each bank credit or approved terminal receipt. Blank references will use an internal ID.'}
                </label>
              )}
              {message && <p role="alert">{message}</p>}
            </div>
            {stage !== 'saved' && (
              <footer>
                {stage === 'review' && (
                  <button
                    type="button"
                    className="ops-button"
                    onClick={() => {
                      show('pick');
                      tell('');
                    }}
                  >
                    Edit selection
                  </button>
                )}
                <button
                  className="ops-button is-primary"
                  disabled={busy || chosen.length < 2 || (stage !== 'pick' && !verified)}
                  type="submit"
                >
                  {stage === 'pick'
                    ? 'Review payments'
                    : stage === 'uncertain'
                      ? 'Retry same batch'
                      : busy
                        ? 'Saving…'
                        : 'Record ' + chosen.length + ' payments'}
                </button>
              </footer>
            )}
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
