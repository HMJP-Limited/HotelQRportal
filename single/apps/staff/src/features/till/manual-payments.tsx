import { Landmark } from 'lucide-react';
import { PrintOrder, useEquipment } from '../assisted-orders/print-order.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { checkoutLabels, type PaymentMethod } from '@hotelqr/contracts';
type Bill = {
  id: string;
  number: string;
  currency: string;
  method: PaymentMethod;
  dueMinor: number;
};

export function ManualPayments({ outletId }: { outletId: string }) {
  const devices = useEquipment(outletId);
  const path = '/api/v1/staff/outlets/' + outletId + '/manual-payments';
  const [number, search] = useState(''),
    [bill, select] = useState<Bill | null>(null),
    [reference, setReference] = useState(''),
    [amount, setAmount] = useState(''),
    [busy, setBusy] = useState(false),
    [message, notify] = useState('');
  const [confirmed, setConfirmed] = useState<Bill | null>(null);
  const bills = useQuery({
    queryKey: ['manual-bills', outletId, number],
    queryFn: () => api<Bill[]>(path + '?number=' + encodeURIComponent(number)),
    refetchInterval: 30000,
  });
  const money = (b: Bill) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: b.currency }).format(
      b.dueMinor / 100,
    );
  return (
    <section className="assisted-panel cashier-manual">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Landmark aria-hidden size={21} />
        </span>
        <div>
          <h2>Confirm a manual payment</h2>
          <p>Match the hotel’s bank credit or approved terminal receipt to the order.</p>
        </div>
      </header>
      {bill ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            if (Math.round(Number(amount) * 100) !== bill.dueMinor) {
              notify('The received amount must match the outstanding balance.');
              return;
            }
            setBusy(true);
            notify('');
            try {
              await api(path + '/' + bill.id + '/confirm', {
                method: 'POST',
                body: JSON.stringify({ reference, amountMinor: bill.dueMinor }),
              });
              setConfirmed(bill);
              notify('Payment confirmed for ' + bill.number + '.');
              select(null);
              await bills.refetch();
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Could not confirm payment.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3>
            {bill.number} · {checkoutLabels[bill.method]}
          </h3>
          <p>Outstanding {money(bill)}</p>
          {bill.method === 'manual_pos' && devices.data?.terminal && (
            <button
              type="button"
              className="ops-button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                notify('');
                try {
                  await api(
                    '/api/v1/staff/outlets/' + outletId + '/equipment/' + bill.id + '/terminal',
                    {
                      method: 'POST',
                      body: JSON.stringify({ amountMinor: bill.dueMinor, currency: bill.currency }),
                    },
                  );
                  notify('Amount sent. Confirm only after the terminal approves the payment.');
                } catch (e) {
                  notify(e instanceof Error ? e.message : 'Check the terminal.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Send {money(bill)} to POS
            </button>
          )}
          <label>
            Amount received ({bill.currency})
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            {bill.method === 'manual_pos'
              ? 'Approved terminal transaction reference (RRN)'
              : 'Credited bank transaction reference'}
            <input
              required
              minLength={4}
              maxLength={80}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button className="ops-button is-primary" disabled={busy}>
            Confirm verified payment
          </button>
          <button
            type="button"
            className="ops-button"
            disabled={busy}
            onClick={() => {
              select(null);
              notify('');
            }}
          >
            Back to orders
          </button>
        </form>
      ) : (
        <>
          <label>
            Find an order by number
            <input
              type="search"
              value={number}
              maxLength={80}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {bills.isError ? (
            <p role="alert">
              Could not load orders. <button onClick={() => void bills.refetch()}>Retry</button>
            </p>
          ) : bills.isLoading ? (
            <LoadingSkeleton label="Loading orders…" />
          ) : bills.data?.length ? (
            <ul>
              {bills.data.map((b) => (
                <li key={b.id}>
                  <div className="cashier-order-identity">
                    <strong>{b.number}</strong>
                    <small>{checkoutLabels[b.method]}</small>
                  </div>
                  <strong className="cashier-balance">{money(b)}</strong>
                  <PrintOrder outletId={outletId} reference={b.id} label="Print bill" />
                  <button
                    className="ops-button"
                    onClick={() => {
                      setConfirmed(null);
                      select(b);
                      setAmount('');
                      setReference('');
                      notify('');
                    }}
                  >
                    Review payment
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No outstanding manual payments match this search.</p>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {confirmed && (
        <PrintOrder outletId={outletId} reference={confirmed.id} label="Print payment receipt" />
      )}
    </section>
  );
}
