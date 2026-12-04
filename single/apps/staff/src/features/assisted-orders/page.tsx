import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  MapPin,
  ReceiptText,
  ShoppingBasket,
  Store,
  Wallet,
  NotebookTabs,
  Handshake,
  BedDouble,
} from 'lucide-react';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { PrintOrder, PrintLookup } from './print-order.js';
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

const toolIcons = {
  order: BookOpen,
  cash: Wallet,
  checks: NotebookTabs,
  handover: Handshake,
  folios: BedDouble,
} as const;
const perPage = 6;
const endpoint = '/api/v1/staff/assisted-orders';
type Outlet = { propertyId: string; id: string; name: string; property: string; open: boolean };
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
      <h3>{item.name}</h3>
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
  const cashierRoles = user.roles.filter((r) => r.role === 'cashier');
  const canSettle = (outlet?: Outlet) =>
    !!outlet &&
    cashierRoles.some(
      (r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outlet.id),
    );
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
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const receptionAccess = user.roles.some(
    (r) =>
      !r.outletId && ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const handoverAccess = user.roles.some((r) =>
    ['manager', 'property_admin', 'group_admin'].includes(r.role),
  );
  const { tool } = useSearch({ from: '/assisted-orders' });
  const view = pathname.endsWith('/cashier')
    ? 'cash'
    : pathname.endsWith('/table-checks')
      ? 'checks'
      : tool === 'handover' && handoverAccess
        ? 'handover'
        : tool === 'folios' && receptionAccess
          ? 'folios'
          : 'order';
  function setView(next: string) {
    void navigate({
      to:
        next === 'cash'
          ? '/assisted-orders/cashier'
          : next === 'checks'
            ? '/assisted-orders/table-checks'
            : '/assisted-orders',
      search: next === 'handover' || next === 'folios' ? { tool: next } : {},
    });
  }
  const [outletId, setOutlet] = useState('');
  const [destination, setDestination] = useState('');
  const [checkoutId, setCheckoutId] = useState('');
  const [method, setMethod] = useState<Method>('cash_on_delivery');
  const [guestName, setGuestName] = useState('');
  const [search, setSearch] = useState('');
  const [itemId, setItem] = useState('');
  const [page, setPage] = useState(0);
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
    enabled: Boolean(outletId) && ['order', 'checks'].includes(view),
    queryFn: () => api<Context>(endpoint + '/outlets/' + outletId),
  });
  const unfinished = useQuery({
    queryKey: ['assisted-pending-cards', user.id],
    enabled: view === 'order',
    queryFn: () => api<(Receipt & { destination: string })[]>(endpoint + '/pending-cards'),
  });
  useEffect(() => {
    if (!outletId && outlets.data?.length === 1 && (view !== 'order' || outlets.data[0]?.open))
      setOutlet(outlets.data[0]!.id);
  }, [outlets.data, outletId, view]);
  const menu = context.data;
  const outlet = outlets.data?.find((o) => o.id === outletId);
  const item = menu?.items.find((i) => i.id === itemId);
  const filtered =
    menu?.items.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const lastPage = Math.max(0, Math.ceil(filtered.length / perPage) - 1);
  const currentPage = Math.min(page, lastPage);
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0);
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
  function chooseOutlet(id: string) {
    setOutlet(id);
    setDestination('');
    setItem('');
    setSearch('');
    setPage(0);
    setError('');
    resetPayment();
  }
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
      setReceipt({ ...result, outletId: attempt.body.outletId });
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
          <h1>
            {view === 'cash'
              ? 'Cashier & payments'
              : view === 'checks'
                ? 'Table checks'
                : view === 'handover'
                  ? 'Service handover'
                  : view === 'folios'
                    ? 'Reception folios'
                    : 'Place an order'}
          </h1>
          <p>
            {view === 'cash'
              ? 'Collect payments and print order bills or receipts for your outlet.'
              : view === 'checks'
                ? 'Manage open tables, review rounds and settle guest bills.'
                : view === 'order'
                  ? 'Take a guest’s order for outlet pickup, table service or room delivery.'
                  : null}
          </p>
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
          ...(cashierRoles.length ? [['cash', 'Cashier & payments']] : []),
          ['checks', 'Table checks'],
          ...(handoverAccess ? [['handover', 'Service handover']] : []),
          ...(receptionAccess ? [['folios', 'Reception folios']] : []),
        ].map(([value, label]) => {
          const Icon = toolIcons[value as keyof typeof toolIcons];
          return (
            <button
              type="button"
              className={'ops-button' + (view === value ? ' is-primary' : '')}
              aria-pressed={view === value}
              key={value}
              onClick={() => setView(value!)}
            >
              <Icon size={16} aria-hidden />
              {label}
            </button>
          );
        })}
      </nav>
      {view !== 'order' && view !== 'folios' && (
        <label className="assisted-panel assisted-outlet-select">
          Service outlet
          <select
            value={outletId}
            disabled={Boolean(lines.length || pending)}
            onChange={(e) => chooseOutlet(e.target.value)}
          >
            <option value="">Select outlet</option>
            {outlets.data
              ?.filter((o) => view !== 'cash' || canSettle(o))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {view !== 'order' && view !== 'folios' && outlets.isError && (
        <p role="alert">
          Could not load outlets. <button onClick={() => void outlets.refetch()}>Retry</button>
        </p>
      )}
      {view === 'checks' && outletId && context.isLoading && (
        <LoadingSkeleton label="Loading tables…" />
      )}
      {view === 'checks' && outletId && context.isError && (
        <p role="alert">
          Could not load tables. <button onClick={() => void context.refetch()}>Retry</button>
        </p>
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
              <PrintOrder outletId={receipt.outletId} reference={receipt.id} />
              {canSettle(outlets.data?.find((o) => o.id === receipt.outletId)) &&
                receipt.paymentMethod.startsWith('manual_') && (
                  <button className="ops-button" onClick={() => setView('cash')}>
                    Review manual payments
                  </button>
                )}
              {canSettle(outlets.data?.find((o) => o.id === receipt.outletId)) &&
                receipt.paymentMethod === 'cash_on_delivery' && (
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
                <legend className="assisted-sr">Order details</legend>
                <div className="assisted-heading">
                  <span className="assisted-symbol">
                    <Store aria-hidden size={21} />
                  </span>
                  <div>
                    <h2>{outletId ? 'Service details' : 'Choose a service outlet'}</h2>
                    <p>
                      {outletId
                        ? 'Set the destination and payment for this order.'
                        : 'Select where the order will be prepared.'}
                    </p>
                  </div>
                </div>
                {outletId ? (
                  <label className="assisted-service-field">
                    Service outlet
                    <select
                      value={outletId}
                      disabled={lines.length > 0}
                      onChange={(e) => chooseOutlet(e.target.value)}
                    >
                      <option value="">Select an outlet</option>
                      {outlets.data?.map((o) => (
                        <option key={o.id} value={o.id} disabled={!o.open}>
                          {o.name} · {o.property}
                          {!o.open && ' (paused)'}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="assisted-choices">
                    {outlets.data?.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className="assisted-choice"
                        disabled={!o.open}
                        onClick={() => chooseOutlet(o.id)}
                      >
                        <span>
                          <strong>{o.name}</strong>
                          <small>{o.property}</small>
                        </span>
                        {o.open ? <ChevronRight size={17} aria-hidden /> : <small>Paused</small>}
                      </button>
                    ))}
                  </div>
                )}
                {outlets.isLoading && <LoadingSkeleton label="Loading outlets…" />}
                {outlets.data?.length === 0 && <p>No outlets are assigned for ordering.</p>}
                {outlets.error && (
                  <button className="ops-button" onClick={() => void outlets.refetch()}>
                    Retry loading outlets
                  </button>
                )}
                {context.isFetching && !menu && (
                  <LoadingSkeleton label="Loading menu and destinations…" />
                )}
                {context.error && (
                  <button className="ops-button" onClick={() => void context.refetch()}>
                    Retry loading menu
                  </button>
                )}
                {menu && (
                  <>
                    <label className="assisted-service-field">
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
                        <label className="assisted-service-field">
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
                        <div className="assisted-heading assisted-divider">
                          <span className="assisted-symbol">
                            <BookOpen size={21} aria-hidden />
                          </span>
                          <div>
                            <h2>Outlet menu</h2>
                            <p>
                              {menu.items.length} products at {outlet?.name}
                            </p>
                          </div>
                        </div>
                        <label>
                          Search products
                          <input
                            type="search"
                            value={search}
                            onChange={(e) => {
                              setSearch(e.target.value);
                              setPage(0);
                              setItem('');
                            }}
                          />
                        </label>
                        <div className="assisted-choices" aria-label="Products">
                          {filtered
                            .slice(currentPage * perPage, (currentPage + 1) * perPage)
                            .map((product) => (
                              <button
                                key={product.id}
                                type="button"
                                className="assisted-choice"
                                aria-pressed={itemId === product.id}
                                onClick={() => setItem(product.id)}
                              >
                                <span>
                                  <strong>{product.name}</strong>
                                  <small>{money(product.priceMinor, menu.currency)}</small>
                                </span>
                                {itemId === product.id ? (
                                  <Check size={17} aria-hidden />
                                ) : (
                                  <ChevronRight size={17} aria-hidden />
                                )}
                              </button>
                            ))}
                        </div>
                        {!filtered.length && (
                          <p role="status">
                            {menu.items.length
                              ? 'No matching products. Try another search.'
                              : 'This outlet has no products available to order.'}
                          </p>
                        )}
                        {lastPage > 0 && (
                          <div className="assisted-paging">
                            <button
                              type="button"
                              className="ops-button"
                              aria-label="Previous products"
                              disabled={!currentPage}
                              onClick={() => {
                                setPage(currentPage - 1);
                                setItem('');
                              }}
                            >
                              <ChevronLeft size={17} aria-hidden />
                            </button>
                            <small aria-live="polite">
                              Page {currentPage + 1} of {lastPage + 1}
                            </small>
                            <button
                              type="button"
                              className="ops-button"
                              aria-label="Next products"
                              disabled={currentPage === lastPage}
                              onClick={() => {
                                setPage(currentPage + 1);
                                setItem('');
                              }}
                            >
                              <ChevronRight size={17} aria-hidden />
                            </button>
                          </div>
                        )}
                        {item && (
                          <ItemEditor
                            key={item.id}
                            item={item}
                            currency={menu.currency}
                            onAdd={(line) => {
                              setLines((previous) => [...previous, line]);
                              setItem('');
                              setSearch('');
                              setPage(0);
                              setError('');
                            }}
                          />
                        )}
                      </>
                    )}
                  </>
                )}
                {quantity > 0 && (
                  <a className="assisted-summary-link" href="#assisted-summary">
                    View order summary ({quantity}) <ArrowRight size={16} aria-hidden />
                  </a>
                )}
              </fieldset>
              <section
                className="assisted-panel assisted-ticket"
                id="assisted-summary"
                aria-label="Order summary"
              >
                <div className="assisted-heading">
                  <span className="assisted-symbol">
                    <ReceiptText size={21} aria-hidden />
                  </span>
                  <div>
                    <h2>{quote ? 'Confirm order' : 'Order summary'}</h2>
                    <p aria-live="polite">
                      {quantity} {quantity === 1 ? 'item' : 'items'}
                    </p>
                  </div>
                </div>
                {destination && (
                  <p className="assisted-location">
                    <MapPin size={16} aria-hidden />
                    {location}
                  </p>
                )}
                {!lines.length && (
                  <div className="assisted-empty">
                    <ShoppingBasket size={26} aria-hidden />
                    <strong>Your order is empty</strong>
                    <small>
                      {outletId
                        ? 'Choose a menu item and quantity to start the order.'
                        : 'Choose an outlet to see its menu.'}
                    </small>
                  </div>
                )}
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
                {!quote && quantity > 0 && menu && (
                  <div className="assisted-subtotal">
                    <span>Items subtotal</span>
                    <strong>{money(subtotal, menu.currency)}</strong>
                  </div>
                )}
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
                    {busy ? 'Reviewing…' : 'Review order'} <ArrowRight size={16} aria-hidden />
                  </button>
                )}
              </section>
            </div>
          )}
        </>
      )}
      {view === 'checks' && outletId && menu && (
        <TableChecks
          canSettle={canSettle(outlet)}
          key={outletId}
          outletId={outletId}
          tables={menu.tables}
          currency={menu.currency}
          rooms={menu.rooms.filter((r) => r.roomChargeAvailable)}
          card={menu.cardAvailable}
          transfer={!!menu.bankTransferAvailable}
        />
      )}
      {view === 'cash' && canSettle(outlet) && outletId && (
        <div className="assisted-cashier-workspace">
          <ManualPayments key={'manual' + outletId} outletId={outletId} />
          <TillPanel key={outletId} outletId={outletId} />
          <PrintLookup key={'print' + outletId} outletId={outletId} />
        </div>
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
