import { ArrowRightLeft, ArrowRight, CircleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { type Results, place, price } from '../../desktop/my-orders.js';
import { api, ApiError } from '../../lib/api.js';
import { useOutletMoveAccess } from './move-outlet.js';
import './bulk-order-actions.css';

type Order = Results['orders'][number];
type Outlet = { id: string; name: string };
type Ready = { id: string; revision: number; assignment: number; total: number; paid: boolean };
type Check = Ready | { id: string; error: string };
const limit = 25;
const outletOf = (order: Order) => order.registerOutletId ?? order.outletId;

export function BulkOutletMove({
  propertyId,
  data,
  disabled,
  onSuccess,
}: {
  propertyId: string;
  data: Results;
  disabled?: boolean;
  onSuccess?: (message: string) => void;
}) {
  const { data: scope } = useOutletMoveAccess(propertyId);
  const [snapshot, setSnapshot] = useState<Order[]>();
  const outlets = scope?.destinations ?? [];
  const rows = data.orders.filter(
    (order) =>
      outlets.some((outlet) => outlet.id !== outletOf(order)) &&
      !order.portion &&
      (scope?.all || scope?.outlets.includes(outletOf(order))) &&
      !['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'].includes(order.status),
  );
  if (!rows.length && !snapshot) return null;
  return (
    <>
      <button
        className="ops-button bulk-order-action bulk-order-outlet"
        type="button"
        disabled={disabled || !rows.length}
        onClick={() => setSnapshot(rows)}
      >
        <ArrowRightLeft size={16} aria-hidden /> Move to outlet
      </button>
      {snapshot &&
        createPortal(
          <BulkOutletDialog
            propertyId={propertyId}
            outlets={outlets}
            rows={snapshot}
            labels={data.outlets}
            close={() => setSnapshot(undefined)}
            onSuccess={onSuccess}
          />,
          document.body,
        )}
    </>
  );
}

function BulkOutletDialog({
  propertyId,
  outlets,
  rows,
  labels,
  close,
  onSuccess,
}: {
  propertyId: string;
  outlets: Outlet[];
  rows: Order[];
  labels: Outlet[];
  close: () => void;
  onSuccess?: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const queryClient = useQueryClient();
  const sources = [...new Set(rows.map(outletOf))];
  const [source, setSource] = useState(sources[0] ?? '');
  const [destination, setDestination] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Check[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const eligibleRows = rows.filter((order) => outletOf(order) === source);
  const chosen = eligibleRows.filter((order) => selected.includes(order.id));
  const checks = new Map(review?.map((row) => [row.id, row]));
  const rejected = review?.filter((row) => 'error' in row) ?? [];
  const paid = review?.filter((row) => 'paid' in row && row.paid).length ?? 0;
  const ready = review?.filter((row): row is Ready => !('error' in row));
  const name = (id: string) =>
    outlets.find((outlet) => outlet.id === id)?.name ??
    labels.find((outlet) => outlet.id === id)?.name ??
    rows.find((order) => outletOf(order) === id)?.registerOutletName ??
    'Outlet';

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit() {
    if (busy || !source || !destination || !selected.length) return;
    if (review && (!ready?.length || rejected.length || reason.trim().length < 5)) return;
    const path = '/api/v1/staff/assisted-orders/bulk-move-outlet/' + propertyId;
    setBusy(true);
    setError('');
    try {
      if (ready) {
        const result = await api<{ moved: { id: string; paid: boolean; revision: number }[] }>(
          path,
          {
            method: 'POST',
            body: JSON.stringify({
              action: 'move',
              source,
              destination,
              orders: ready,
              reason: reason.trim(),
            }),
          },
        );
        void queryClient.invalidateQueries();
        onSuccess?.(
          result.moved.length +
            (result.moved.length === 1 ? ' order moved to ' : ' orders moved to ') +
            name(destination) +
            '.',
        );
        close();
      } else {
        const result = await api<{ orders: Check[] }>(path, {
          method: 'POST',
          body: JSON.stringify({ action: 'preview', source, destination, ids: selected }),
        });
        setReview(result.orders);
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Could not confirm the transfer. Refresh orders before trying again.',
      );
      if (ready) setReview(undefined);
    } finally {
      setBusy(false);
    }
  }

  const selectionLimit = Math.min(limit, eligibleRows.length);
  const fullSelection = selected.length === selectionLimit;
  return (
    <dialog
      ref={dialog}
      className="reassign-dialog bulk-outlet-dialog"
      aria-labelledby="bulk-outlet-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2 id="bulk-outlet-title">
            <ArrowRightLeft size={20} aria-hidden /> Move orders to an outlet
          </h2>
          <button
            type="button"
            className="ops-button"
            aria-label="Close"
            onClick={close}
            disabled={busy}
          >
            <X size={18} aria-hidden />
          </button>
        </header>
        {!review ? (
          <>
            <p>Choose up to {limit} orders from this page to move together.</p>
            <div className="bulk-outlet-sites">
              <label>
                From outlet
                <select
                  value={source}
                  disabled={busy}
                  onChange={(event) => {
                    setSource(event.target.value);
                    setDestination('');
                    select([]);
                    setError('');
                  }}
                >
                  {sources.map((id) => (
                    <option key={id} value={id}>
                      {name(id)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Receiving outlet
                <select
                  required
                  value={destination}
                  disabled={busy}
                  onChange={(event) => {
                    setDestination(event.target.value);
                    setError('');
                  }}
                >
                  <option value="">Choose outlet</option>
                  {outlets
                    .filter(({ id }) => id !== source)
                    .map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </>
        ) : (
          <p className="bulk-outlet-route">
            <b>{name(source)}</b>
            <ArrowRight size={16} aria-label="to" />
            <b>{name(destination)}</b>
          </p>
        )}
        <div className="bulk-outlet-count">
          <strong>
            {review
              ? chosen.length - rejected.length + ' ready · ' + rejected.length + ' ineligible'
              : selected.length + ' of ' + limit + ' selected'}
          </strong>
          {!review && (
            <button
              className="ops-button"
              type="button"
              disabled={busy}
              onClick={() =>
                select(fullSelection ? [] : eligibleRows.slice(0, limit).map(({ id }) => id))
              }
            >
              {fullSelection ? 'Clear selection' : 'Select ' + selectionLimit}
            </button>
          )}
        </div>
        <div
          className="bulk-outlet-list"
          aria-label={review ? 'Transfer review' : 'Orders on this page'}
        >
          {(review ? chosen : eligibleRows).map((order) => {
            const check = checks.get(order.id);
            const verified = check && !('error' in check) ? check : undefined;
            const payment = verified
              ? verified.paid
                ? 'Paid'
                : 'Unpaid'
              : order.paymentState === 'paid'
                ? 'Paid'
                : order.dueMinor === 0
                  ? 'No balance'
                  : order.dueMinor < order.totalMinor
                    ? 'Partially paid'
                    : 'Unpaid';
            return (
              <label key={order.id} className="bulk-outlet-row">
                {!review && (
                  <input
                    type="checkbox"
                    checked={selected.includes(order.id)}
                    disabled={busy || (!selected.includes(order.id) && selected.length >= limit)}
                    onChange={(event) =>
                      select(
                        event.target.checked
                          ? [...selected, order.id]
                          : selected.filter((id) => id !== order.id),
                      )
                    }
                  />
                )}
                <span>
                  <strong>#{order.number}</strong>
                  <small>
                    {place(order)}
                    {order.staffName && ' · ' + order.staffName}
                  </small>
                  {check && 'error' in check && (
                    <small className="bulk-outlet-error">
                      <CircleAlert size={14} aria-hidden /> {check.error}
                    </small>
                  )}
                </span>
                <span className="bulk-outlet-total">
                  <strong>{price(order, verified?.total)}</strong>
                  <small>{payment}</small>
                </span>
              </label>
            );
          })}
        </div>
        {review && (
          <>
            <p>
              Order details and staff credit stay with each order.{' '}
              {paid > 0 &&
                ' For paid orders, payment, till and fulfillment records stay at the original outlet.'}
            </p>
            {rejected.length ? (
              <button
                className="ops-button"
                type="button"
                onClick={() => {
                  select(ready?.map(({ id }) => id) ?? []);
                  setReview(undefined);
                }}
              >
                Remove ineligible orders
              </button>
            ) : (
              <label>
                Transfer reason
                <input
                  required
                  minLength={5}
                  maxLength={200}
                  value={reason}
                  disabled={busy}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {review && (
            <button
              type="button"
              className="ops-button"
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                setError('');
              }}
            >
              Edit selection
            </button>
          )}
          <button
            className="ops-button is-primary"
            disabled={
              busy ||
              !destination ||
              !chosen.length ||
              !!rejected.length ||
              (!!review && reason.trim().length < 5)
            }
          >
            {busy
              ? review
                ? 'Moving…'
                : 'Checking…'
              : review
                ? 'Move ' + chosen.length + (chosen.length === 1 ? ' order' : ' orders')
                : 'Review transfers'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
