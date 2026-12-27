import { ArrowLeftRight, WalletCards } from 'lucide-react';
import { ModifiedOrderLabel } from '../assisted-orders/order-change-history.js';
import { TillOrderDetailsButton } from './order-details.js';
import { OrderSavingsLabels, type OrderSavings } from './order-savings.js';
import type { TillPeriod, TillView } from './view-options.js';
import { SplitLabel } from './split-label.js';
import { BulkPayments } from './bulk-payments.js';
import { useNavigate } from '@tanstack/react-router';
import { EditUnpaid } from '../assisted-orders/edit-unpaid.js';
import { SummaryReport } from '../../desktop/daily-summary.js';
import { CashKeys } from '../../desktop/cash.js';
import { pos, vault } from '../../desktop/bridge.js';
import { Wallet } from 'lucide-react';
import { PrintOrder, automaticReceipt } from '../assisted-orders/print-order.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';

type Bill = OrderSavings & {
  modified?: boolean;
  split?: boolean;
  revision: number;
  id: string;
  number: string;
  dailyNumber?: string;
  destination?: string;
  status: string;
  totalMinor: number;
  refundMinor: number;
  dueMinor: number;
};
export type Till = {
  today: string;
  propertyId: string;
  currency: string;
  day: { businessDate: string; id: string; collectionMode: string } | null;
  shift: { id: string; registerName: string } | null;
  orders: Bill[];
  nextCursor: string | null;
};
type Collection = {
  requestId: string;
  orderId: string;
  shiftId: string;
  amountMinor: number;
  tenderedMinor: number;
};
function parseMoney(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, cents = ''] = value.split('.');
  const amount = Number(whole) * 100 + Number(cents.padEnd(2, '0'));
  return amount <= 2147483647 ? amount : NaN;
}
export function TillPanel({
  outletId,
  initialNumber = '',
  period = 'shift',
  view = 'list',
}: {
  outletId: string;
  initialNumber?: string;
  period?: TillPeriod;
  view?: TillView;
}) {
  const navigate = useNavigate();
  const [closed, finish] = useState('');
  const actor = currentUser()!;
  const client = useQueryClient();
  const key = 'hotelqr.cash.pending.' + actor.id + '.' + outletId;
  const [pending, setPending] = useState<Collection | null>(() => {
    try {
      return JSON.parse(vault.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  });
  const [number, search] = useState(initialNumber),
    [cursor, page] = useState(''),
    [id, pick] = useState('');
  const [register, name] = useState(''),
    [float, opening] = useState(''),
    [count, counted] = useState('');
  const [amount, apply] = useState(''),
    [received, tender] = useState(''),
    [notice, announce] = useState(''),
    [busy, working] = useState(false);
  const [lastCollection, setLastCollection] = useState('');
  const base = '/api/v1/staff/outlets/' + outletId + '/till';
  const dateFilter = initialNumber ? 'all' : period;
  const query = useQuery({
    queryKey: ['cashier-till', actor.id, outletId, number, cursor, dateFilter],
    queryFn: () =>
      api<Till>(
        base +
          '?' +
          new URLSearchParams({ number, period: dateFilter, ...(cursor ? { cursor } : {}) }),
      ),
    refetchInterval: 15000,
  });
  const data = query.data;
  useEffect(() => {
    page('');
    pick('');
  }, [dateFilter]);
  const currency = data?.currency ?? 'NGN';
  const money = (n: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n / 100);
  const bill = data?.orders.find((row) =>
    initialNumber ? row.number === initialNumber : row.id === id,
  );
  const focusDue = initialNumber ? bill?.dueMinor : undefined;
  useEffect(() => {
    if (focusDue !== undefined) {
      apply((focusDue / 100).toFixed(2));
      tender('');
    }
  }, [focusDue, data?.shift?.id]);
  const change = parseMoney(received) - parseMoney(amount);
  async function submit(action: () => Promise<string>) {
    working(true);
    announce('');
    try {
      const result = await action();
      // A cashier may immediately reopen a partial bill under another search.
      await client.invalidateQueries({ queryKey: ['cashier-till', actor.id, outletId] });
      announce(result);
    } catch (e) {
      announce(e instanceof Error ? e.message : 'Request failed. Check your connection and retry.');
    } finally {
      working(false);
    }
  }
  function post<T>(path: string, body: unknown) {
    return api<T>(base + '/' + path, { method: 'POST', body: JSON.stringify(body) });
  }
  async function collect(input: Collection) {
    vault.setItem(key, JSON.stringify(input));
    setPending(input);
    let drawerFailed: boolean;
    try {
      drawerFailed = !!(await post<{ drawerFailed?: boolean }>('collect', input))?.drawerFailed;
    } catch (e) {
      // A definitive client rejection cannot have committed this collection.
      if (
        e &&
        typeof e === 'object' &&
        'status' in e &&
        [400, 403, 404, 409].includes(Number(e.status))
      ) {
        vault.removeItem(key);
        setPending(null);
      }
      throw e;
    }
    vault.removeItem(key);
    setPending(null);
    announce('Payment recorded. Preparing receipt…');
    const printed = await automaticReceipt(outletId, input.orderId, input.requestId);
    setLastCollection(input.orderId);
    pick('');
    apply('');
    tender('');
    return (
      'Collected ' +
      money(input.amountMinor) +
      '. Change due ' +
      money(input.tenderedMinor - input.amountMinor) +
      (drawerFailed ? '. Check the cash drawer. Do not collect again.' : '.') +
      printed
    );
  }
  return (
    <section className="assisted-panel cashier-till" aria-label="Cashier till">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Wallet aria-hidden size={21} />
        </span>
        <h2>Cashier till</h2>
      </header>
      {initialNumber &&
        data &&
        !lastCollection &&
        (bill ? (
          <p>
            {bill.destination} · {bill.number} <SplitLabel bill={bill} />
            <OrderSavingsLabels bill={bill} /> · {money(bill.dueMinor)} due
            {!data.shift ? ' · Open your till to collect cash.' : ''}
          </p>
        ) : (
          <p role="alert">Cash bill unavailable. Check the payment method and order status.</p>
        ))}
      {closed && pos && (
        <SummaryReport site={outletId} final={closed} close={() => void pos?.lock()} />
      )}
      {data?.day?.businessDate && data.day.businessDate.slice(0, 10) < data.today && (
        <p role="alert">
          Still on {data.day.businessDate.slice(0, 10)}. Ask Finance to reconcile before starting
          today.
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {lastCollection && (
        <PrintOrder outletId={outletId} reference={lastCollection} label="Print payment receipt" />
      )}
      {query.isError && <p role="alert">Till unavailable. Check your connection and refresh.</p>}
      {!data && !query.isError && <LoadingSkeleton label="Loading till…" />}
      {pending && (
        <div>
          <p>Confirm the result of your last cash collection before taking more cash.</p>
          <button
            className="ops-button"
            disabled={busy}
            onClick={() => void submit(() => collect(pending))}
          >
            Check collection
          </button>
        </div>
      )}
      {!pending &&
        data &&
        (!data.day ? (
          <div>
            <p>
              Waiting for the business day. Finance can open it manually. Scheduled openings are
              checked every minute.
            </p>
            {data.today &&
              actor.roles.some(
                (r) =>
                  r.propertyId === data.propertyId &&
                  (!r.outletId || r.outletId === outletId) &&
                  ['front_desk', 'accountant', 'manager', 'property_admin', 'group_admin'].includes(
                    r.role,
                  ),
              ) && (
                <form
                  className="assisted-editor"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = parseMoney(float);
                    if (
                      !Number.isFinite(n) ||
                      !confirm('Open ' + data.today + ' with outlet float ' + money(n) + '?')
                    )
                      return;
                    void submit(async () => {
                      await api('/api/v1/admin/finance/business-days/open', {
                        method: 'POST',
                        body: JSON.stringify({
                          outletId,
                          propertyId: data.propertyId,
                          businessDate: data.today,
                          openingFloatMinor: n,
                          currency,
                        }),
                      });
                      opening('');
                      return 'Business day opened. Count your own till float.';
                    });
                  }}
                >
                  <label>
                    Outlet float ({currency})
                    <input
                      required
                      inputMode="decimal"
                      value={float}
                      onChange={(e) => opening(e.target.value)}
                    />
                  </label>
                  <button
                    className="ops-button"
                    disabled={busy || !Number.isFinite(parseMoney(float))}
                  >
                    Open business day · {data.today}
                  </button>
                </form>
              )}
          </div>
        ) : data.day.collectionMode === 'legacy' ? (
          <p>
            This business day uses delivery-based closeout. Cashier tills start with the next
            business day.
          </p>
        ) : !data.shift ? (
          <form
            className="assisted-editor"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(async () => {
                await post('open', {
                  registerName: register.trim(),
                  openingMinor: parseMoney(float),
                });
                return 'Till opened.';
              });
            }}
          >
            <label>
              Till name
              <input
                required
                value={register}
                onChange={(e) => name(e.target.value)}
                maxLength={60}
              />
            </label>
            <label>
              Opening float ({currency})
              <input
                required
                inputMode="decimal"
                value={float}
                onChange={(e) => opening(e.target.value)}
              />
            </label>
            <button
              className="ops-button"
              disabled={busy || !register.trim() || !Number.isFinite(parseMoney(float))}
            >
              Open till
            </button>
          </form>
        ) : (
          <>
            <strong>{data.shift.registerName}</strong>
            {!initialNumber && (
              <>
                <div className="cashier-find">
                  <div className="cash-bill-search">
                    <label>
                      Find a cash bill
                      <input
                        type="search"
                        disabled={busy}
                        value={number}
                        placeholder="Order, label, room, table or item"
                        maxLength={80}
                        onChange={(e) => {
                          search(e.target.value);
                          page('');
                          pick('');
                        }}
                      />
                    </label>
                    <BulkPayments
                      outletId={outletId}
                      bills={data.orders}
                      currency={currency}
                      shiftId={data.shift.id}
                      disabled={busy || query.isFetching || query.isError}
                      complete={() => {
                        pick('');
                        apply('');
                        tender('');
                      }}
                    />
                  </div>
                </div>
                <ul className="till-bill-list" data-view={view} aria-label="Cash orders">
                  {data.orders
                    .filter((row) => row.dueMinor || row.refundMinor)
                    .map((row) => (
                      <li key={row.id}>
                        <span className="till-bill-identity">
                          <strong>
                            {row.destination} <SplitLabel bill={row} />
                            <OrderSavingsLabels bill={row} />
                            <ModifiedOrderLabel modified={row.modified} />
                          </strong>
                          <small>
                            {row.number}
                            {row.dailyNumber && ' · Record ID: ' + row.dailyNumber}
                          </small>
                        </span>
                        <b className="till-bill-amount">
                          {row.refundMinor
                            ? money(row.refundMinor) + ' refund due'
                            : money(row.dueMinor) + ' due'}
                        </b>
                        <TillOrderDetailsButton number={row.number} outletId={outletId} />
                        <button
                          type="button"
                          className="ops-button order-action action-payment"
                          aria-pressed={id === row.id}
                          disabled={busy || query.isFetching || query.isError}
                          onClick={() => {
                            announce('');
                            setLastCollection('');
                            pick(row.id);
                            apply((row.dueMinor / 100).toFixed(2));
                            tender('');
                          }}
                        >
                          <WalletCards size={17} aria-hidden /> {row.refundMinor ? 'Refund' : 'Pay'}
                        </button>
                      </li>
                    ))}
                </ul>
                <div>
                  {cursor && (
                    <button
                      disabled={busy}
                      className="ops-button"
                      onClick={() => {
                        page('');
                        pick('');
                      }}
                    >
                      Newest bills
                    </button>
                  )}{' '}
                  {data.nextCursor && (
                    <button
                      disabled={busy}
                      className="ops-button"
                      onClick={() => {
                        page(data.nextCursor!);
                        pick('');
                      }}
                    >
                      Older bills
                    </button>
                  )}
                </div>
              </>
            )}
            {bill && bill.refundMinor > 0 && (
              <button
                className="ops-button"
                disabled={busy}
                onClick={() =>
                  void submit(async () => {
                    await post('payout', {
                      shiftId: data.shift!.id,
                      orderId: bill.id,
                      requestId: crypto.randomUUID(),
                      amountMinor: bill.refundMinor,
                      tenderedMinor: bill.refundMinor,
                    });
                    return 'Cash refund recorded: ' + money(bill.refundMinor);
                  })
                }
              >
                Record refund paid · {money(bill.refundMinor)}
              </button>
            )}
            {bill && (
              <div className={pos ? 'pos-cash-actions' : undefined}>
                <PrintOrder outletId={outletId} reference={bill.id} />
                {!initialNumber && bill.dueMinor > 0 && (
                  <button
                    type="button"
                    className="ops-button order-icon"
                    title="Change payment method"
                    aria-label="Change payment method"
                    disabled={busy}
                    onClick={() =>
                      void navigate({
                        to: '/assisted-orders/cashier',
                        search: {
                          outletId,
                          bill: bill.number,
                          collection: 'cash',
                          editMethod: true,
                        },
                      })
                    }
                  >
                    <ArrowLeftRight size={18} aria-hidden />
                  </button>
                )}
                {bill.dueMinor > 0 && (
                  <EditUnpaid
                    outletId={outletId}
                    reference={bill.id}
                    disabled={busy}
                    onSaved={() => {
                      apply('');
                      tender('');
                      announce('Order updated. Check the new balance.');
                      void query.refetch();
                    }}
                  />
                )}
                {pos && bill.dueMinor > 0 && (
                  <CashKeys
                    key={bill.id}
                    amount={amount}
                    currency={currency}
                    busy={busy}
                    tender={tender}
                  />
                )}
              </div>
            )}
            {bill && bill.dueMinor > 0 && (
              <form
                className="assisted-editor"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = {
                    requestId: crypto.randomUUID(),
                    orderId: bill.id,
                    shiftId: data.shift!.id,
                    amountMinor: parseMoney(amount),
                    tenderedMinor: parseMoney(received),
                  };
                  void submit(() => collect(input));
                }}
              >
                <label>
                  Apply to bill ({currency})
                  <input
                    required
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => apply(e.target.value)}
                  />
                </label>
                <label>
                  Cash received ({currency})
                  <input
                    required
                    inputMode="decimal"
                    value={received}
                    onChange={(e) => tender(e.target.value)}
                  />
                </label>
                {Number.isFinite(change) && change >= 0 && <p>Change due {money(change)}</p>}
                <button
                  className="ops-button is-primary"
                  disabled={
                    busy ||
                    query.isError ||
                    !Number.isFinite(change) ||
                    change < 0 ||
                    parseMoney(amount) <= 0 ||
                    parseMoney(amount) > bill.dueMinor
                  }
                >
                  Record collection
                </button>
              </form>
            )}
            <details>
              <summary>Close this till</summary>
              <form
                className="assisted-editor"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(async () => {
                    const r = await post<{ expectedMinor: number; countedMinor: number }>(
                      data.shift!.id + '/close',
                      { countedMinor: parseMoney(count) },
                    );
                    if (pos) finish('shift-' + data.shift!.id);
                    counted('');
                    setLastCollection('');
                    opening('');
                    name('');
                    pick('');
                    return 'Till closed. Variance ' + money(r.countedMinor - r.expectedMinor) + '.';
                  });
                }}
              >
                <label>
                  Counted drawer cash ({currency})
                  <input
                    required
                    inputMode="decimal"
                    value={count}
                    onChange={(e) => counted(e.target.value)}
                  />
                </label>
                <button
                  className="ops-button"
                  disabled={busy || !Number.isFinite(parseMoney(count))}
                >
                  Submit count and close
                </button>
              </form>
            </details>
          </>
        ))}
    </section>
  );
}
