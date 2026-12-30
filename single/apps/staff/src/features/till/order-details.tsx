import { OrderTimes } from '../order-times';
import { ModifiedOrderLabel, OrderChangeHistory } from '../assisted-orders/order-change-history.js';
import { useQuery } from '@tanstack/react-query';
import { ListTree, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { OrderSavingsLabels, type OrderSavings } from './order-savings.js';
import './order-views.css';

export type OrderDetail = {
  by: string;
  placedAt: string;
  paidAt?: string | null;
  postedAt?: string | null;
  clockState?: string;
  zone: string;
  total: number;
  items: { quantity: number; name: string; amount: number }[];
};

export type BillDetail = OrderSavings & {
  currency: string;
  id?: string;
  propertyId?: string;
  modified?: boolean;
  canViewChanges?: boolean;
  dueMinor: number;
  details?: OrderDetail;
};

export function PaymentOrderDetails({ bill, detail }: { bill: BillDetail; detail: OrderDetail }) {
  const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: bill.currency });
  const value = (amount: number) => money.format(amount / 100);
  return (
    <div className="till-order-details">
      <p>
        {detail.by} · <OrderTimes order={detail} zone={detail.zone} />
      </p>
      <OrderSavingsLabels bill={bill} />
      <ModifiedOrderLabel modified={bill.modified} />
      <ul aria-label="Order items">
        {detail.items.map((item, index) => (
          <li key={index}>
            <span>
              {item.quantity} × {item.name}
            </span>
            <b>{value(item.amount)}</b>
          </li>
        ))}
      </ul>
      <dl>
        {!!bill.promotionMinor && (
          <div>
            <dt>{bill.promotionName ?? 'Promotion'} included</dt>
            <dd>{value(bill.promotionMinor)}</dd>
          </div>
        )}
        {!!bill.discountMinor && (
          <div>
            <dt>Discount applied</dt>
            <dd>{value(bill.discountMinor)}</dd>
          </div>
        )}
        <div>
          <dt>Order total</dt>
          <dd>{value(detail.total)}</dd>
        </div>
        <div>
          <dt>Balance due</dt>
          <dd>{value(bill.dueMinor)}</dd>
        </div>
      </dl>
      {bill.canViewChanges && bill.id && bill.propertyId && (
        <OrderChangeHistory
          orderId={bill.id}
          propertyId={bill.propertyId}
          view="till"
          zone={detail.zone}
        />
      )}
    </div>
  );
}

export function TillOrderDetailsButton({ outletId, number }: { outletId: string; number: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ops-button till-details-button"
        aria-label={'View order details for ' + number}
        onClick={() => setOpen(true)}
      >
        <ListTree size={15} aria-hidden /> Details
      </button>
      {open && (
        <TillOrderDetailsDialog outletId={outletId} number={number} close={() => setOpen(false)} />
      )}
    </>
  );
}

function TillOrderDetailsDialog({
  outletId,
  number,
  close,
}: {
  outletId: string;
  number: string;
  close: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const result = useQuery({
    queryKey: ['payment-method', currentUser()?.id, outletId, number],
    queryFn: ({ signal }) =>
      api<BillDetail>(
        '/api/v1/staff/outlets/' +
          outletId +
          '/manual-payments/method?number=' +
          encodeURIComponent(number),
        { signal },
      ),
    staleTime: 0,
    retry: false,
  });
  return (
    <dialog ref={dialog} className="till-details-dialog" aria-labelledby={id} onClose={close}>
      <div className="till-details-heading">
        <div>
          <h2 id={id}>Order details</h2>
          <small>{number}</small>
        </div>
        <button
          type="button"
          className="ops-button"
          aria-label="Close order details"
          onClick={close}
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      {result.isPending && <p role="status">Loading order details…</p>}
      {result.isError && (
        <p role="alert">
          Order details could not be loaded.{' '}
          <button className="ops-button" onClick={() => void result.refetch()}>
            Retry
          </button>
        </p>
      )}
      {result.data?.details && (
        <PaymentOrderDetails bill={result.data} detail={result.data.details} />
      )}
      {result.isSuccess && !result.data.details && (
        <p>This order no longer has an outstanding balance.</p>
      )}
    </dialog>
  );
}
