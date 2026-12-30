import { OrderTimes } from '../order-times';
import { printMerged, type MergedDocument } from './merged-document.js';
import { Banknote, Merge } from 'lucide-react';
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
  placedAt?: string;
  outletId?: string;
  split?: boolean;
  breakfast?: boolean;
  diningCheckId?: string | null;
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
  const [merge, mode] = useState(false),
    [shared, setShared] = useState(''),
    [search, find] = useState('');
  const [receipt, setReceipt] = useState<MergedDocument>(),
    [printed, setPrinted] = useState(false);
  const [printing, setPrinting] = useState(false);
  async function print(document: MergedDocument, copy: boolean) {
    setPrinting(true);
    try {
      tell((await printMerged(document, copy)) || 'Check the printer.');
      if (document.collectedAt) setPrinted(true);
    } catch {
      tell('Could not print. Check printer history before retrying.');
    } finally {
      setPrinting(false);
    }
  }
  async function recover() {
    setPrinting(true);
    try {
      const prior = await api<MergedDocument>(
        '/api/v1/staff/outlets/' +
          outletId +
          '/manual-payments/merged-receipt?number=' +
          encodeURIComponent(search.trim()),
      );
      setReceipt(prior);
      setPrinted(true);
      show('saved');
      tell('Historical receipt copy. Check the order history for subsequent changes.');
    } catch {
      tell('No matching receipt. Use an original order number and check your outlet access.');
    } finally {
      setPrinting(false);
    }
  }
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
  const busy = stage === 'saving' || printing;
  const site = chosen[0]?.outletId || outletId;
  const outletName = (b: Bill) =>
    outlets?.find((o) => o.id === b.outletId)?.name || b.destination || 'Guest order';
  const compatible = (b: Bill) =>
    !chosen.length || (b.currency === unit && (!merge || b.method === chosen[0]?.method));
  const guestCheck: MergedDocument = {
    batchId: batch,
    outletId: site,
    currency: unit || 'NGN',
    totalMinor: total,
    method: shiftId ? 'cash_on_delivery' : chosen[0]?.method || '',
    lines: chosen.map((b) => ({
      placedAt: b.placedAt,
      number: b.number,
      amountMinor: b.dueMinor,
      outlet: outletName(b),
    })),
  };
  function load(id: string, single = merge) {
    setReceipt(undefined);
    setPrinted(false);
    setShared('');
    find('');
    pickOutlet(id);
    setEntries(
      available
        .filter((b) => (single ? !b.breakfast && !b.diningCheckId : !outlets || b.outletId === id))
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
  function open(single = false) {
    mode(single);
    load(
      outlets?.find((o) => available.filter((b) => b.outletId === o.id).length >= 2)?.id ??
        defaultOutlet,
      single,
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
    if (busy || !verified || chosen.length < 2 || disabled) return;
    show('saving');
    tell('');
    const lines = chosen.map((b) => ({
      orderId: b.id,
      revision: b.revision,
      amountMinor: b.dueMinor,
      ...(shiftId
        ? { requestId: b.requestId }
        : {
            expectedMethod: b.method,
            reference: merge ? undefined : refs[b.id]?.trim() || undefined,
          }),
    }));
    if (merge && ((!shiftId && !shared.trim()) || chosen.some((b) => !compatible(b)))) {
      show('review');
      verify(false);
      return;
    }
    let result: { drawerFailed?: boolean; receipt?: MergedDocument; repeated?: boolean };
    try {
      result = await api(
        '/api/v1/staff/outlets/' +
          (merge ? site : outletId) +
          (shiftId
            ? '/till/bulk-collect'
            : breakfast
              ? '/manual-payments/bulk-breakfast-confirm'
              : '/manual-payments/bulk-confirm'),
        {
          method: 'POST',
          body: JSON.stringify({
            batchId: batch,
            singlePayer: merge ? (shiftId ? true : shared.trim()) : undefined,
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
    if (merge) {
      if (!result.receipt) {
        show('uncertain');
        tell('Check the receipt before taking another payment.');
        return;
      }
      setReceipt(result.receipt);
      if (!result.repeated) {
        const status = await printMerged(result.receipt, false, true).catch(
          () => 'Payment saved. Check the printer before reprinting. Do not collect again.',
        );
        if (status) notes.add(status);
        if (status?.startsWith('Submitted')) setPrinted(true);
      }
      if (result.repeated) setPrinted(true);
      if (result.repeated)
        notes.add('This payment was previously recorded. No further payment was taken.');
    } else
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
        onClick={() => open()}
        disabled={disabled || (!outlets && available.length < 2)}
      >
        <Banknote size={16} aria-hidden /> Bulk Pay
      </button>
      {!breakfast && (
        <button
          type="button"
          className="ops-button bulk-order-action bulk-order-merge"
          disabled={disabled}
          onClick={() => open(true)}
        >
          <Merge size={16} aria-hidden /> Merge &amp; pay
        </button>
      )}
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
              if (busy || chosen.length < 2) return;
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
                  {merge
                    ? stage === 'saved'
                      ? 'Payment receipt'
                      : 'Merge & pay'
                    : stage === 'saved'
                      ? 'Payments recorded'
                      : stage === 'pick'
                        ? 'Select bills'
                        : 'Review payments'}
                </h2>
                {receipt ? (
                  <small>
                    {receipt.hotel} · {receipt.lines.length} orders ·{' '}
                    {receipt.method === 'manual_pos'
                      ? 'POS'
                      : receipt.method === 'manual_transfer'
                        ? 'Bank transfer'
                        : 'Cash'}
                  </small>
                ) : (
                  <small>
                    {shiftId ? 'Cash · open till' : 'POS & bank transfer'} · {chosen.length}{' '}
                    selected {unit && ' · ' + amount(total, unit)}
                  </small>
                )}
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
              {receipt ? (
                <div>
                  <h3>Paid once · {amount(receipt.totalMinor, receipt.currency)}</h3>
                  <p>
                    {receipt.reference && (
                      <>
                        Reference <strong>{receipt.reference}</strong> ·{' '}
                      </>
                    )}
                    {new Date(receipt.collectedAt!).toLocaleString('en-GB', {
                      timeZone: receipt.zone,
                    })}
                  </p>
                  <small>Payment ID {receipt.batchId}</small>
                  {receipt.lines.map((l) => (
                    <div key={l.number} className="batch-line">
                      <b>
                        {l.outlet} · #{l.number}
                      </b>
                      {amount(l.amountMinor, receipt.currency)}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="ops-button is-primary"
                    disabled={busy}
                    onClick={() => void print(receipt, printed)}
                  >
                    {printed ? 'Reprint receipt' : 'Print combined receipt'}
                  </button>
                </div>
              ) : (
                <>
                  {merge && stage === 'pick' && (
                    <>
                      <p>
                        Select 2–25 guest orders with the same currency and method. Pay one total.
                        Each order keeps its staff and outlet.{' '}
                        {shiftId ? 'Cash must use this till.' : 'Use the open till for cash.'}
                      </p>
                      <label>
                        Find an order
                        <input
                          type="search"
                          placeholder="Order, record ID or room"
                          value={search}
                          onChange={(e) => find(e.target.value)}
                        />
                      </label>
                      {search.trim() && (
                        <button
                          type="button"
                          disabled={busy}
                          className="ops-button"
                          onClick={() => void recover()}
                        >
                          Find previous receipt by order number
                        </button>
                      )}
                      {!entries.length && (
                        <p>
                          No eligible orders here. Shared dining checks and breakfast deliveries
                          have separate payment flows.
                        </p>
                      )}
                    </>
                  )}
                  {outlets && !merge && (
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
                  {!merge && stage === 'pick' && (
                    <p>
                      Select 2–25 bills in one currency. Each outstanding balance must be paid in
                      full. Handle shared checks separately.
                    </p>
                  )}
                  {!merge && stage === 'pick' && (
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
                  {(stage === 'pick'
                    ? entries.filter(
                        (b) =>
                          !merge ||
                          [b.number, b.dailyNumber, b.destination, outletName(b)]
                            .join(' ')
                            .toLowerCase()
                            .includes(search.trim().toLowerCase()),
                      )
                    : chosen
                  ).map((b) => {
                    const checked = selected.includes(b.id);
                    return (
                      <div key={b.id} className="batch-line">
                        <label>
                          {stage === 'pick' && (
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && (chosen.length >= 25 || !compatible(b))}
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
                              {merge && outlets && outletName(b) + ' · '}#{b.number}{' '}
                              <SplitLabel bill={b} />
                              {b.placedAt && <OrderTimes order={b} />}
                              {b.dailyNumber && (
                                <>
                                  <br />
                                  <span className="record-label">Record ID:</span> {b.dailyNumber}
                                </>
                              )}
                            </strong>
                            <small>
                              {b.destination} ·{' '}
                              {shiftId
                                ? 'Cash'
                                : paymentLabels[b.method as keyof typeof paymentLabels]}
                            </small>
                          </span>
                          <b>{amount(b.dueMinor, b.currency)}</b>
                        </label>
                        {!merge && checked && !shiftId && stage === 'review' && (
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
                  {merge && stage === 'review' && (
                    <>
                      <h3>One payment · {amount(total, unit!)}</h3>
                      <button
                        className="ops-button"
                        type="button"
                        disabled={busy}
                        onClick={() => void print(guestCheck, false)}
                      >
                        Print combined guest check
                      </button>
                      {!shiftId && (
                        <label>
                          Single receipt or transfer reference
                          <input
                            required
                            minLength={4}
                            maxLength={80}
                            pattern="[a-zA-Z0-9][a-zA-Z0-9.\/_\-]+"
                            value={shared}
                            onChange={(e) => {
                              setShared(e.target.value);
                              verify(false);
                            }}
                          />
                        </label>
                      )}
                    </>
                  )}
                  {stage === 'review' && (
                    <label className="batch-confirm">
                      <input
                        type="checkbox"
                        checked={verified}
                        onChange={(e) => verify(e.target.checked)}
                      />
                      {merge
                        ? 'I have verified one ' +
                          (shiftId
                            ? 'cash payment'
                            : chosen[0]?.method === 'manual_pos'
                              ? 'approved POS payment'
                              : 'bank credit') +
                          ' for ' +
                          amount(total, unit!) +
                          ' covering every listed check.'
                        : shiftId
                          ? 'I counted the cash and received the full amount for every selected bill.'
                          : 'I verified each bank credit or approved terminal receipt. Blank references will use an internal ID.'}
                    </label>
                  )}
                </>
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
                  disabled={
                    busy || !!disabled || chosen.length < 2 || (stage !== 'pick' && !verified)
                  }
                  type="submit"
                >
                  {stage === 'pick'
                    ? merge
                      ? 'Review combined check'
                      : 'Review payments'
                    : stage === 'uncertain'
                      ? 'Retry same batch'
                      : busy
                        ? 'Saving…'
                        : merge
                          ? 'Record one payment'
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
