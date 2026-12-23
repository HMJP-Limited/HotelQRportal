import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft } from 'lucide-react';
import { api, ApiError } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import type { Results } from '../../desktop/my-orders.js';
import './reassign.css';

type Props = {
  order: Results['orders'][number];
  propertyId: string;
  onSuccess?: (s: string) => void;
  disabled?: boolean;
};
type Choice = { id: string; name: string };
type Preview = {
  outlets: Choice[];
  staff: Choice[];
  revision: number;
  assignment: number;
  total: number;
  table: boolean;
  room: boolean;
  tickets: number;
};
export function MoveOutlet(props: Props) {
  const [open, set] = useState(false);
  const { order: o, propertyId } = props;
  if (
    o.status !== 'placed' ||
    o.diningCheckId ||
    o.portion ||
    o.breakfast ||
    o.totalMinor !== o.dueMinor ||
    !o.dueMinor ||
    !['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(o.paymentMethod) ||
    !currentUser()?.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === o.outletId) &&
        (['property_admin', 'manager'].includes(r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    )
  )
    return null;
  return (
    <>
      <button
        type="button"
        disabled={props.disabled}
        className="ops-button move-outlet"
        onClick={() => set(true)}
      >
        <ArrowRightLeft size={15} />
        Move outlet
      </button>
      {open && createPortal(<MoveDialog {...props} close={() => set(false)} />, document.body)}
    </>
  );
}

function MoveDialog({ order, propertyId, close, onSuccess }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [destination, pick] = useState(''),
    [staffId, assign] = useState(''),
    [reason, edit] = useState('');
  const [saving, busy] = useState(false),
    [error, warn] = useState('');
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const path = '/api/v1/staff/assisted-orders/move-outlet/' + propertyId;
  const request = { id: order.id, source: order.outletId, destination: destination || undefined };
  const query = useQuery({
    queryKey: ['move-outlet', propertyId, currentUser()?.id, request],
    queryFn: ({ signal }) =>
      api<Preview>(path, { method: 'POST', body: JSON.stringify(request), signal }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const info = query.data;
  const ready =
    !!info &&
    !query.isError &&
    !query.isFetching &&
    info.total === order.totalMinor &&
    info.staff.some((s) => s.id === staffId) &&
    reason.trim().length >= 5 &&
    !saving;
  async function submit() {
    if (!ready || !info) return;
    busy(true);
    warn('');
    try {
      await api(path, {
        method: 'POST',
        body: JSON.stringify({
          ...request,
          change: {
            staffId,
            reason: reason.trim(),
            revision: info.revision,
            total: info.total,
            assignment: info.assignment,
          },
        }),
      });
      void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'move-outlet' });
      onSuccess?.(
        order.number + ' moved to ' + info.outlets.find((o) => o.id === destination)?.name + '.',
      );
      close();
    } catch (e) {
      warn(
        e instanceof ApiError
          ? e.message
          : 'Could not confirm the transfer. Refresh orders before retrying.',
      );
      busy(false);
    }
  }
  return (
    <dialog
      className="reassign-dialog"
      aria-label="Move outlet"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2>Move outlet</h2>
          <button disabled={saving} type="button" className="ops-button" onClick={close}>
            Close
          </button>
        </header>
        <p className="reassign-confirm">
          <b>#{order.number}</b>
          {(order.totalMinor / 100).toLocaleString('en-NG', {
            style: 'currency',
            currency: order.currency,
          })}
        </p>
        <p>
          The whole order moves with its original prices, fees and IDs.{' '}
          {order.room
            ? 'Room ' + order.room + ' stays attached.'
            : order.table
              ? 'The old table is released. This will be an outlet pickup.'
              : 'The order remains a pickup.'}{' '}
          The receiving outlet’s routing rules apply.
        </p>
        {destination && !info && (
          <button
            className="ops-button"
            type="button"
            onClick={() => {
              pick('');
              assign('');
            }}
          >
            Choose another outlet
          </button>
        )}
        {query.isFetching && <p role="status">Checking order…</p>}
        {query.isError && (
          <p role="alert">
            {query.error instanceof ApiError
              ? query.error.message
              : 'Order unavailable. Refresh orders.'}
          </p>
        )}
        {info && (
          <>
            {info.total !== order.totalMinor && (
              <p role="alert">The total changed. Refresh orders first.</p>
            )}
            {info.tickets > 0 && <p>Unstarted split tickets will be replaced.</p>}
            {!info.outlets.length ? (
              <p>No other open outlet is within your management scope.</p>
            ) : (
              <label>
                Receiving outlet
                <select
                  required
                  disabled={saving}
                  value={destination}
                  onChange={(e) => {
                    pick(e.target.value);
                    assign('');
                    warn('');
                  }}
                >
                  <option value="">Choose outlet</option>
                  {info.outlets.map((o) => (
                    <option value={o.id} key={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {destination && (
              <>
                <label>
                  Receiving staff
                  <select
                    required
                    disabled={saving}
                    value={staffId}
                    onChange={(e) => assign(e.target.value)}
                  >
                    <option value="">
                      {info.staff.length ? 'Choose order taker' : 'No eligible order takers'}
                    </option>
                    {info.staff.map((o) => (
                      <option value={o.id} key={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Transfer reason
                  <input
                    required
                    disabled={saving}
                    minLength={5}
                    maxLength={200}
                    value={reason}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="ops-button is-primary" disabled={!ready}>
            {saving ? 'Moving…' : 'Confirm outlet transfer'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
