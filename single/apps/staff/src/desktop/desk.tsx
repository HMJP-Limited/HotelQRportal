import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { useStockCheck, stockError } from '../features/assisted-orders/stock-check.js';
import { defaultDestination } from '../features/assisted-orders/default-destination.js';
import { CategoryTab, categoryKey } from '../features/assisted-orders/category-tab.js';
import { useSalesScanner } from '../features/assisted-orders/scan.js';
import { destinationPricing } from '../features/assisted-orders/destination-pricing.js';
import { Handoff } from './handoff.js';
import { ServiceForm } from './service-form.js';
import {
  menuCategory,
  favouriteMenu,
  menuLabels,
  sectionOf,
  menuView,
  type Section,
} from './menus.js';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  ClipboardList,
  Heart,
  Image,
  List,
  MapPin,
  PencilLine,
  Minus,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { orderTotals } from '@hotelqr/contracts';
import type { Context, Line, Outlet, Quote, Item } from '../features/assisted-orders/page.js';
import { MenuPhoto } from '../features/assisted-orders/mobile-menu.js';
import { methodNames, type Method } from '../features/assisted-orders/payment-result.js';
import { pos, vault } from './bridge.js';
import './desk.css';

type Basket = {
  serviceUnits?: number;
  outletId: string;
  destination: string;
  lines: Line[];
  label: string;
  at: number;
};
type Props = {
  charge?: ReturnType<typeof import('../features/assisted-orders/charge-control.js').useCharge>;
  user: string;
  outlets: Outlet[];
  outletId: string;
  destination: string;
  label: string;
  menu?: Context;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  setOutlet: (id: string) => void;
  setDestination: (v: string) => void;
  lines: Line[];
  setLines: (lines: Line[]) => void;
  payment: ReactNode;
  promo?: ReactNode;
  method: Method;
  allowed: boolean;
  busy: boolean;
  internal?: React.ReactNode;
  review: () => void;
  quote: Quote | null;
  cancel: () => void;
  place: () => void;
  edit: (id: string, scanLinkId?: string, scanSku?: string) => void;
  editor: ReactNode;
  error: string;
  extras: ReactNode;
  extraCount: number;
  connected: boolean;
  offlineOrder: boolean;
  localNumber?: string;
};
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="pos-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="pos-dialog-head">
        <strong>{title}</strong>
        <button aria-label="Close dialog" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Desk(p: Props) {
  const [query, search] = useState(''),
    [selectedCategory, filter] = useState<string>(),
    [page, move] = useState(0);
  const [panel, show] = useState(''),
    [alert, warn] = useState('');
  const [noteLine, setNoteLine] = useState<Line | null>(null);
  const input = useRef<HTMLInputElement>(null),
    reviewButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [textMode, setTextMode] = useState(() => {
    try {
      return localStorage.getItem('hotelqr.pos.text') === '1';
    } catch {
      return false;
    }
  });
  const [{ columns, rows }, resize] = useState({ columns: 4, rows: 4 });
  const size = columns * rows;
  useLayoutEffect(() => {
    const grid = frame.current!;
    const measure = () => {
      const width = grid.clientWidth,
        height = grid.clientHeight;
      const cols = width >= 1160 ? 6 : width >= 865 ? 5 : width >= 630 ? 4 : width >= 455 ? 3 : 2;
      const count = textMode
        ? Math.min(9, Math.max(1, Math.floor((height + 8) / 78)))
        : height >= 850
          ? 5
          : height >= 638
            ? 4
            : height >= 394
              ? 3
              : height >= 240
                ? 2
                : 1;
      resize((prev) =>
        prev.columns === cols && prev.rows === count ? prev : { columns: cols, rows: count },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [textMode]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'F2') {
        e.preventDefault();
        input.current?.select();
      }
      if (e.key === 'F8' && !e.repeat) {
        e.preventDefault();
        reviewButton.current?.click();
      }
      if (e.key === 'Escape') {
        search('');
        filter('');
        move(0);
      }
    }
    window.addEventListener('keydown', key);

    return () => {
      window.removeEventListener('keydown', key);
    };
  }, []);
  const { menu, lines, quote, busy } = p;
  const prefix = 'hotelqr.held.' + p.user + '.';
  const [held, setHeld] = useState(
    () => pos?.keys(prefix) ?? Object.keys(sessionStorage).filter((key) => key.startsWith(prefix)),
  );
  const favKey = 'hotelqr.favourites.' + p.user;
  const [favs, save] = useState<string[]>(() => JSON.parse(vault.getItem(favKey) ?? '[]'));
  const currency = menu?.currency ?? 'NGN';
  const fmt = new Intl.NumberFormat(currency === 'NGN' ? 'en-NG' : undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const money = (n: number | string) => fmt.format(Number(n) / 100);
  const billFmt = new Intl.NumberFormat(currency === 'NGN' ? 'en-NG' : undefined, {
    style: 'currency',
    currency,
  });
  const amount = (n: number | string) => billFmt.format(Number(n) / 100);
  const pricing = p.charge?.pricing ?? destinationPricing(menu, p.destination);
  const roomPriceMissing =
    p.destination.startsWith('room/') && !pricing && !quote && lines.length > 0;
  const totals =
    quote ??
    (pricing
      ? orderTotals(
          lines.map((l) => ({ linePriceMinor: l.quantity * l.unitPriceMinor })),
          pricing,
        )
      : null);
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitPriceMinor, 0);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const [selection, choose] = useState<{ outlet: string; section: Section }>();
  const [service, setService] = useState<Item | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmation, confirmService] = useState('');
  useEffect(() => {
    if (!confirmation) return;
    const timer = setTimeout(() => confirmService(''), 4500);
    return () => clearTimeout(timer);
  }, [confirmation]);
  const { tabs, active, items } = menuView(
    menu,
    selection?.outlet === p.outletId ? selection.section : undefined,
  );
  function switchMenu(section: Section) {
    choose({ outlet: p.outletId, section });
    reset();
  }
  const categories = new Map<string, string>();
  items.forEach((i) => {
    if (i.category) categories.set(i.category.id, i.category.name);
  });
  const ranking = useQuery({
    queryKey: ['personal-favourites', p.user, p.outletId],
    queryFn: ({ signal }) =>
      api<(string | { id: string; today?: number; units: number; amount: number })[]>(
        '/api/v1/staff/assisted-orders/outlets/' + p.outletId + '/favourites?sales=1',
        {
          signal,
        },
      ),
    enabled: !!p.outletId && !!p.connected && !pos?.practice && p.user !== 'practice',
    staleTime: 30000,
    refetchInterval: 60000,
    retry: false,
  });
  const sold = new Map(
    (ranking.data ?? []).flatMap((v) => (typeof v === 'string' ? [] : [[v.id, v] as const])),
  );
  const favourites = favouriteMenu(
    items,
    active !== 'services' && Array.isArray(ranking.data)
      ? ranking.data.map((t) => (typeof t === 'string' ? t : t.id))
      : [],
    favs,
  );
  const category = menuCategory(active, selectedCategory, query, favourites.items.length);
  const matches =
    (category === 'fav' ? favourites.items : items).filter(
      (i) =>
        (!category || category === 'fav' || category === categoryKey(i)) &&
        [i.name, i.sku, i.category?.name].some((s) =>
          s?.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    ) ?? [];
  const pages = Math.max(1, Math.ceil(matches.length / size)),
    current = Math.min(Math.floor(page / size), pages - 1);
  const outlet = p.outlets.find((o) => o.id === p.outletId);
  const locked = !!quote || busy;
  function reset() {
    search('');
    move(0);
    filter(undefined);
    warn('');
  }
  function hold() {
    if (!lines.length || locked) return;
    try {
      const key = prefix + crypto.randomUUID();
      vault.setItem(
        key,
        JSON.stringify({
          outletId: p.outletId,
          destination: p.destination,
          lines,
          serviceUnits: p.charge?.input.serviceUnits,
          label: p.label,
          at: Date.now(),
        }),
      );
      setHeld([...held, key]);
      p.setLines([]);
      p.setDestination(defaultDestination(p.outlets.find((o) => o.id === p.outletId)?.name));
      reset();
    } catch {
      warn('Unable to hold this order. Check disk space.');
    }
  }
  function forget(key: string) {
    vault.removeItem(key);
    setHeld(held.filter((k) => k !== key));
  }
  const checkStock = useStockCheck(p.outletId, lines, warn);
  const scanner = useSalesScanner({
    currency,
    input,
    outlet,
    items: menu?.items.filter((i) => tabs.includes(sectionOf(i))) ?? [],
    enabled: !locked && !service && !!menu && !menu.paused,
    record: p.connected && !pos?.practice && p.user !== 'practice',
    add(item, units, link, sku) {
      switchMenu(sectionOf(item));
      return add(item, units, link, sku);
    },
  });
  async function add(item: Item, units = 1, scanLinkId?: string, scanSku?: string) {
    if (locked || menu?.paused || !outlet?.open) return;
    if (!(await checkStock(item, units))) return false;
    warn('');
    if (item.serviceType && Number(item.priceMinor) === 0) {
      setService(item);
      return;
    }
    if (item.modifierGroups.length || item.allergenTags.length) {
      p.edit(item.id, scanLinkId, scanSku);
      return;
    }
    const found = lines.find(
      (l) =>
        l.outletMenuItemId === item.id &&
        l.scanLinkId === scanLinkId &&
        l.scanSku === scanSku &&
        !l.notes &&
        !l.options &&
        l.quantity + units <= 99 &&
        l.unitPriceMinor === Number(item.priceMinor),
    );
    if (found) {
      applyChange(found, units);
      return;
    }
    p.setLines([
      ...lines,
      {
        key: crypto.randomUUID(),
        outletMenuItemId: item.id,
        scanLinkId,
        scanSku,
        name: item.name,
        options: '',
        quantity: units,
        unitPriceMinor: Number(item.priceMinor),
        notes: null,
        selectedModifiers: [],
      },
    ]);
  }
  async function change(line: Line, by: number) {
    const item = menu?.items.find((i) => i.id === line.outletMenuItemId);
    if (by > 0 && (!item || !(await checkStock(item, by)))) return;
    warn('');
    applyChange(line, by);
  }
  function applyChange(line: Line, by: number) {
    if (!locked)
      p.setLines(
        lines
          .map((l) => (l.key === line.key ? { ...l, quantity: l.quantity + by } : l))
          .filter((l) => l.quantity > 0),
      );
  }
  useEffect(() => {
    if (p.localNumber) show('saved');
  }, [p.localNumber]);
  const status = !p.connected
    ? p.offlineOrder
      ? 'Offline · new orders stay unpaid'
      : 'Offline · draft only'
    : menu?.paused || (outlet && !outlet.open)
      ? 'Outlet paused'
      : undefined;
  const issue =
    alert ||
    p.error ||
    (roomPriceMissing
      ? p.connected
        ? 'Review the order to confirm the room service fee.'
        : 'Reconnect to load room pricing before taking payment.'
      : status);
  return (
    <main
      className="pos-desk"
      data-pos-clean={lines.length === 0 && !busy && !locked ? 'yes' : 'no'}
      data-text={textMode}
      style={{ '--columns': columns, '--rows': rows } as React.CSSProperties}
    >
      <section className="pos-catalog">
        <div className="pos-tools">
          <label>
            <Store size={18} />
            <select
              aria-label="Service outlet"
              disabled={!!lines.length || locked}
              value={p.outletId}
              onChange={(e) => {
                reset();
                p.setOutlet(e.target.value);
              }}
            >
              <option value="">Select outlet</option>
              {p.outlets.map((o) => (
                <option key={o.id} value={o.id} disabled={!o.open}>
                  {o.name}
                  {!o.open ? ' · closed' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            <Search size={18} />
            <input
              ref={input}
              type="search"
              aria-label="Search products"
              placeholder="Find an item"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                move(0);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.repeat) return;
                const scan = query.trim();
                const signed = scan.match(
                  /^(?:https:\/\/[^/]+)?\/r\/(v1\.[\w-]{20,64}\.[\w-]{43})\/?$/,
                );
                if (signed) {
                  reset();
                  if (pos?.practice || p.user === 'practice')
                    return warn('Choose a sample destination in Practice.');
                  if (lines.length || locked)
                    return warn('Hold this order before scanning a new destination.');
                  window.dispatchEvent(
                    new CustomEvent('hotelqr:native', {
                      detail: { type: 'card', token: signed[1] },
                    }),
                  );
                  return;
                }
                if (!scan) return;
                e.preventDefault();
                scanner.scan(scan);
                search('');
              }}
            />
            <kbd>F2</kbd>
          </label>
          {scanner.controls}
          <button
            type="button"
            className="pos-view"
            title={textMode ? 'Show photos' : 'Text only'}
            aria-label="Text only"
            aria-pressed={textMode}
            onClick={() => {
              setTextMode(!textMode);
              try {
                localStorage.setItem('hotelqr.pos.text', textMode ? '0' : '1');
              } catch {
                /* Keep the in-memory view. */
              }
            }}
          >
            {textMode ? <Image size={20} /> : <List size={20} />}
          </button>
        </div>
        <div className="pos-filters">
          {tabs.map((section) => (
            <button
              key={section}
              type="button"
              className="pos-menu-tab"
              aria-pressed={active === section}
              onClick={() => switchMenu(section)}
            >
              {menuLabels[section]}
            </button>
          ))}
          <button
            aria-pressed={category === 'fav'}
            onClick={() => {
              if (category !== 'fav' && ranking.isEnabled) void ranking.refetch();
              filter(category === 'fav' ? '' : 'fav');
              move(0);
            }}
          >
            <Heart size={16} />
            Favourites
          </button>
          <div className="pos-categories">
            {Array.from(categories, ([id, name]) => (
              <button
                type="button"
                key={id}
                aria-pressed={category === id}
                onClick={() => {
                  filter(id);
                  move(0);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <select
            aria-label="Category"
            value={categories.has(category) ? category : ''}
            onChange={(e) => {
              filter(e.target.value);
              move(0);
            }}
          >
            <option value="">Categories</option>
            {Array.from(categories, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="pos-frame" ref={frame}>
          {outlet && !p.loading && !p.failed && (
            <CategoryTab
              key={p.outletId + active}
              items={items}
              active={active}
              selected={category}
              choose={(id) => {
                filter(id);
                search('');
                move(0);
              }}
            />
          )}
          {p.loading ? (
            <div className="pos-products" aria-label="Loading products">
              {Array.from({ length: size }, (_, i) => (
                <div key={i} className="pos-placeholder" />
              ))}
            </div>
          ) : p.failed ? (
            <div className="pos-blank">
              {!p.connected
                ? 'No current saved menu. Reconnect and sync to continue.'
                : 'Could not load this menu.'}
              <button onClick={p.retry}>Retry</button>
            </div>
          ) : !outlet ? (
            <div className="pos-choose">
              <h2>Where are you serving?</h2>
              {p.outlets.map((o) => (
                <button key={o.id} disabled={!o.open} onClick={() => p.setOutlet(o.id)}>
                  <Store />
                  {o.name}
                  <span>{o.open ? 'Open menu' : 'Closed'}</span>
                  <ChevronRight size={17} />
                </button>
              ))}
              {!p.outlets.length && 'No assigned outlets.'}
            </div>
          ) : !matches.length ? (
            <div className="pos-blank">
              {category === 'fav' ? 'Select a heart to save favourites.' : 'No matching items'}
              <button onClick={reset}>Clear filters</button>
            </div>
          ) : (
            <div className="pos-products">
              {matches.slice(current * size, (current + 1) * size).map((i) => {
                const n = lines
                  .filter((l) => l.outletMenuItemId === i.id)
                  .reduce((s, l) => s + l.quantity, 0);
                const sales = sold.get(i.id);
                return (
                  <article key={i.id} data-selected={!!n}>
                    <button
                      className="pos-product"
                      title={i.name}
                      aria-label={'Add ' + i.name}
                      disabled={locked || menu?.paused || !outlet.open}
                      onClick={() => add(i)}
                    >
                      {!textMode && <MenuPhoto product={i} />}
                      <span className="pos-name">{i.name}</span>
                      <strong>
                        {(stockError(i, lines, 1) ? 'Out of stock' : '') ||
                          (i.serviceType && Number(i.priceMinor) === 0
                            ? 'Request service'
                            : money(i.priceMinor))}
                        {sales && (
                          <small
                            className="pos-sales"
                            title="Today follows the hotel’s local time. Amount is for all sales."
                          >
                            {sales.today != null && <span>{sales.today} sold today; </span>}
                            <span>{sales.units} sold in total. </span>
                            <span>{money(String(sales.amount))}</span>
                          </small>
                        )}
                      </strong>
                      <span className="pos-plus">
                        <Plus size={19} />
                      </span>
                    </button>
                    {(i.stockLimit !== undefined || n > 0) && (
                      <span
                        className="pos-count"
                        title={i.stockLimit === undefined ? 'In order' : 'Available to add'}
                        data-empty={i.stockLimit !== undefined && n >= i.stockLimit}
                      >
                        {i.stockLimit !== undefined ? (
                          Math.max(0, i.stockLimit - n)
                        ) : (
                          <>
                            <Check size={13} />
                            {n}
                          </>
                        )}
                      </span>
                    )}
                    <button
                      className="pos-fav"
                      aria-label={'Favourite ' + i.name}
                      title={favourites.automatic.has(i.id) ? 'Top 45 by units sold' : undefined}
                      disabled={favourites.automatic.has(i.id)}
                      aria-pressed={favourites.automatic.has(i.id) || favs.includes(i.id)}
                      onClick={() => {
                        const next = favs.includes(i.id)
                          ? favs.filter((id) => id !== i.id)
                          : [...favs, i.id];
                        vault.setItem(favKey, JSON.stringify(next));
                        save(next);
                      }}
                    >
                      <Heart
                        size={16}
                        fill={
                          favourites.automatic.has(i.id) || favs.includes(i.id)
                            ? 'currentColor'
                            : 'none'
                        }
                      />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <div className="pos-pages">
          <span aria-live="polite">{matches.length} items</span>
          <button
            aria-label="Previous products"
            disabled={!current}
            onClick={() => move((current - 1) * size)}
          >
            <ChevronLeft size={19} />
          </button>
          {current + 1} / {pages}
          <button
            aria-label="Next products"
            disabled={current >= pages - 1}
            onClick={() => move((current + 1) * size)}
          >
            <ChevronRight size={19} />
          </button>
          <button onClick={() => show('saved')}>
            <ClipboardList size={17} />
            Saved ({held.length + p.extraCount})
          </button>
        </div>
      </section>
      <aside className="pos-ticket">
        <header>
          <ReceiptText size={22} />
          <strong>Current order</strong>
          <span>{count}</span>
          <button onClick={hold} disabled={!lines.length || locked}>
            <CirclePause size={17} />
            Hold
          </button>
        </header>
        <label className="pos-destination">
          <MapPin size={18} />
          <select
            aria-label="Destination"
            disabled={!menu || locked}
            value={p.destination}
            onChange={(e) => p.setDestination(e.target.value)}
          >
            <option value="">Choose table, room or pickup</option>
            <option value="pickup">Outlet pickup</option>
            {menu?.tables.length ? (
              <optgroup label="Tables">
                {menu.tables.map((t) => (
                  <option key={t.id} value={'table/' + t.id}>
                    Table {t.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {menu?.rooms.length ? (
              <optgroup label="Rooms">
                {menu.rooms.map((r) => (
                  <option key={r.id} value={'room/' + r.id}>
                    Room {r.number}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        <div className="pos-scroll">
          {!lines.length && (
            <div className="pos-blank">
              <ShoppingBag size={36} />
              <b>Your order is empty</b>Choose an item from the menu.
            </div>
          )}
          {lines.map((l) => (
            <div className="pos-line" key={l.key}>
              <button
                className="pos-note"
                aria-label={'Kitchen note for ' + l.name}
                disabled={locked}
                onClick={() => setNoteLine(l)}
              >
                {l.name}
                <PencilLine size={14} />
              </button>
              <strong>{money(l.quantity * l.unitPriceMinor)}</strong>
              {(l.notes || l.options) && (
                <small>{[l.options, l.notes].filter(Boolean).join(' · ')}</small>
              )}
              <div>
                <button
                  disabled={locked}
                  aria-label={'Decrease ' + l.name}
                  onClick={() => change(l, -1)}
                >
                  <Minus size={16} />
                </button>
                {l.quantity}
                <button
                  disabled={locked || l.quantity >= 99}
                  aria-label={'Increase ' + l.name}
                  onClick={() => change(l, 1)}
                >
                  <Plus size={16} />
                </button>
              </div>
              <button
                aria-label={'Remove ' + l.name}
                disabled={locked}
                onClick={() => change(l, -l.quantity)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <div className="pos-bottom">
          {issue && (
            <div role="alert" className="pos-warning">
              {issue}
            </div>
          )}
          {p.charge?.form}
          <div className="pos-summary">
            <span>
              Subtotal <b>{amount(subtotal)}</b>
            </span>
            {totals && (
              <>
                <span>
                  VAT included <b>{amount(totals.ofWhichVat)}</b>
                </span>
                <span>
                  Service charge <b>{amount(totals.serviceCharge)}</b>
                </span>
              </>
            )}
            <span>
              Total <b>{roomPriceMissing ? 'Pending' : amount(totals?.total ?? subtotal)}</b>
            </span>
          </div>
          <div className="pos-pay">{p.payment}</div>
          {p.promo}
          <button
            ref={reviewButton}
            className="pos-action"
            disabled={locked || !p.allowed}
            onClick={p.review}
          >
            {busy ? 'Reviewing…' : 'Review order'} <kbd>F8</kbd>
            <ArrowRight size={19} />
          </button>
        </div>
      </aside>
      {confirmation && (
        <div role="status" className="pos-sent">
          {confirmation}
        </div>
      )}
      {service && menu && (
        <Modal
          title={service.name}
          close={() => {
            if (!sending) setService(null);
          }}
        >
          <ServiceForm
            item={service}
            menu={menu}
            outletId={p.outletId}
            destination={p.destination}
            connected={p.connected}
            working={setSending}
            done={() => {
              confirmService(service.name + ' request sent');
              setService(null);
            }}
          />
        </Modal>
      )}
      {noteLine && (
        <Modal title={noteLine.name} close={() => setNoteLine(null)}>
          <form
            className="pos-note-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!locked)
                p.setLines(
                  lines.map((line) =>
                    line.key === noteLine.key
                      ? { ...line, notes: noteLine.notes?.trim() || null }
                      : line,
                  ),
                );
              setNoteLine(null);
            }}
          >
            <label>
              Kitchen notes (optional)
              <textarea
                autoFocus
                maxLength={500}
                rows={4}
                value={noteLine.notes ?? ''}
                onChange={(e) => setNoteLine({ ...noteLine, notes: e.target.value })}
              />
            </label>
            <button className="pos-action" disabled={locked}>
              Save note
            </button>
          </form>
        </Modal>
      )}
      {p.editor && (
        <Modal title="Item details" close={() => p.edit('')}>
          <section className="assisted-panel">{p.editor}</section>
        </Modal>
      )}
      {panel === 'saved' && (
        <Modal title="Saved orders" close={() => show('')}>
          <div className="pos-saved">
            {p.connected && p.outletId && !locked && (
              <Handoff
                key={p.user + p.outletId}
                user={p.user}
                outlet={p.outletId}
                lines={lines}
                receive={(v) => {
                  p.setLines(v);
                  p.setDestination(
                    defaultDestination(p.outlets.find((o) => o.id === p.outletId)?.name),
                  );
                  reset();
                }}
              />
            )}
            {!held.length && !p.extraCount && <p>No saved orders on this till.</p>}
            {held.map((k) => {
              const b = JSON.parse(vault.getItem(k) ?? 'null') as Basket | null;
              if (!b) return null;
              const ok = p.outlets.some((o) => o.open && o.id === b.outletId);
              return (
                <section key={k}>
                  <b>{ok ? b.label : 'Outlet unavailable'}</b>
                  <small>{new Date(b.at).toLocaleString()}</small>
                  <button
                    disabled={!ok || !!lines.length || locked}
                    onClick={() => {
                      p.setOutlet(b.outletId);
                      p.setDestination(b.destination);
                      p.charge?.setCount(String(b.serviceUnits ?? 1));
                      p.setLines(b.lines);
                      forget(k);
                      reset();
                      show('');
                    }}
                  >
                    Resume
                  </button>
                  <button
                    onClick={() => {
                      if (confirm('Discard this unsent draft?')) forget(k);
                    }}
                  >
                    Discard
                  </button>
                </section>
              );
            })}
            {lines.length > 0 && <small>Hold the current order before resuming another.</small>}
            {p.extras}
          </div>
        </Modal>
      )}
      {quote && (
        <Modal
          title="Review order"
          close={() => {
            if (!busy) p.cancel();
          }}
        >
          <div className="pos-review">
            {p.charge?.description && <strong>{p.charge.description}</strong>}
            <h3>{p.label}</h3>
            <p>{methodNames[p.method]}</p>
            {lines.map((l) => (
              <div key={l.key}>
                <span>
                  {l.quantity} × {l.name}{' '}
                  <small>
                    {l.options} {l.notes}
                  </small>
                </span>
                <b>{amount(l.unitPriceMinor * l.quantity)}</b>
              </div>
            ))}
            <div>
              Items <b>{amount(quote.promotion?.listSubtotalMinor ?? quote.itemsSubtotal)}</b>
            </div>
            {quote.promotion && (
              <div>
                {quote.promotion.name} <b>−{amount(quote.promotion.amountMinor)}</b>
              </div>
            )}
            {quote.promoCode?.status === 'unavailable' && (
              <p role="status">This code is unavailable for the current order.</p>
            )}
            {quote.promoCode?.status === 'better_offer' && (
              <p role="status">A better offer is already applied.</p>
            )}
            <div>
              VAT included <b>{amount(quote.ofWhichVat)}</b>
            </div>
            <div>
              Service charge <b>{amount(quote.serviceCharge)}</b>
            </div>
            <div>
              Total due <b>{amount(quote.total)}</b>
            </div>
            {!p.connected && (
              <p>
                Offline · payment is not recorded. Print a guest check or kitchen ticket from Saved.
              </p>
            )}
            <button
              className="pos-action"
              disabled={busy || (!p.connected && !p.offlineOrder)}
              onClick={p.place}
            >
              {p.connected ? 'Place order' : 'Save unpaid order'}
              <ArrowRight size={18} />
            </button>
            {p.internal}
          </div>
        </Modal>
      )}
    </main>
  );
}
