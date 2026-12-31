import { ReasonField } from '@hotelqr/report-ui';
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
type ReviewRow = Pick<Order, 'id' | 'number' | 'totalMinor' | 'currency' | 'table' | 'room'> &
  Partial<Pick<Order, 'staffName' | 'dueMinor' | 'paymentState'>>;
type Review = { orders: Check[]; matches?: ReviewRow[] };
type SelectionScope = { filters: Record<string, string>; view: 'mine' | 'management' };
const outletOf = (order: Order) => order.registerOutletId ?? order.outletId;

export function BulkOutletMove({
  propertyId,
  data,
  filters,
  view,
  disabled,
  onSuccess,
}: {
  propertyId: string;
  data: Results;
  disabled?: boolean;
  onSuccess?: (message: string) => void;
} & SelectionScope) {
  const { data: scope } = useOutletMoveAccess(propertyId);
  const [snapshot, setSnapshot] = useState<Order[]>();
  const outlets = scope?.destinations ?? [];
  const sources = data.outlets.filter(
    (outlet) =>
      (!filters.outletId || filters.outletId === outlet.id) &&
      (scope?.all || scope?.outlets.includes(outlet.id)) &&
      outlets.some((destination) => destination.id !== outlet.id),
  );
  const rows = data.orders.filter(
    (order) =>
      sources.some((outlet) => outlet.id === outletOf(order)) &&
      !order.portion &&
      !['cart_pending', 'cancelled', 'voided', 'expired', 'refunded'].includes(order.status),
  );
  if (!sources.length && !snapshot) return null;
  return (
    <>
      <button
        className="ops-button bulk-order-action bulk-order-outlet"
        type="button"
        disabled={disabled || !sources.length}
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
            sources={sources}
            filters={filters}
            view={view}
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
  sources,
  filters,
  view,
  labels,
  close,
  onSuccess,
}: {
  propertyId: string;
  outlets: Outlet[];
  rows: Order[];
  sources: Outlet[];
  labels: Outlet[];
  close: () => void;
  onSuccess?: (message: string) => void;
} & SelectionScope) {
  const dialog = useRef<HTMLDialogElement>(null);
  const queryClient = useQueryClient();
  const [source, setSource] = useState(rows[0] ? outletOf(rows[0]) : (sources[0]?.id ?? ''));
  const [allMatching, selectAllMatching] = useState(false);
  const [destination, setDestination] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState<Review>();
  const [excluded, setExcluded] = useState(() => new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const eligibleRows = rows.filter((order) => outletOf(order) === source);
  const chosen = eligibleRows.filter((order) => selected.includes(order.id));
  const checks = new Map(review?.orders.map((row) => [row.id, row]));
  const included = review?.orders.filter(({ id }) => !excluded.has(id));
  const rejected = included?.filter((row) => 'error' in row) ?? [];
  const ready = included?.filter((row): row is Ready => !('error' in row));
  const paid = ready?.some((row) => row.paid);
  const excludedCount = (review?.orders.length ?? 0) - (included?.length ?? 0);
  const shown = review
    ? (review.matches ?? chosen).filter((row) => checks.has(row.id))
    : eligibleRows;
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
    if (busy || !source || !destination || (!allMatching && !selected.length)) return;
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
        const result = await api<Review>(path, {
          method: 'POST',
          body: JSON.stringify(
            allMatching
              ? { action: 'preview-all', source, destination, view, filters }
              : { action: 'preview', source, destination, ids: selected },
          ),
        });
        setReview(result);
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

  const fullSelection = selected.length === eligibleRows.length;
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
            <p>
              Choose orders on this page or select all orders that match the current filters at the
              source outlet.
            </p>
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
                    selectAllMatching(false);
                    setExcluded(new Set());
                    setError('');
                  }}
                >
                  {sources.map((outlet) => (
                    <option key={outlet.id} value={outlet.id}>
                      {outlet.name}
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
          <strong role="status">
            {review
              ? (ready?.length ?? 0) +
                ' ready · ' +
                rejected.length +
                ' ineligible' +
                (excludedCount ? ' · ' + excludedCount + ' excluded' : '')
              : allMatching
                ? 'All matching orders selected'
                : selected.length + ' selected on this page'}
          </strong>
          {!review && (
            <div className="bulk-order-actions">
              {!allMatching && eligibleRows.length > 0 && (
                <button
                  className="ops-button"
                  type="button"
                  disabled={busy}
                  onClick={() => select(fullSelection ? [] : eligibleRows.map(({ id }) => id))}
                >
                  {fullSelection ? 'Clear page selection' : 'Select this page'}
                </button>
              )}
              <button
                className="ops-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  selectAllMatching(!allMatching);
                  setExcluded(new Set());
                  setError('');
                }}
              >
                {allMatching ? 'Choose on this page' : 'Select all matching orders'}
              </button>
            </div>
          )}
        </div>
        {review && !shown.length && <p>No orders are selected for transfer.</p>}
        {review && shown.length > 0 && (
          <p className="bulk-outlet-review-help">
            Uncheck any orders you want to leave at {name(source)}.
          </p>
        )}
        {(!allMatching || review) && shown.length > 0 && (
          <div
            className="bulk-outlet-list"
            aria-label={review ? 'Transfer review' : 'Orders on this page'}
          >
            {shown.map((order) => {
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
                    : order.dueMinor !== undefined && order.dueMinor < order.totalMinor
                      ? 'Partially paid'
                      : order.dueMinor === undefined
                        ? null
                        : 'Unpaid';
              return (
                <label
                  key={order.id}
                  className="bulk-outlet-row"
                  data-excluded={review && excluded.has(order.id) ? true : undefined}
                >
                  <input
                    type="checkbox"
                    aria-label={'Include order ' + order.number}
                    checked={review ? !excluded.has(order.id) : selected.includes(order.id)}
                    disabled={busy}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      if (review) {
                        setExcluded((previous) => {
                          const next = new Set(previous);
                          if (checked) next.delete(order.id);
                          else next.add(order.id);
                          return next;
                        });
                      } else {
                        select(
                          checked
                            ? [...selected, order.id]
                            : selected.filter((id) => id !== order.id),
                        );
                      }
                    }}
                  />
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
                    {payment && <small>{payment}</small>}
                    {review && excluded.has(order.id) && <small>Excluded</small>}
                  </span>
                </label>
              );
            })}
          </div>
        )}
        {review && shown.length > 0 && (
          <>
            <p>
              Order details and staff credit stay with each order.{' '}
              {paid &&
                ' For paid orders, payment, till and fulfillment records stay at the original outlet.'}
            </p>
            {rejected.length ? (
              <button
                className="ops-button"
                type="button"
                disabled={busy}
                onClick={() =>
                  setExcluded((previous) => new Set([...previous, ...rejected.map(({ id }) => id)]))
                }
              >
                Remove ineligible orders
              </button>
            ) : (
              <label>
                Transfer reason
                <ReasonField
                  category="outlet"
                  required
                  minLength={5}
                  maxLength={200}
                  value={reason}
                  disabled={busy}
                  onValueChange={(reasonText) => setReason(reasonText)}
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
              (!allMatching && !chosen.length) ||
              (!!review && !ready?.length) ||
              !!rejected.length ||
              (!!review && reason.trim().length < 5)
            }
          >
            {busy
              ? review
                ? 'Moving…'
                : 'Checking…'
              : review
                ? 'Move ' + ready?.length + (ready?.length === 1 ? ' order' : ' orders')
                : 'Review transfers'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
