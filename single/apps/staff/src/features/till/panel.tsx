import { Wallet } from 'lucide-react';
import { PrintOrder } from '../assisted-orders/print-order.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';

type Bill = {
  id: string;
  number: string;
  status: string;
  totalMinor: number;
  refundMinor: number;
  dueMinor: number;
};
type Till = {
  currency: string;
  day: { id: string; collectionMode: string } | null;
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
export function TillPanel({ outletId }: { outletId: string }) {
  const actor = currentUser()!;
  const key = 'hotelqr.cash.pending.' + actor.id + '.' + outletId;
  const [pending, setPending] = useState<Collection | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  });
  const [number, search] = useState(''),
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
  const query = useQuery({
    queryKey: ['cashier-till', actor.id, outletId, number, cursor],
    queryFn: () =>
      api<Till>(base + '?' + new URLSearchParams({ number, ...(cursor ? { cursor } : {}) })),
    refetchInterval: 15000,
  });
  const data = query.data;
  const currency = data?.currency ?? 'NGN';
  const money = (n: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n / 100);
  const bill = data?.orders.find((row) => row.id === id);
  const change = parseMoney(received) - parseMoney(amount);
  async function submit(action: () => Promise<string>) {
    working(true);
    announce('');
    try {
      announce(await action());
      await query.refetch();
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
    sessionStorage.setItem(key, JSON.stringify(input));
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
        sessionStorage.removeItem(key);
        setPending(null);
      }
      throw e;
    }
    sessionStorage.removeItem(key);
    setPending(null);
    setLastCollection(input.orderId);
    pick('');
    apply('');
    tender('');
    return (
      'Collected ' +
      money(input.amountMinor) +
      '. Change due ' +
      money(input.tenderedMinor - input.amountMinor) +
      (drawerFailed ? '. Check the cash drawer. Do not collect again.' : '.')
    );
  }
  return (
    <section className="assisted-panel" aria-label="Cashier till">
      <header className="assisted-heading">
        <span className="assisted-symbol">
          <Wallet aria-hidden size={21} />
        </span>
        <h2>Cashier till</h2>
      </header>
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
          <p>Open the outlet business day in Finance to start collecting cash.</p>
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
            <label>
              Find a cash bill
              <input
                type="search"
                value={number}
                placeholder="Order number"
                onChange={(e) => {
                  search(e.target.value);
                  page('');
                  pick('');
                }}
              />
            </label>
            <label>
              Bill
              <select
                value={id}
                onChange={(e) => {
                  pick(e.target.value);
                  const row = data.orders.find((x) => x.id === e.target.value);
                  apply(row ? (row.dueMinor / 100).toFixed(2) : '');
                  tender('');
                }}
              >
                <option value="">Select a bill</option>
                {data.orders.map((row) => (
                  <option disabled={!row.dueMinor && !row.refundMinor} key={row.id} value={row.id}>
                    {row.number} · {row.status} ·{' '}
                    {row.refundMinor
                      ? money(row.refundMinor) + ' refund due'
                      : money(row.dueMinor) + ' due'}
                  </option>
                ))}
              </select>
            </label>
            <div>
              {cursor && (
                <button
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
            {bill && <PrintOrder outletId={outletId} reference={bill.id} />}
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
                    counted('');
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
