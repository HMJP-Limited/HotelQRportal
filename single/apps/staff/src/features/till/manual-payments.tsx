import { RepeatAlert } from '../repeat-alert.js';
import { CollectionTools, ScanCheck, PaymentMonitor } from './collection.js';
import { SplitSales } from '../split-sales.js';
import { ModifiedOrderLabel } from '../assisted-orders/order-change-history.js';
import { OrderSavingsLabels, type OrderSavings } from './order-savings.js';
import { TillOrderDetailsButton } from './order-details.js';
import type { TillPeriod, TillView } from './view-options.js';
import { OrderTransactionButton } from '../transactions.js';
import { SplitLabel } from './split-label.js';
import { BulkPayments } from './bulk-payments.js';
import { PaymentFilter } from '../payment-filter.js';
import { currentUser } from '../../lib/auth.js';
import { useNavigate } from '@tanstack/react-router';
import { EditUnpaid } from '../assisted-orders/edit-unpaid.js';
import { pos } from '../../desktop/bridge.js';
import { Landmark, WalletCards, ArrowLeftRight } from 'lucide-react';
import { PrintOrder, useEquipment, automaticReceipt } from '../assisted-orders/print-order.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { checkoutLabels, type PaymentMethod } from '@hotelqr/contracts';
type Bill = OrderSavings & {
  modified?: boolean;
  breakfast?: boolean;
  split?: boolean;
  revision: number;
  id: string;
  number: string;
  dailyNumber?: string;
  destination?: string;
  alternatives?: string[];
  currency: string;
  method: PaymentMethod;
  dueMinor: number;
};

export function ManualPayments({
  outletId,
  initialNumber = '',
  expectedMethod,
  onConfirmed,
  period = 'shift',
  view = 'list',
}: {
  outletId: string;
  initialNumber?: string;
  expectedMethod?: PaymentMethod;
  onConfirmed?: () => void;
  period?: TillPeriod;
  view?: TillView;
}) {
  const navigate = useNavigate();
  function reviewPayment(bill: string) {
    void navigate({
      to: '/assisted-orders/cashier',
      search: { outletId, bill, collection: 'manual' },
    });
  }
  const operator = currentUser();
  const assignment =
    operator?.roles.find((role) => role.outletId === outletId) ??
    operator?.roles.find((role) => !role.outletId);
  const devices = useEquipment(outletId);
  const path = '/api/v1/staff/outlets/' + outletId + '/manual-payments';
  const number = initialNumber;
  const [bill, select] = useState<Bill | null>(null),
    [reference, setReference] = useState(''),
    [amount, setAmount] = useState(''),
    [fullAmount, setFullAmount] = useState(false),
    [busy, setBusy] = useState(false),
    [message, notify] = useState('');
  const [confirmed, setConfirmed] = useState<Bill | null>(null);
  const [method, choose] = useState('');
  const devicesBank = useQuery({
    queryKey: ['bank-devices', outletId, currentUser()!.id],
    queryFn: () =>
      api<{ label: string; terminal: string }[]>('/api/v1/staff/pos-operations/bank/' + outletId),
    enabled: bill?.method === 'manual_pos',
    retry: false,
  });
  const [terminal, chooseTerminal] = useState('');
  useEffect(() => {
    setFullAmount(false);
    setAmount('');
    chooseTerminal('');
    setReference('');
  }, [bill?.id]);
  const dateFilter = initialNumber ? 'all' : period;
  const bills = useQuery({
    queryKey: ['manual-bills', outletId, number, 'settlement', currentUser()!.id, dateFilter],
    queryFn: ({ signal }) => loadManualBills(path, number, signal, true, dateFilter),
    refetchOnMount: 'always',
    refetchInterval: 30000,
  });
  const opened = useRef(false);
  useEffect(() => {
    if (
      !initialNumber ||
      opened.current ||
      bills.isFetching ||
      bills.isError ||
      !bills.isFetchedAfterMount
    )
      return;
    const exact = bills.data?.find(
      (row) => row.number === initialNumber && row.method === expectedMethod,
    );
    if (exact) {
      opened.current = true;
      select(exact);
    }
  }, [
    bills.data,
    bills.isFetching,
    bills.isError,
    bills.isFetchedAfterMount,
    initialNumber,
    expectedMethod,
  ]);
  const [page, setPage] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const [listSize, setSize] = useState(pos ? 3 : 20);
  const pageSize = view === 'grid' ? 12 : listSize;
  const filtered = method ? bills.data?.filter((o) => o.method === method) : bills.data;
  const count = filtered?.length ?? 0;
  useEffect(() => {
    const ul = list.current;
    const panel = ul?.closest('section');
    if (!pos || !ul || !panel || view === 'grid') return;
    const calculate = () => {
      const rect = panel.getBoundingClientRect();
      if (!rect.height) return;
      const available =
        rect.bottom -
        ul.getBoundingClientRect().top -
        Number.parseFloat(getComputedStyle(panel).paddingBottom) -
        4;
      const step = ul.firstElementChild?.getBoundingClientRect().height || 46;
      setSize(Math.max(1, Math.floor((available - (available >= count * step ? 0 : 54)) / step)));
    };
    const observer = new ResizeObserver(calculate);
    observer.observe(panel);
    observer.observe(ul);
    calculate();
    return () => observer.disconnect();
  }, [count, bill, message, confirmed, view]);
  const current = Math.min(page, Math.max(0, Math.ceil(count / pageSize) - 1));
  const first = current * pageSize;
  const visible = filtered?.slice(first, first + pageSize);
  const money = (b: Bill) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: b.currency }).format(
      b.dueMinor / 100,
    );
  const amountMatches = !!bill && Math.round(Number(amount) * 100) === bill.dueMinor;
  return (
    <section className="assisted-panel cashier-manual">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Landmark aria-hidden size={21} />
        </span>
        <div>
          <h2>{pos ? 'POS & bank transfers' : 'Confirm a manual payment'}</h2>
          <p>Match the hotel’s bank credit or approved terminal receipt to the order.</p>
        </div>
      </header>
      {bill ? (
        <>
          <CollectionTools
            key={bill.id}
            id={bill.id}
            outlet={outletId}
            done={() => {
              select(null);
              notify('Paystack payment verified.');
              void bills.refetch();
              onConfirmed?.();
            }}
          />
          {bill.split && assignment && (
            <SplitSales
              property={assignment.propertyId}
              order={bill.id}
              label="Split sales · Pay"
            />
          )}
          {operator && assignment && (
            <OrderTransactionButton
              key={bill.id}
              operator={operator.id}
              property={assignment.propertyId}
              site={{ id: outletId, name: 'Service outlet' }}
              number={bill.number}
              disabled={busy}
              onSaved={(status) => {
                if (
                  !['discounted', 'discount_removed', 'cancelled', 'completed', 'deleted'].includes(
                    status,
                  )
                )
                  return;
                opened.current = false;
                select(null);
                notify('Order updated. Review the current balance before collecting payment.');
                void bills.refetch();
              }}
            />
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              if (
                terminal &&
                (!/^[A-Z0-9][A-Z0-9.|/_-]{3,79}$/i.test(reference.trim()) ||
                  /^\d{13,19}$/.test(reference.trim()))
              ) {
                notify(
                  'Use the complete transaction reference. Never enter a payment card number.',
                );
                return;
              }
              if (!fullAmount && !amountMatches) {
                notify('The received amount must match the outstanding balance.');
                return;
              }
              const fields = new FormData(e.currentTarget);
              setBusy(true);
              notify('');
              try {
                await api(path + '/' + bill.id + '/confirm', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...(terminal
                      ? {
                          moniepoint: {
                            terminal,
                            channel: fields.get('channel'),
                            checked: fields.has('checked'),
                          },
                        }
                      : {}),
                    tender: fields.get('tender') || undefined,
                    reference: reference.trim() || undefined,
                    amountMinor: bill.dueMinor,
                    expectedMethod: bill.method,
                  }),
                });
                onConfirmed?.();
                notify('Payment confirmed.');
                const printed = await automaticReceipt(outletId, bill.id, 'manual:' + bill.id);
                setConfirmed(bill);
                notify('Payment confirmed for ' + bill.number + '.' + printed);
                select(null);
                await bills.refetch();
              } catch (error) {
                notify(error instanceof Error ? error.message : 'Could not confirm payment.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {bill.method === 'manual_pos' && !terminal && (
              <label>
                Terminal payment type
                <select name="tender">
                  <option value="unknown">Unspecified</option>
                  <option value="card">Card</option>
                  <option value="transfer">Bank transfer</option>
                </select>
              </label>
            )}
            <h3>
              {bill.destination} · {bill.number} · {checkoutLabels[bill.method]}{' '}
              <SplitLabel bill={bill} />
              <OrderSavingsLabels bill={bill} />
            </h3>
            {assignment && (
              <RepeatAlert
                key={bill.id}
                property={assignment.propertyId}
                id={bill.id}
                number={bill.number}
              />
            )}
            <p>
              Outstanding {money(bill)} ·{' '}
              {bill.method === 'manual_pos'
                ? 'Confirm only after POS approval.'
                : 'Confirm only after verifying the hotel’s bank credit.'}
            </p>
            <EditUnpaid
              outletId={outletId}
              reference={bill.id}
              disabled={busy}
              onSaved={() => {
                setAmount('');
                setReference('');
                opened.current = false;
                select(null);
                notify('Order updated. Review the new balance before collecting payment.');
                void bills.refetch();
              }}
            />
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
                        body: JSON.stringify({
                          amountMinor: bill.dueMinor,
                          currency: bill.currency,
                        }),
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
                value={fullAmount ? (bill.dueMinor / 100).toFixed(2) : amount}
                readOnly={fullAmount}
                disabled={busy}
                onChange={(e) => {
                  setAmount(e.target.value);
                  notify('');
                }}
              />
            </label>
            {bill.method === 'manual_pos' && !!devicesBank.data?.length && (
              <label>
                Bank terminal
                <select
                  value={terminal}
                  onChange={(e) => {
                    setFullAmount(false);
                    chooseTerminal(e.target.value);
                    setReference('');
                  }}
                >
                  <option value="">Other POS</option>
                  {devicesBank.data.map((d) => (
                    <option key={d.terminal} value={d.terminal}>
                      Moniepoint · {d.label} · {d.terminal}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {terminal && (
              <div key={terminal}>
                <label>
                  Moniepoint payment
                  <select required name="channel" defaultValue="">
                    <option value="">Select channel</option>
                    <option value="card">Card</option>
                    <option value="transfer">POS transfer</option>
                  </select>
                </label>
                <label>
                  <input type="checkbox" required name="checked" /> I checked the bank record and
                  confirmed the amount and reference. Verification is manual.
                </label>
              </div>
            )}
            <label>
              {terminal
                ? 'Full Moniepoint transaction reference'
                : bill.method === 'manual_pos'
                  ? 'Approved terminal transaction reference (RRN, optional)'
                  : 'Credited bank transaction reference (optional)'}
              <input
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
                required={!!terminal}
                minLength={4}
                maxLength={80}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                autoComplete="off"
              />
            </label>
            <div className="payment-confirmation">
              <label>
                <input
                  type="checkbox"
                  checked={fullAmount}
                  disabled={busy || (!!amount && !amountMatches)}
                  onChange={(e) => {
                    setFullAmount(e.target.checked);
                    notify('');
                  }}
                />
                Use full balance · {money(bill)}
              </label>
              <button
                type="submit"
                className="ops-button is-primary"
                disabled={busy || (!fullAmount && !amountMatches)}
              >
                {busy ? 'Processing…' : 'Mark paid'}
              </button>
            </div>
            {amount && !amountMatches && (
              <p role="alert">
                The amount must match the outstanding balance. Check the payment before continuing.
              </p>
            )}
            {!initialNumber && (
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
            )}
          </form>
        </>
      ) : initialNumber ? (
        !confirmed &&
        (bills.isFetching ? (
          <p>Checking balance…</p>
        ) : (
          <p role="alert">This order is unavailable or has changed. Reopen it from My orders.</p>
        ))
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ScanCheck key={outletId} outlet={outletId} review={reviewPayment} />
            <PaymentMonitor key={'payments-' + outletId} outlet={outletId} />
          </div>
          <div className="manual-tools">
            <strong>{count} Not Paid</strong>
            <BulkPayments
              outletId={outletId}
              bills={filtered ?? []}
              disabled={busy || bills.isFetching || bills.isError}
              complete={() => setPage(0)}
            />
            <PaymentFilter
              outstanding
              label="Payment type"
              value={method}
              change={(value) => {
                choose(value);
                setPage(0);
              }}
            />
          </div>
          {bills.isError ? (
            <p role="alert">
              Could not load orders. <button onClick={() => void bills.refetch()}>Retry</button>
            </p>
          ) : bills.isLoading ? (
            <LoadingSkeleton label="Loading orders…" />
          ) : count ? (
            <>
              <ul
                ref={list}
                className="till-bill-list"
                data-view={view}
                aria-label="Outstanding manual orders"
              >
                {visible?.map((b) => (
                  <li key={b.id}>
                    <div className="cashier-order-identity till-bill-identity">
                      <strong>
                        <span className="desk-id">{b.number}</span> <SplitLabel bill={b} />
                        <OrderSavingsLabels bill={b} />
                        <ModifiedOrderLabel modified={b.modified} />
                      </strong>
                      {b.dailyNumber && (
                        <small>
                          <span className="record-label">Record ID:</span> {b.dailyNumber}
                        </small>
                      )}
                      <small>
                        <b>{b.destination}</b> ·{' '}
                        {b.alternatives?.length
                          ? 'Cash disabled'
                          : b.method === 'manual_pos'
                            ? 'POS'
                            : 'Transfer'}
                      </small>
                    </div>
                    <strong className="cashier-balance till-bill-amount">{money(b)}</strong>
                    {b.split && assignment && (
                      <SplitSales
                        property={assignment.propertyId}
                        order={b.id}
                        label="Split sales"
                      />
                    )}
                    <TillOrderDetailsButton outletId={outletId} number={b.number} />
                    <PrintOrder outletId={outletId} reference={b.id} label="Print" />
                    <button
                      className="ops-button order-action action-payment"
                      title={b.alternatives?.length ? 'Change payment method' : 'Pay'}
                      aria-label={b.alternatives?.length ? 'Change payment method' : 'Pay'}
                      onClick={() => reviewPayment(b.number)}
                    >
                      {b.alternatives?.length ? (
                        <ArrowLeftRight size={17} aria-hidden />
                      ) : (
                        <>
                          <WalletCards size={17} aria-hidden /> Pay
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {count > pageSize && (
                <nav aria-label="Manual payment pages" className="cashier-pages">
                  <button
                    type="button"
                    className="ops-button"
                    disabled={!current}
                    onClick={() => setPage(current - 1)}
                  >
                    Previous
                  </button>
                  <span aria-live="polite">
                    {first + 1}–{Math.min(first + pageSize, count)} of {count}
                  </span>
                  <button
                    type="button"
                    className="ops-button"
                    disabled={first + pageSize >= count}
                    onClick={() => setPage(current + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          ) : method === 'cash_on_delivery' ? (
            <p>
              Use Cashier till for regular cash orders. Only cash orders requiring a change of
              method appear here.
            </p>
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

export async function loadManualBills(
  path: string,
  number: string,
  signal: AbortSignal,
  paginate = true,
  period: TillPeriod = 'all',
) {
  const url = path + '?' + new URLSearchParams({ settlement: 'enabled', number, period });
  if (!paginate) return api<Bill[]>(url, { signal });
  const all = new Map<string, Bill>();
  const seen = new Set<string>();
  let cursor = '';
  do {
    if (seen.has(cursor)) throw Error('Repeated payment page');
    seen.add(cursor);
    const result: Bill[] | { orders: Bill[]; nextCursor: string | null } = await api(
      url + '&view=mobile&after=' + cursor,
      { signal },
    );
    if (Array.isArray(result)) return result;
    for (const row of result.orders) all.set(row.id, row);
    cursor = result.nextCursor ?? '';
  } while (cursor);
  return [...all.values()];
}
