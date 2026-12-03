'use client';
import { useState, useEffect } from 'react';
import {
  PlaceOrderResponseSchema,
  type GuestPropertyContext,
  type TransferAccount,
} from '@hotelqr/contracts';
import { guestText } from '../lib/journey-copy';
import { chargeMoney } from '../lib/display-money';
import { guestClient } from '../lib/guest-client';

export function ManualPayment({
  method,
  context,
  amount,
  account,
  collection,
  order,
  beforePoints = false,
}: {
  method: 'manual_transfer' | 'manual_pos';
  context: GuestPropertyContext;
  amount: string;
  account?: TransferAccount | null;
  collection?: 'at_delivery' | 'at_cashier' | null;
  beforePoints?: boolean;
  order?: { id: string; number: string };
}) {
  const t = guestText(context.locale),
    [copyState, setCopyState] = useState(''),
    [balance, setBalance] = useState(amount),
    [cancelled, setCancelled] = useState(false);
  const due = order ? balance : amount,
    id = order?.id;
  useEffect(() => {
    if (!id || balance === '0' || cancelled) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = PlaceOrderResponseSchema.parse(await guestClient('orders/' + id));
        if (active) {
          setCancelled(['cancelled', 'voided'].includes(response.status));
          if (response.payment) setBalance(response.payment.outstandingMinor);
        }
      } catch {
        /* Keep the last confirmed balance until the next successful read. */
      }
      if (active) timer = setTimeout(poll, 15000);
    }
    timer = setTimeout(poll, 15000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, balance, cancelled]);
  if (cancelled) return null;
  return (
    <section className="manual-payment-info">
      {order && (
        <h2 role="status">
          {t(due === '0' ? 'Payment confirmed' : 'Awaiting staff confirmation')}
        </h2>
      )}
      {(!order || due !== '0') && (
        <>
          <p>
            <strong>
              {t(beforePoints ? 'Total before loyalty points' : 'Amount to pay')} ·{' '}
              {chargeMoney(due, context)}
            </strong>
          </p>
          {method === 'manual_transfer' ? (
            <>
              {account ? (
                <dl>
                  {(
                    [
                      ['Bank', account.bankName],
                      ['Account holder', account.accountName],
                      ['Account number', account.accountNumber],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt>{t(label)}</dt>
                      <dd>
                        <bdi>{value}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p>{t('Ask outlet staff for the hotel’s verified account before transferring.')}</p>
              )}
              {account && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(account.accountNumber);
                        setCopyState('Copied');
                      } catch {
                        setCopyState('Select and copy the account number.');
                      }
                    }}
                  >
                    {t('Copy account number')}
                  </button>
                  <span role="status">{t(copyState)}</span>
                </>
              )}
              <p>
                {order ? (
                  <>
                    {t('Transfer reference')} · <strong>{order.number}</strong>
                  </>
                ) : (
                  t('Place your order first. Use the order number as your transfer reference.')
                )}
              </p>
            </>
          ) : (
            <p>
              {t(
                collection === 'at_delivery'
                  ? 'Staff will bring the terminal when they deliver your order.'
                  : collection === 'at_cashier'
                    ? 'After placing your order, pay at the outlet cashier.'
                    : 'After placing your order, ask outlet staff where to pay by terminal.',
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
