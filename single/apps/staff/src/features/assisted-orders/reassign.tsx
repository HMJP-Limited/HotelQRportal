import { ReasonField } from '@hotelqr/report-ui';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, UserRoundCheck, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import './reassign.css';
import './bulk-order-actions.css';

export type Assignment = {
  id: string;
  number: string;
  totalMinor?: number;
  total?: number;
  currency?: string;
  outletId?: string;
  staffName?: string | null;
  originalName?: string;
  assignmentVersion?: number | null;
  reassigned?: boolean;
};
type Props = {
  compact?: boolean;
  propertyId: string;
  order: Assignment;
  location: string;
  amount: string;
  mine?: boolean;
  disabled?: boolean;
  onSuccess?: (message: string) => void;
};
type Staff = { id: string; name: string; employeeNumber: string | null };
function allowed({ propertyId, order }: Props) {
  const user = currentUser();
  return (
    order.assignmentVersion != null &&
    !!order.outletId &&
    user?.roles.some(
      (r) =>
        r.propertyId === propertyId &&
        (!r.outletId || r.outletId === order.outletId) &&
        (['manager', 'property_admin'].includes(r.role) ||
          (r.role === 'group_admin' && !r.outletId)),
    )
  );
}
type Shift = { id: string; userId: string; startsAt: string; endsAt: string; updatedAt: string };
type Options = {
  staff: Staff[];
  timeZone?: string;
  shifts?: Shift[];
  previous?: { id: string; starts: string | null; ends: string | null }[];
};
function ShiftMove({
  propertyId,
  orders,
  onSuccess,
  disabled,
  bulk,
}: Pick<Props, 'propertyId' | 'onSuccess' | 'disabled'> & { orders: Row[]; bulk?: boolean }) {
  const [batch, set] = useState<Row[]>([]);
  const user = currentUser();
  const owner = user?.roles.some(
    (r) => r.role === 'group_admin' && !r.outletId && r.propertyId === propertyId,
  );
  const eligible = orders.filter(
    ({ order: o }) =>
      o.assignmentVersion != null &&
      o.outletId &&
      (owner ||
        user?.grants?.some(
          (g) =>
            g.propertyId === propertyId &&
            (!g.outletId || g.outletId === o.outletId) &&
            g.tasks.includes('orders.move_shift'),
        )),
  );
  if (!eligible.length && !batch.length) return null;
  return (
    <>
      <button
        type="button"
        className={bulk ? 'ops-button bulk-order-action bulk-order-staff' : 'ops-button'}
        disabled={disabled}
        onClick={() => set(eligible)}
      >
        <CalendarClock size={16} aria-hidden /> Move to Shift
      </button>
      {batch.length > 0 &&
        createPortal(
          <Transfer
            propertyId={propertyId}
            rows={batch}
            shiftMode
            bulk={bulk}
            onSuccess={onSuccess}
            close={() => set([])}
          />,
          document.body,
        )}
    </>
  );
}
export function BulkMove({
  propertyId,
  orders,
  mine,
  onSuccess,
  disabled,
}: Omit<Props, 'order' | 'amount' | 'location'> & { orders: Row[] }) {
  const [batch, set] = useState<Row[]>([]);
  const eligible = orders.filter((row) => allowed({ propertyId, mine, ...row }));
  const shiftAction = (
    <ShiftMove
      propertyId={propertyId}
      orders={orders}
      onSuccess={onSuccess}
      disabled={disabled}
      bulk
    />
  );
  if (!eligible.length && !batch.length) return shiftAction;
  return (
    <>
      {shiftAction}
      <button
        type="button"
        className="ops-button bulk-order-action bulk-order-staff"
        disabled={disabled}
        onClick={() => set(eligible)}
      >
        <UserRoundCheck size={16} aria-hidden /> Reassign staff
      </button>
      {batch.length > 0 &&
        createPortal(
          <Transfer
            propertyId={propertyId}
            rows={batch}
            bulk
            onSuccess={onSuccess}
            close={() => set([])}
          />,
          document.body,
        )}
    </>
  );
}
type Row = { order: Assignment; location: string; amount: string };
export function AssignmentRow(props: Props) {
  const { order } = props;
  const [open, setOpen] = useState(false);
  const canMove = allowed(props);
  const shiftAction = <ShiftMove {...props} orders={[props]} />;
  if (!canMove && !order.staffName) return shiftAction;
  return (
    <div className="order-credit">
      <span
        title={[order.staffName, order.originalName && 'Originally taken by ' + order.originalName]
          .filter(Boolean)
          .join(' · ')}
      >
        {!props.compact && (order.reassigned ? 'Assigned to' : 'Order taker')}{' '}
        <b>{order.staffName || 'Former employee'}</b>
        {!props.compact && order.originalName && (
          <small> · Originally taken by {order.originalName}</small>
        )}
      </span>
      {canMove && (
        <button
          type="button"
          className="ops-button"
          disabled={props.disabled}
          onClick={() => setOpen(true)}
          aria-label={'Reassign order ' + order.number}
        >
          <UserRoundCheck size={16} aria-hidden /> {!props.compact && 'Reassign'}
        </button>
      )}
      {shiftAction}
      {open &&
        canMove &&
        createPortal(
          <Transfer
            key={order.id}
            propertyId={props.propertyId}
            onSuccess={props.onSuccess}
            rows={[props]}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </div>
  );
}
function Transfer({
  propertyId,
  rows,
  shiftMode,
  bulk,
  onSuccess,
  close,
}: {
  propertyId: string;
  rows: Row[];
  shiftMode?: boolean;
  bulk?: boolean;
  onSuccess?: Props['onSuccess'];
  close: () => void;
}) {
  const [picking, pick] = useState(!!bulk);
  const [checked, check] = useState<string[]>(bulk ? [] : rows.map((r) => r.order.id));
  const chosen = rows.filter((r) => checked.includes(r.order.id));
  const orders = chosen.map(({ order: o }) => ({
    id: o.id,
    version: o.assignmentVersion,
    total: o.totalMinor ?? o.total,
  }));
  const totals = new Map<string, number>();
  for (const { order: o } of chosen) {
    const currency = o.currency ?? 'NGN';
    totals.set(currency, (totals.get(currency) ?? 0) + (o.totalMinor ?? o.total ?? 0));
  }
  const amount = [...totals]
    .map(([currency, sum]) =>
      new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(sum / 100),
    )
    .join(' + ');
  const ref = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [selected, select] = useState('');
  const [shiftId, chooseShift] = useState('');
  const [reason, write] = useState('');
  const [saving, save] = useState(false);
  const [error, tell] = useState('');
  const [review, confirm] = useState(false);
  const path = '/api/v1/staff/assisted-orders/assignment/' + propertyId;
  const options = useQuery({
    enabled: !picking && orders.length > 0,
    queryKey: ['order-recipients', currentUser()?.id, propertyId, orders, shiftMode],
    queryFn: ({ signal }) =>
      api<Options>(path, {
        method: 'POST',
        body: JSON.stringify({ orders, moveShift: shiftMode }),
        signal,
      }),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  });
  const recipient = options.data?.staff.find((s) => s.id === selected);
  const shifts = options.data?.shifts?.filter((s) => s.userId === selected) ?? [];
  const dest = shifts.find((s) => s.id === shiftId);
  const range = (a: string, b: string) =>
    [a, b]
      .map((v) =>
        new Date(v).toLocaleString('en-GB', {
          timeZone: options.data?.timeZone,
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      )
      .join(' – ');
  function previous(id: string) {
    const row = options.data?.previous?.find((r) => r.id === id);
    return row?.starts && row.ends ? range(row.starts, row.ends) : 'No matching shift';
  }
  const stale = options.isError || !!error;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function refresh() {
    if (shiftMode)
      return client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'order-recipients' });
    await client.invalidateQueries({
      predicate: ({ queryKey: [key] }) =>
        [
          'personal-orders',
          'management-orders',
          'breakfast-documents',
          'personal-stats',
          '/api/v1/staff/pos-summary',
        ].includes(String(key)) || String(key).includes('breakfast'),
    });
  }
  async function submit() {
    if (
      (shiftMode && !dest) ||
      saving ||
      !recipient ||
      stale ||
      options.isError ||
      reason.trim().length < 3
    )
      return;
    if (!review) {
      confirm(true);
      return;
    }
    save(true);
    try {
      const result = await api<{ count: number; staffName: string; unchanged?: number }>(path, {
        method: 'POST',
        body: JSON.stringify({
          orders,
          moveShift: shiftMode,
          change: {
            staffId: selected,
            reason: reason.trim(),
            ...(shiftMode && { shiftId, updatedAt: dest?.updatedAt }),
          },
        }),
      });
      onSuccess?.(
        (chosen.length === 1
          ? 'Order ' + chosen[0]!.order.number
          : result.count + (result.count === 1 ? ' order' : ' orders')) +
          (shiftMode ? ' moved to shift for ' : ' reassigned to ') +
          result.staffName +
          (result.unchanged ? ' · ' + result.unchanged + ' already assigned' : '') +
          '.',
      );
      await refresh();
      close();
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Refresh the order to check the assignment.');
      save(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="reassign-dialog"
      aria-labelledby="reassign-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <header>
        <h2 id="reassign-title">
          {shiftMode
            ? review
              ? 'Confirm shift move'
              : 'Move to Shift'
            : review
              ? 'Confirm reassignment'
              : bulk
                ? 'Reassign staff'
                : 'Reassign order'}
        </h2>
        <button
          type="button"
          className="ops-button"
          aria-label="Close"
          disabled={saving}
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      {picking ? (
        <>
          <p>
            Choose up to 100 eligible orders from this page. Only staff who can take orders at every
            selected outlet will appear.
          </p>
          {rows.length <= 100 && (
            <label className="pick-row">
              <input
                type="checkbox"
                checked={checked.length === rows.length}
                onChange={(e) => check(e.target.checked ? rows.map((r) => r.order.id) : [])}
              />
              Select all on this page ({rows.length})
            </label>
          )}
          <div className="pick-list">
            {rows.map(({ order: o, location, amount }) => (
              <label key={o.id} className="pick-row">
                <input
                  type="checkbox"
                  checked={checked.includes(o.id)}
                  disabled={checked.length >= 100 && !checked.includes(o.id)}
                  onChange={(e) =>
                    check(
                      e.target.checked ? [...checked, o.id] : checked.filter((id) => id !== o.id),
                    )
                  }
                />
                <span>
                  <b>{location}</b>
                  <small>
                    #{o.number} · {o.staffName}
                  </small>
                </span>
                <b>{amount}</b>
              </label>
            ))}
          </div>
          <footer>
            <b>
              {checked.length} selected · {amount || '—'}
            </b>
            <button type="button" disabled={!checked.length} onClick={() => pick(false)}>
              Continue
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className="reassign-bill">
            <strong>{chosen.length === 1 ? chosen[0]!.location : chosen.length + ' orders'}</strong>
            <strong>{amount}</strong>
            <div className="pick-review">
              {chosen.map(({ order: o, location }) => (
                <div key={o.id}>
                  #{o.number}
                  {chosen.length > 1 ? ' · ' + location + ' · ' + o.staffName : ''}
                  {shiftMode && options.data && <small> · {previous(o.id)}</small>}
                </div>
              ))}
            </div>
          </div>
          {shiftMode ? (
            <p>
              Sales and tracked stock follow the selected shift. Order times, receipts and payment
              collectors stay unchanged.
            </p>
          ) : (
            <p>
              Orders will appear in the recipient’s My Orders and sales totals. Original entries and
              payments stay unchanged.{' '}
              {chosen.length > 1 && 'Orders already assigned to that person will be skipped.'}
            </p>
          )}
          {review ? (
            <>
              <div className="reassign-confirm">
                <b>{[...new Set(chosen.map((r) => r.order.staffName))].join(', ')}</b>
                <ArrowRight size={18} />
                <b>
                  {recipient?.name} {recipient?.employeeNumber}
                </b>
              </div>
              {shiftMode && dest && (
                <p>
                  <strong>{range(dest.startsAt, dest.endsAt)}</strong> · {options.data?.timeZone}
                </p>
              )}
              <p>{reason}</p>
            </>
          ) : (
            <>
              <label>
                Assign to
                <select
                  value={selected}
                  onChange={(e) => {
                    select(e.target.value);
                    chooseShift('');
                  }}
                  disabled={!options.data?.staff.length || !!stale}
                >
                  <option value="">
                    {options.isPending
                      ? 'Loading staff…'
                      : options.data?.staff.length
                        ? 'Choose a staff member'
                        : shiftMode
                          ? 'No eligible shifts for this selection'
                          : 'No other staff cover all selected orders'}
                  </option>
                  {options.data?.staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.employeeNumber ? ' · ' + s.employeeNumber : ''}
                    </option>
                  ))}
                </select>
              </label>
              {shiftMode && (
                <>
                  <label>
                    Destination shift · {options.data?.timeZone}
                    <select
                      disabled={!selected || stale}
                      value={shiftId}
                      onChange={(e) => chooseShift(e.target.value)}
                    >
                      <option value="">Choose a shift</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {range(s.startsAt, s.endsAt)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Reason for correction
                    <textarea
                      rows={2}
                      maxLength={240}
                      value={reason}
                      onChange={(e) => write(e.target.value)}
                      placeholder="Explain why the original shift was incorrect"
                    />
                  </label>
                </>
              )}
              {!shiftMode && (
                <label>
                  Reason
                  <ReasonField
                    category="reassignment"
                    placeholder="For example, entered on behalf of a waiter"
                    value={reason}
                    onValueChange={(reasonText) => write(reasonText)}
                    maxLength={240}
                  />
                </label>
              )}
            </>
          )}
          {(error || options.error || stale) && (
            <p role="alert">
              {error ||
                options.error?.message ||
                'This order has changed. Refresh and check the assignment.'}
            </p>
          )}
          <footer>
            <button
              type="button"
              className="ops-button"
              disabled={saving}
              onClick={() =>
                review ? confirm(false) : bulk ? (pick(true), select(''), tell('')) : close()
              }
            >
              {review || bulk ? 'Back' : 'Cancel'}
            </button>
            {stale ? (
              <button
                type="button"
                className="ops-button"
                onClick={() => void refresh().then(close)}
              >
                Refresh order
              </button>
            ) : (
              <button
                type="button"
                className="ops-button"
                disabled={
                  (shiftMode && !dest) ||
                  !recipient ||
                  options.isError ||
                  saving ||
                  reason.trim().length < 3
                }
                onClick={() => void submit()}
              >
                {shiftMode
                  ? saving
                    ? 'Moving…'
                    : review
                      ? 'Confirm shift move'
                      : 'Review move'
                  : saving
                    ? 'Reassigning…'
                    : review
                      ? 'Confirm reassignment'
                      : 'Review transfer'}
              </button>
            )}
          </footer>
        </>
      )}{' '}
    </dialog>
  );
}
