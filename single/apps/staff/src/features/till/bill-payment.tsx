import { ArrowLeftRight } from 'lucide-react';
import { OrderTransactionButton } from '../transactions.js';
import { PaymentOrderDetails, type BillDetail } from './order-details.js';
import { OrderSavingsLabels } from './order-savings.js';
import { OwnerRequest } from '@hotelqr/report-ui';
import { SplitLabel } from './split-label.js';
import { ChangeReason } from '../change-reason.js';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { methodNames, type Method } from '../assisted-orders/payment-result.js';
import { ManualPayments } from './manual-payments.js';
import { TillPanel } from './panel.js';
import './bill-payment.css';

type Bill = BillDetail & {
  split?: boolean;
  id: string;
  number: string;
  dailyNumber?: string;
  ownerConversionProperty?: string;
  destination: string;
  method: Method;
  enabled: Method[];
  revision: number;
  dueMinor: number;
  currency: string;
};

// Resolve the current method by exact outlet and order number. A link can outlive
// the payment choice saved when the order was placed.
export function BillPayment({
  outletId,
  number,
  edit = false,
}: {
  outletId: string;
  number: string;
  edit?: boolean;
}) {
  const client = useQueryClient();
  const operator = currentUser()!;
  const assignment =
    operator.roles.find((role) => role.outletId === outletId) ??
    operator.roles.find((role) => !role.outletId);
  const navigate = useNavigate();
  const path = '/api/v1/staff/outlets/' + outletId + '/manual-payments';
  const [paid, markPaid] = useState(false);
  const [editing, setEditing] = useState(edit);
  const [saving, setSaving] = useState(false);
  const [notice, tell] = useState('');
  const result = useQuery({
    queryKey: ['payment-method', currentUser()!.id, outletId, number],
    queryFn: () => api<Bill>(path + '/method?number=' + encodeURIComponent(number)),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const bill = result.data;
  const alternatives = bill?.enabled.filter((m) => m !== bill.method) ?? [];
  const disabled = !!bill && !bill.enabled.includes(bill.method);
  const change = editing || disabled;
  return (
    <div className="focused-payment">
      <div className="bill-toolbar">
        <button
          type="button"
          className="ops-button"
          disabled={saving}
          onClick={() => void navigate({ to: '/assisted-orders/cashier', search: { outletId } })}
        >
          All payments
        </button>
        <strong>
          {bill?.destination && <span>{bill.destination} · </span>}
          <span className="bill-identifiers">
            {number} <SplitLabel bill={bill} />
            <OrderSavingsLabels bill={bill} />
            {bill?.dailyNumber && (
              <span className="bill-record-id">
                <span className="record-label">Record ID:</span> {bill.dailyNumber}
              </span>
            )}
          </span>
        </strong>
        {bill && <span>{methodNames[bill.method]}</span>}
        {bill && !paid && !change && bill.dueMinor > 0 && !!bill.discountMinor && assignment && (
          <OrderTransactionButton
            operator={operator.id}
            property={assignment.propertyId}
            site={{ id: outletId, name: 'Service outlet' }}
            number={number}
            correctDiscount
          />
        )}
        {bill && !paid && !change && bill.dueMinor > 0 && alternatives.length > 0 && (
          <button
            type="button"
            className="ops-button order-icon"
            title="Change payment method"
            aria-label="Change payment method"
            onClick={() => {
              tell('');
              setEditing(true);
            }}
          >
            <ArrowLeftRight size={18} aria-hidden />
          </button>
        )}
      </div>
      {bill?.details && !result.isError && result.isFetchedAfterMount && (
        <details className="payment-details">
          <summary>
            View order details · {bill.details.by} ·{' '}
            {new Date(bill.details.placedAt).toLocaleString('en-GB', {
              timeZone: bill.details.zone,
            })}
          </summary>
          <PaymentOrderDetails bill={bill} detail={bill.details} />
        </details>
      )}
      {bill?.ownerConversionProperty &&
        !paid &&
        !editing &&
        !result.isError &&
        result.isFetchedAfterMount && (
          <OwnerRequest
            key={bill.id}
            propertyId={bill.ownerConversionProperty}
            operator={currentUser()!.id}
            request={api}
            expected={bill.dueMinor}
            guestOrder={bill.id}
            financialRevision={bill.revision}
            orderLabel={bill.number + ' · ' + bill.destination}
            done={() => void navigate({ to: '/assisted-orders/cashier', search: { outletId } })}
          />
        )}
      {notice && <p role="status">{notice}</p>}
      {result.isError ? (
        <p role="alert">
          Could not verify this bill.{' '}
          <button className="ops-button" onClick={() => void result.refetch()}>
            Retry
          </button>
        </p>
      ) : !bill || !result.isFetchedAfterMount ? (
        <p>Checking payment details…</p>
      ) : !bill.dueMinor ? (
        <p>No outstanding balance on this order.</p>
      ) : change ? (
        <form
          key={bill.revision}
          className="assisted-panel bill-correction"
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving) return;
            const values = new FormData(e.currentTarget);
            if (!values.get('reason')) return;
            setSaving(true);
            tell('');
            try {
              await api(path + '/' + bill.id + '/method', {
                method: 'POST',
                body: JSON.stringify({
                  from: bill.method,
                  to: values.get('method'),
                  revision: bill.revision,
                  reason: values.get('reason'),
                }),
              });
              tell('Payment method updated. Verify payment before confirming.');
              setEditing(false);
              await Promise.all(
                ['payment-method', 'manual-bills', 'cashier-till', 'personal-orders'].map((k) =>
                  client.invalidateQueries({ queryKey: [k] }),
                ),
              );
            } catch (error) {
              tell(error instanceof Error ? error.message : 'Check the order before trying again.');
              await result.refetch();
            } finally {
              setSaving(false);
            }
          }}
        >
          <h2>Change payment method</h2>
          <strong>
            Balance due ·{' '}
            {new Intl.NumberFormat('en-NG', { style: 'currency', currency: bill.currency }).format(
              bill.dueMinor / 100,
            )}
          </strong>
          {disabled && (
            <p>{methodNames[bill.method]} is disabled. Choose an enabled method for this order.</p>
          )}
          {alternatives.length ? (
            <>
              <label>
                New payment method
                <select required name="method" defaultValue="" disabled={saving}>
                  <option value="" disabled>
                    Choose payment method
                  </option>
                  {alternatives.map((m) => (
                    <option value={m} key={m}>
                      {methodNames[m]}
                    </option>
                  ))}
                </select>
              </label>
              <ChangeReason kind="unpaid" disabled={saving} />
              <p>
                Only the payment method will change. Verify the payment separately before confirming
                it.
              </p>
              <button className="ops-button is-primary" disabled={saving || result.isFetching}>
                Save payment method
              </button>
            </>
          ) : (
            <p>No other payment method is enabled. Contact Finance.</p>
          )}
          {!disabled && (
            <button
              type="button"
              className="ops-button"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          )}
        </form>
      ) : bill.method === 'cash_on_delivery' ? (
        <TillPanel key={bill.revision} outletId={outletId} initialNumber={number} />
      ) : (
        <ManualPayments
          key={bill.revision}
          outletId={outletId}
          initialNumber={number}
          onConfirmed={() => {
            markPaid(true);
            tell('');
            void client.invalidateQueries({ queryKey: ['manual-bills', outletId, ''] });
          }}
          expectedMethod={bill.method}
        />
      )}
    </div>
  );
}
