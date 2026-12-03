import { Folios } from '../till/folios.js';
import { Handover } from '../till/handover.js';
import { ManualPayments } from '../till/manual-payments.js';
import { TableChecks } from '../till/checks.js';
import { TillPanel } from '../till/panel.js';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistedDraft, AssistedPlacement } from '@hotelqr/contracts';
import { api, ApiError } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { PaymentResult, methodNames, type Receipt, type Method } from './payment-result.js';
import './style.css';

const endpoint = '/api/v1/staff/assisted-orders';
type Outlet = { id: string; name: string; property: string; open: boolean };
type Option = { id: string; name: string; priceDeltaMinor: string; allergenTags: string[] };
type Item = {
  id: string;
  name: string;
  priceMinor: string;
  allergenTags: string[];
  modifierGroups: {
    id: string;
    name: string;
    type: string;
    min: number;
    max: number | null;
    options: Option[];
  }[];
};
type Context = {
  paused: boolean;
  currency: string;
  checkoutMethods?: Method[];
  cardAvailable: boolean;
  bankTransferAvailable?: boolean;
  rooms: { id: string; number: string; roomChargeAvailable: boolean }[];
  tables: { id: string; label: string }[];
  items: Item[];
};
type Line = AssistedDraft['items'][number] & { key: string; name: string; options: string };
type Quote = {
  verification?: string;
  itemsSubtotal: string;
  serviceCharge: string;
  ofWhichVat: string;
  total: string;
  currency: string;
};

type Pending = { body: AssistedPlacement; destination: string };
const money = (minor: number | string, currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(minor) / 100);
const post = <T,>(path: string, body: unknown) =>
  api<T>(endpoint + path, { method: 'POST', body: JSON.stringify(body) });
const message = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.');

function ItemEditor({
  item,
  currency,
  onAdd,
}: {
  item: Item;
  currency: string;
  onAdd: (line: Line) => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const selectedModifiers: Line['selectedModifiers'] = [];
  const names: string[] = [];
  let unit = Number(item.priceMinor);
  let valid = true;
  for (const group of item.modifierGroups) {
    let count = 0;
    for (const option of group.options) {
      const qty = counts[option.id] || 0;
      if (qty) {
        count += qty;
        unit += Number(option.priceDeltaMinor) * qty;
        names.push(qty + ' × ' + option.name);
        selectedModifiers.push({ groupId: group.id, optionId: option.id, qty });
      }
    }
    if (
      count < group.min ||
      (group.max !== null && count > group.max) ||
      (group.type === 'single' && count > 1)
    )
      valid = false;
  }
  return (
    <form
      className="assisted-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid)
          onAdd({
            key: crypto.randomUUID(),
            outletMenuItemId: item.id,
            name: item.name,
            options: names.join(', '),
            quantity,
            unitPriceMinor: unit,
            notes: notes.trim() || null,
            selectedModifiers,
          });
      }}
    >
      {item.allergenTags.length > 0 && <small>Contains {item.allergenTags.join(', ')}</small>}
      {item.modifierGroups.map((group) => (
        <fieldset key={group.id}>
          <legend>{group.name}</legend>
          <small>
            Choose {group.min} to {group.type === 'single' ? 1 : (group.max ?? 'any number')}
          </small>
          {group.options.map((option) => (
            <label key={option.id} className="assisted-option">
              <span>
                {option.name} · {money(option.priceDeltaMinor, currency)}
                {option.allergenTags.length > 0 && (
                  <small>Contains {option.allergenTags.join(', ')}</small>
                )}
              </span>
              {group.type === 'single' ? (
                <input
                  type="checkbox"
                  checked={Boolean(counts[option.id])}
                  onChange={(event) =>
                    setCounts({
                      ...counts,
                      ...Object.fromEntries(group.options.map((o) => [o.id, 0])),
                      [option.id]: Number(event.target.checked),
                    })
                  }
                />
              ) : (
                <input
                  type="number"
                  aria-label={option.name + ' quantity'}
                  min="0"
                  max={Math.min(20, group.max ?? 20)}
                  value={counts[option.id] ?? 0}
                  onChange={(event) =>
                    setCounts({ ...counts, [option.id]: Number(event.target.value) })
                  }
                />
              )}
            </label>
          ))}
        </fieldset>
      ))}
      <label>
        Quantity
        <input
          type="number"
          required
          min="1"
          max="99"
          value={quantity || ''}
          onChange={(e) => setQuantity(Number(e.target.value))}
        />
      </label>
      <label>
        Kitchen notes (optional)
        <textarea maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <button className="ops-button" disabled={!valid || quantity < 1}>
        Add to order · {money(unit * quantity, currency)}
      </button>
    </form>
  );
}

export function AssistedOrders() {
  const client = useQueryClient();
  const user = currentUser()!;
  const storage = 'hotelqr.assisted.pending.' + user.id;
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(storage) ?? sessionStorage.getItem(storage) ?? 'null');
    } catch {
      return null;
    }
  });
  const [connected, setConnected] = useState(navigator.onLine);
  const submitting = useRef(false);
  useEffect(() => {
    const sync = () => setConnected(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  const [view, setView] = useState('order');
  const receptionAccess = user.roles.some(
    (r) =>
      !r.outletId && ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const [outletId, setOutlet] = useState('');
  const [destination, setDestination] = useState('');
  const [checkoutId, setCheckoutId] = useState('');
  const [method, setMethod] = useState<Method>('cash_on_delivery');
  const [guestName, setGuestName] = useState('');
  const [search, setSearch] = useState('');
  const [itemId, setItem] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [placedAt, setPlacedAt] = useState('');
  const outlets = useQuery({
    queryKey: ['assisted-outlets', user.id],
    queryFn: () => api<Outlet[]>(endpoint + '/outlets'),
  });
  const context = useQuery({
    queryKey: ['assisted-menu', user.id, outletId],
    enabled: Boolean(outletId),
    queryFn: () => api<Context>(endpoint + '/outlets/' + outletId),
  });
  const unfinished = useQuery({
    queryKey: ['assisted-pending-cards', user.id],
    queryFn: () => api<(Receipt & { destination: string })[]>(endpoint + '/pending-cards'),
  });
  const menu = context.data;
  const outlet = outlets.data?.find((o) => o.id === outletId);
  const item = menu?.items.find((i) => i.id === itemId);
  const filtered =
    menu?.items.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const [kind, locationId] = destination.split('/');
  const destinationLabel =
    kind === 'pickup'
      ? 'Outlet pickup'
      : kind === 'table'
        ? 'Table ' + menu?.tables.find((t) => t.id === locationId)?.label
        : 'Room ' + menu?.rooms.find((r) => r.id === locationId)?.number;
  const location = (outlet?.name ?? '') + ' · ' + destinationLabel;
  const eligibleRoom =
    kind === 'room' && menu?.rooms.some((r) => r.id === locationId && r.roomChargeAvailable);
  const methods: Method[] = [
    ...(menu?.checkoutMethods ?? (['cash_on_delivery'] as Method[])).filter(
      (m) => !['card', 'room_charge'].includes(m),
    ),
    ...(menu?.cardAvailable ? ['card' as const] : []),
    ...(eligibleRoom ? ['room_charge' as const] : []),
  ];
  const selected = methods.includes(method) ? method : (methods[0] ?? 'cash_on_delivery');
  const resetPayment = () => {
    setMethod('cash_on_delivery');
    setGuestName('');
  };
  const draft = (): Omit<AssistedDraft, 'payment'> => ({
    outletId,
    destination:
      kind === 'table' || kind === 'room' ? { kind, id: locationId! } : { kind: 'pickup' },
    items: lines.map(({ key, name, options, ...line }) => line),
  });
  async function review() {
    setBusy(true);
    setError('');
    try {
      const id = crypto.randomUUID();
      setCheckoutId(id);
      setMethod(selected);
      setQuote(
        await post<Quote>('/review', {
          ...draft(),
          payment:
            selected === 'room_charge'
              ? { method: selected, guestName, checkoutId: id }
              : { method: selected },
        }),
      );
    } catch (e) {
      setError(message(e));
      void context.refetch();
    } finally {
      setBusy(false);
    }
  }
  async function submit(attempt: Pending) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const cash = attempt.body.payment?.method === 'cash_on_delivery';
      (cash ? localStorage : sessionStorage).setItem(storage, JSON.stringify(attempt));
      setPending(attempt);
      if (!navigator.onLine) {
        setError(
          cash
            ? 'Cash order saved on this device. Send it when the connection returns.'
            : 'Connect to verify this payment.',
        );
        return;
      }
      const result = await post<Receipt>('', attempt.body);
      setReceipt(result);
      setPlacedAt(attempt.destination);
      resetPayment();
      sessionStorage.removeItem(storage);
      localStorage.removeItem(storage);
      setPending(null);
      setQuote(null);
      setLines([]);
      setItem('');
      setDestination('');
      void client.invalidateQueries();
    } catch (e) {
      if (e instanceof ApiError && [400, 403, 404, 409, 422].includes(e.status)) {
        sessionStorage.removeItem(storage);
        localStorage.removeItem(storage);
        setPending(null);
        setQuote(null);
        void context.refetch();
      }
      setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="staff-page ops-workspace assisted-page">
      <header className="staff-page__header">
        <div>
          <h1>Place an order</h1>
          <p>Take a guest’s order for outlet pickup, table service or room delivery.</p>
        </div>
      </header>
      {!connected && (
        <p role="status" className="assisted-alert">
          Offline · kitchen acknowledgement and electronic payments require a connection.
        </p>
      )}
      <nav className="assisted-tabs" aria-label="Staff ordering tools">
        {[
          ['order', 'Place an order'],
          ['cash', 'Cashier & payments'],
          ['checks', 'Table checks'],
          ...(user.roles.some((r) => ['manager', 'property_admin', 'group_admin'].includes(r.role))
            ? [['handover', 'Service handover']]
            : []),
          ...(receptionAccess ? [['folios', 'Reception folios']] : []),
        ].map(([value, label]) => (
          <button
            type="button"
            className={'ops-button' + (view === value ? ' is-primary' : '')}
            aria-pressed={view === value}
            key={value}
            onClick={() => setView(value!)}
          >
            {label}
          </button>
        ))}
      </nav>
      {view !== 'order' && view !== 'folios' && (
        <label className="assisted-panel">
          Service outlet
          <select
            value={outletId}
            disabled={Boolean(lines.length || pending)}
            onChange={(e) => {
              setOutlet(e.target.value);
              setDestination('');
              setItem('');
              resetPayment();
            }}
          >
            <option value="">Select outlet</option>
            {outlets.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {view === 'folios' && receptionAccess && <Folios />}
      {view === 'handover' && outletId && <Handover key={outletId} outletId={outletId} />}
      {view === 'order' && (
        <>
          {error && (
            <p role="alert" className="assisted-alert">
              {error}
            </p>
          )}
          {receipt ? (
            <section className="assisted-panel" role="status">
              <h2>
                Order {receipt.number}
                {receipt.paymentMethod === 'card' ? '' : ' placed'}
              </h2>
              <p>{placedAt}</p>
              <p>
                {money(receipt.totalMinor, receipt.currency)}
                {receipt.paymentMethod === 'cash_on_delivery' ? ' · cash payment' : ''}
              </p>
              <PaymentResult key={receipt.id} order={receipt} />
              {receipt.paymentMethod.startsWith('manual_') && (
                <button className="ops-button" onClick={() => setView('cash')}>
                  Review manual payments
                </button>
              )}
              {receipt.paymentMethod === 'cash_on_delivery' && (
                <button className="ops-button is-primary" onClick={() => setView('cash')}>
                  Collect cash
                </button>
              )}
              <button className="ops-button" onClick={() => setReceipt(null)}>
                Start another order
              </button>
            </section>
          ) : pending ? (
            <section className="assisted-panel" aria-live="polite">
              <h2>
                {busy
                  ? 'Submitting order…'
                  : connected
                    ? 'Confirm order status'
                    : 'Saved on this device'}
              </h2>
              <p>{pending.destination}</p>
              {!busy && (
                <>
                  <p>Retry this submission to retrieve its order number or finish placing it.</p>
                  <button
                    className="ops-button is-primary"
                    disabled={!connected}
                    onClick={() => void submit(pending)}
                  >
                    Retry same order
                  </button>
                </>
              )}
            </section>
          ) : (
            <div className="assisted-layout">
              <fieldset disabled={busy || Boolean(quote)} className="assisted-panel">
                <legend>Order details</legend>
                <label>
                  Service outlet
                  <select
                    value={outletId}
                    disabled={lines.length > 0}
                    onChange={(e) => {
                      resetPayment();
                      setOutlet(e.target.value);
                      setDestination('');
                      setItem('');
                      setSearch('');
                      setError('');
                    }}
                  >
                    <option value="">Select an outlet</option>
                    {outlets.data?.map((o) => (
                      <option key={o.id} value={o.id} disabled={!o.open}>
                        {o.property} · {o.name}
                        {!o.open ? ' (paused)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {outlets.isLoading && <p>Loading outlets…</p>}
                {outlets.data?.length === 0 && <p>No outlets are assigned for ordering.</p>}
                {outlets.error && (
                  <button className="ops-button" onClick={() => void outlets.refetch()}>
                    Retry loading outlets
                  </button>
                )}
                {context.isFetching && !menu && <p>Loading menu and destinations…</p>}
                {context.error && (
                  <button className="ops-button" onClick={() => void context.refetch()}>
                    Retry loading menu
                  </button>
                )}
                {menu && (
                  <>
                    <label>
                      Destination
                      <select
                        value={destination}
                        onChange={(e) => {
                          resetPayment();
                          setDestination(e.target.value);
                        }}
                      >
                        <option value="">Select a destination</option>
                        <option value="pickup">Outlet pickup</option>
                        <optgroup label="Tables">
                          {menu.tables.map((t) => (
                            <option key={t.id} value={'table/' + t.id}>
                              Table {t.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Rooms">
                          {menu.rooms.map((r) => (
                            <option key={r.id} value={'room/' + r.id}>
                              Room {r.number}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                    {destination && !menu.paused && (
                      <>
                        <label>
                          Payment method
                          <select
                            value={selected}
                            onChange={(e) => {
                              setMethod(e.target.value as Method);
                              setGuestName('');
                            }}
                          >
                            {!methods.length && <option>No payment methods enabled</option>}
                            {methods.map((m) => (
                              <option key={m} value={m}>
                                {methodNames[m]}
                              </option>
                            ))}
                          </select>
                        </label>
                        {selected === 'room_charge' && (
                          <label>
                            Registered guest name
                            <input
                              autoComplete="off"
                              maxLength={200}
                              value={guestName}
                              onChange={(e) => setGuestName(e.target.value)}
                            />
                          </label>
                        )}
                      </>
                    )}
                    {menu.paused ? (
                      <p>Ordering is paused at this outlet.</p>
                    ) : (
                      <>
                        <h2>Outlet menu</h2>
                        <label>
                          Search products
                          <input
                            type="search"
                            value={search}
                            onChange={(e) => {
                              setSearch(e.target.value);
                              setItem('');
                            }}
                          />
                        </label>
                        <label>
                          Product
                          <select value={itemId} onChange={(e) => setItem(e.target.value)}>
                            <option value="">
                              {filtered.length ? 'Select a product' : 'No matching products'}
                            </option>
                            {filtered.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} · {money(i.priceMinor, menu.currency)}
                              </option>
                            ))}
                          </select>
                        </label>
                        {item && (
                          <ItemEditor
                            key={item.id}
                            item={item}
                            currency={menu.currency}
                            onAdd={(line) => {
                              setLines([...lines, line]);
                              setItem('');
                              setSearch('');
                              setError('');
                            }}
                          />
                        )}
                      </>
                    )}
                  </>
                )}
              </fieldset>
              <section className="assisted-panel" aria-label="Order summary">
                <h2>{quote ? 'Confirm order' : 'Order summary'}</h2>
                {destination && <p>{location}</p>}
                {!lines.length && <p>Items you add will appear here.</p>}
                <ul>
                  {lines.map((line) => (
                    <li key={line.key}>
                      <div>
                        <strong>
                          {line.quantity} × {line.name}
                        </strong>
                        {line.options && <small>{line.options}</small>}
                        {line.notes && <small>{line.notes}</small>}
                      </div>
                      <div>
                        {money(line.unitPriceMinor * line.quantity, menu?.currency ?? 'NGN')}
                        {!quote && (
                          <button
                            className="ops-button"
                            disabled={busy}
                            aria-label={'Remove ' + line.name}
                            onClick={() => setLines(lines.filter((l) => l.key !== line.key))}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {quote ? (
                  <>
                    <dl>
                      {[
                        ['Items', quote.itemsSubtotal],
                        ['VAT included', quote.ofWhichVat],
                        ['Service charge', quote.serviceCharge],
                        ['Total due', quote.total],
                      ].map(([label, v]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{money(v!, quote.currency)}</dd>
                        </div>
                      ))}
                    </dl>
                    <p>
                      {methodNames[method]} · Taken by {user.name}
                    </p>
                    <div className="ops-actions">
                      <button className="ops-button" disabled={busy} onClick={() => setQuote(null)}>
                        Edit order
                      </button>
                      <button
                        className="ops-button is-primary"
                        disabled={busy}
                        onClick={() =>
                          void submit({
                            destination: location,
                            body: {
                              ...draft(),
                              payment:
                                method === 'room_charge'
                                  ? { method, verification: quote.verification! }
                                  : { method },
                              requestId: checkoutId,
                              expectedTotalMinor: Number(quote.total),
                            },
                          })
                        }
                      >
                        Place order
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    className="ops-button is-primary"
                    disabled={
                      busy ||
                      !destination ||
                      !lines.length ||
                      !menu ||
                      menu.paused ||
                      !methods.length ||
                      (selected === 'room_charge' && guestName.trim().length < 2)
                    }
                    onClick={() => void review()}
                  >
                    {busy ? 'Reviewing…' : 'Review order'}
                  </button>
                )}
              </section>
            </div>
          )}
        </>
      )}
      {view === 'checks' && outletId && menu && (
        <TableChecks
          key={outletId}
          outletId={outletId}
          tables={menu.tables}
          currency={menu.currency}
          rooms={menu.rooms.filter((r) => r.roomChargeAvailable)}
          card={menu.cardAvailable}
          transfer={!!menu.bankTransferAvailable}
        />
      )}
      {view === 'cash' && outletId && (
        <>
          <ManualPayments key={'manual' + outletId} outletId={outletId} />
          <TillPanel key={outletId} outletId={outletId} />
        </>
      )}
      {view === 'order' && !pending && !receipt && Boolean(unfinished.data?.length) && (
        <section className="assisted-panel">
          <h2>Your orders awaiting card payment</h2>
          <ul>
            {unfinished.data?.map((order) => (
              <li key={order.id}>
                <div>
                  <strong>{order.number}</strong>
                  <small>{order.destination}</small>
                </div>
                <button
                  className="ops-button"
                  onClick={() => {
                    setPlacedAt(order.destination);
                    setReceipt(order);
                  }}
                >
                  Resume payment
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
