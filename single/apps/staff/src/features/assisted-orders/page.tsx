import { useStockCheck, stockError } from './stock-check.js';
import { cashierAccess } from '@hotelqr/contracts';
import { TillOrderSearch } from '../till/order-search.js';
import { TillViewOptions, useTillView, type TillPeriod } from '../till/view-options.js';
import { TillShiftRanges } from '../till/shift-range.js';
import type { CampaignDiscount, PromoCodeState } from '@hotelqr/contracts';
import { SplitSales } from '../split-sales.js';
import { canSee, task } from '../../lib/portal-policy.js';
import { defaultDestination } from './default-destination.js';
import { orderStation } from '../split-receiver.js';
import { CategoryTab, categoryKey } from './category-tab.js';
import { OutletBalances } from '../till/outlet-balances.js';
import { useSalesScanner } from './scan.js';
import type { LocalShift } from '../../desktop/independent.js';
import { OwnerRequest } from '@hotelqr/report-ui';
import { LocalPrint, offlineNumber } from '../../desktop/local-ticket.js';
import { blocked, fetchMenu, fresh, savedMenu, type PosContext } from '../../desktop/catalogue.js';
import { BillPayment } from '../till/bill-payment.js';
import { useCharge, menuLines } from './charge-control.js';
import { destinationPricing } from './destination-pricing.js';
import { OrderServices } from '../runner/service-console.js';
import { usePosConnection } from '../../desktop/connection.js';
import { SummaryButton } from '../../desktop/daily-summary.js';
import { CashTabs } from '../../desktop/cash.js';
import { pos, vault, deskSetting } from '../../desktop/bridge.js';
import { Desk } from '../../desktop/desk.js';
import { orderTotals, type PricingPolicy } from '@hotelqr/contracts';
import { submitChecked } from '../../lib/repeat-check.js';
import {
  read as localOrders,
  enqueueLocal,
  enqueueCash,
  useOrderOutbox,
} from '../../lib/order-outbox.js';
import { inApp, native, draftKeyFor, draftChanged, draftLifetime } from '../../lib/mobile.js';
import { MenuPhoto, MobileProduct, MobileFilters } from './mobile-menu.js';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import {
  ArrowRight,
  Minus,
  Plus,
  ScanLine,
  X,
  Pencil,
  Trash2,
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
import { Handoff } from '../../desktop/handoff.js';
import { ServiceForm } from '../../desktop/service-form.js';
import {
  menuLabels,
  menuView,
  sectionOf,
  serviceShortcuts,
  type Section,
} from '../../desktop/menus.js';
import { Handover } from '../till/handover.js';
import { ManualPayments } from '../till/manual-payments.js';
import { TableChecks } from '../till/checks.js';
import { TillPanel } from '../till/panel.js';
import { useEffect, useRef, useState, useMemo } from 'react';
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

const endpoint = '/api/v1/staff/assisted-orders';
export type Outlet = {
  propertyId: string;
  id: string;
  name: string;
  property: string;
  open: boolean;
};
type Option = { id: string; name: string; priceDeltaMinor: string; allergenTags: string[] };
export type Item = {
  stockLimit?: number;
  menuSection?: import('../../desktop/menus.js').Section;
  serviceType?:
    'maintenance' | 'laundry' | 'towels' | 'concierge' | 'spa' | 'housekeeping' | 'bill' | 'waiter';
  barcodes?: import('@hotelqr/contracts').ScanLink[];
  sku?: string;
  imageUrl?: string | null;
  photoFit?: 'cover' | 'contain' | null;
  category?: { id: string; name: string } | null;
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
export type Context = {
  duplicateMinutes?: number;
  preparationRule?: { source: string; food: string; drinks: string; autoPrint: boolean };
  canWaive?: boolean;
  posMenus?: import('../../desktop/menus.js').PosMenus;
  pricing?: PricingPolicy;
  roomPricing?: PricingPolicy;
  paused: boolean;
  currency: string;
  checkoutMethods?: Method[];
  cardAvailable: boolean;
  bankTransferAvailable?: boolean;
  rooms: { id: string; number: string; roomChargeAvailable: boolean }[];
  tables: { id: string; label: string }[];
  items: Item[];
};
export type Line = AssistedDraft['items'][number] & { key: string; name: string; options: string };
export type Quote = {
  promotion?: CampaignDiscount;
  promoCode?: PromoCodeState;
  verification?: string;
  itemsSubtotal: string;
  serviceCharge: string;
  ofWhichVat: string;
  total: string;
  currency: string;
};

type Pending = { body: AssistedPlacement; destination: string };
const money = (minor: number | string, currency: string) =>
  new Intl.NumberFormat(inApp() && currency === 'NGN' ? 'en-NG' : undefined, {
    style: 'currency',
    currency,
  }).format(Number(minor) / 100);
const post = <T,>(path: string, body: unknown) =>
  api<T>(endpoint + path, { method: 'POST', body: JSON.stringify(body) });
const message = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.');

export function ItemEditor({
  item,
  outletId,
  existing,
  currency,
  onAdd,
  onClose,
}: {
  item: Item;
  outletId: string;
  existing: Line[];
  currency: string;
  onAdd: (line: Line) => void;
  onClose: () => void;
}) {
  const [stockWarning, warnStock] = useState('');
  const checkStock = useStockCheck(outletId, existing, warnStock);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = sheet.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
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
  const form = (
    <form
      className="assisted-editor"
      onSubmit={async (event) => {
        event.preventDefault();
        if (valid && (await checkStock(item, quantity)))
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
      {inApp() ? (
        <header>
          <MenuPhoto product={item} />
          <div>
            <h3>{item.name}</h3>
            <span>{money(item.priceMinor, currency)}</span>
          </div>
          <button type="button" aria-label="Close item" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
      ) : (
        <h3>{item.name}</h3>
      )}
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
      {stockWarning && <p role="alert">{stockWarning}</p>}
      <div className="assisted-quantity">
        <label htmlFor="item-quantity">Quantity</label>
        {inApp() && (
          <button
            type="button"
            disabled={quantity <= 1}
            aria-label="Decrease quantity"
            onClick={() => setQuantity(quantity - 1)}
          >
            <Minus size={18} />
          </button>
        )}
        <input
          id="item-quantity"
          type="number"
          inputMode="numeric"
          required
          min="1"
          max="99"
          value={quantity || ''}
          onChange={(e) => setQuantity(Number(e.target.value))}
        />
        {inApp() && (
          <button
            type="button"
            disabled={quantity >= 99}
            aria-label="Increase quantity"
            onClick={() => setQuantity(quantity + 1)}
          >
            <Plus size={18} />
          </button>
        )}
      </div>
      <label>
        Kitchen notes (optional)
        <textarea maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <button
        className={inApp() ? 'ops-button is-primary' : 'ops-button'}
        disabled={!valid || quantity < 1}
      >
        Add to order · {money(unit * quantity, currency)}
      </button>
    </form>
  );
  return inApp() ? (
    <dialog ref={sheet} className="mobile-item" aria-label={item.name} onCancel={onClose}>
      {form}
    </dialog>
  ) : (
    form
  );
}

export function AssistedOrders() {
  const search = useSearch({ from: '/assisted-orders' });
  return <OrderWorkspace search={search} />;
}
export function OrderWorkspace({
  local,
  search: routeSearch,
}: {
  local?: LocalShift;
  search: {
    tool?: string;
    outletId?: string;
    bill?: string;
    editMethod?: boolean;
    collection?: 'manual' | 'cash';
  };
}) {
  const client = useQueryClient();
  const user = local?.user ?? currentUser()!;
  const cashierRoles = user.roles.filter((r) => cashierAccess(r));
  const canSettle = (outlet?: Outlet) =>
    !!outlet &&
    cashierRoles.some(
      (r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outlet.id),
    );
  const permitsQueue = local ? local.cash : !!pos && sessionStorage.getItem('pos.cash') === 'true';
  const storage = 'hotelqr.assisted.pending.' + user.id;
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      return JSON.parse(
        (pos
          ? vault.getItem(storage)
          : (localStorage.getItem(storage) ?? sessionStorage.getItem(storage))) ?? 'null',
      );
    } catch {
      return null;
    }
  });
  const [localNumber, setLocalNumber] = useState('');
  const [cashTab, setCashTab] = useState('cash');
  const [network, setConnected] = useState(navigator.onLine);
  const connection = usePosConnection();
  const reachable = !local && network && (!connection || connection.state === 'online');
  const outbox = useOrderOutbox(user.id, reachable);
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
  const { tool, outletId: alertOutlet, bill: targetBill, editMethod, collection } = routeSearch;
  const view = pathname.endsWith('/cashier')
    ? 'cash'
    : pathname.endsWith('/table-checks')
      ? 'checks'
      : tool === 'handover' && handoverAccess
        ? 'handover'
        : tool === 'folios' && receptionAccess
          ? 'folios'
          : 'order';
  const [handover, setHandover] = useState(false);
  useEffect(() => setHandover(false), [view, alertOutlet, targetBill, user.id]);
  const [counter, showCounter] = useState(false);
  const draftKey = draftKeyFor(user.id);
  const [restored] = useState<{
    outletId: string;
    destination: string;
    lines: Line[];
    serviceUnits?: number;
  } | null>(() => {
    if (pending) return null;
    try {
      const data = JSON.parse(vault.getItem(draftKey) ?? 'null');
      if (
        pos &&
        data?.committing &&
        vault.getItem('hotelqr.outbox.' + user.id + '.' + data.committing)
      )
        return null;
      if (
        data &&
        typeof data.outletId === 'string' &&
        typeof data.destination === 'string' &&
        Array.isArray(data.lines) &&
        data.lines.length &&
        Date.now() - data.at < draftLifetime
      )
        return data;
    } catch {
      /* Continue without a local draft. */
    }
    return null;
  });
  const [outletId, setOutlet] = useState(restored?.outletId ?? '');
  const [destination, setDestination] = useState(restored?.destination ?? '');
  const [editingService, setEditingService] = useState(false);
  const [checkoutId, setCheckoutId] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [method, setMethod] = useState<Method>('manual_pos');
  const [guestName, setGuestName] = useState('');
  const [category, setCategory] = useState('');
  const perPage = inApp() ? 12 : 6;
  const [search, setSearch] = useState('');
  const [{ itemId, scanLinkId: editLink, scanSku: editSku }, chooseItem] = useState<{
    itemId: string;
    scanLinkId?: string;
    scanSku?: string;
  }>({ itemId: '' });
  function setItem(itemId: string, scanLinkId?: string, scanSku?: string) {
    chooseItem({ itemId, scanLinkId, scanSku });
  }
  const [page, setPage] = useState(0);
  const menuGrid = useRef<HTMLDivElement>(null);
  const ticket = useRef<HTMLElement>(null);
  const [viewTicket, setViewTicket] = useState(false);
  function openTicket() {
    setEditingService(false);
    setViewTicket(true);
    window.scrollTo({ top: 0 });
  }
  const [lines, setLines] = useState<Line[]>(restored?.lines ?? []);
  const [draftError, setDraftError] = useState(false);
  const [savedUnits, saveUnits] = useState(restored?.serviceUnits);
  useEffect(() => {
    try {
      if (pending || !lines.length) vault.removeItem(draftKey);
      else
        vault.setItem(
          draftKey,
          JSON.stringify({
            at: Date.now(),
            outletId,
            destination,
            lines,
            serviceUnits: savedUnits,
          }),
        );
      window.dispatchEvent(new Event(draftChanged));
      setDraftError(false);
    } catch {
      setDraftError(true);
    }
  }, [pending, draftKey, lines, outletId, destination, savedUnits]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  useEffect(() => {
    if (!inApp()) return;
    if (pending || receipt || error) window.scrollTo({ top: 0 });
    else if (quote) ticket.current?.scrollIntoView({ block: 'nearest' });
  }, [pending, receipt, quote, error]);
  const [placedAt, setPlacedAt] = useState('');
  const localOutlets = useMemo(() => {
    if (!local) return;
    try {
      const list = JSON.parse(
        vault.getItem('hotelqr.catalogue.' + user.id + '.directory') ?? '[]',
      ) as Outlet[];
      return list.filter(
        (o) =>
          (!deskSetting('outlet') || o.id === deskSetting('outlet')) && !!savedMenu(user, o.id),
      );
    } catch {
      return [];
    }
  }, [local, user.id]);
  const outlets = useQuery({
    enabled: !local,
    initialData: localOutlets,
    queryKey: local ? ['independent-outlets', user.id] : ['assisted-outlets', user.id],
    queryFn: () => api<Outlet[]>(endpoint + '/outlets'),
    select: (rows) =>
      local
        ? rows
        : rows.filter((o) =>
            canSee(
              user,
              view === 'checks'
                ? '/assisted-orders/table-checks'
                : view === 'cash'
                  ? '/assisted-orders/cashier'
                  : '/assisted-orders',
              o.propertyId,
              o.id,
            ),
          ),
  });
  // Other tools can inspect a different outlet without redirecting the draft or its payment.
  const [tillView, setTillView] = useTillView(user.id);
  const [tillPeriod, setTillPeriod] = useState<TillPeriod>('shift');
  const [tillSearch, setTillSearch] = useState('');
  const [toolOutlets, setToolOutlets] = useState<Record<string, string>>({});
  const allowedOutlets = outlets.data?.filter((o) => view !== 'cash' || canSettle(o)) ?? [];
  useEffect(() => {
    if (alertOutlet && view === 'cash') setToolOutlets((prev) => ({ ...prev, cash: alertOutlet }));
    if (view === 'cash' && targetBill && collection) setCashTab(collection);
  }, [alertOutlet, view, targetBill, collection]);
  const multiple = view === 'cash' && allowedOutlets.length > 1;
  const toolChoice = multiple
    ? alertOutlet
    : view === 'cash' && targetBill
      ? alertOutlet
      : (toolOutlets[view] ?? (view === 'cash' ? alertOutlet : undefined) ?? outletId);
  const toolOutlet =
    allowedOutlets.find((o) => o.id === toolChoice) ??
    (allowedOutlets.length === 1 && !(view === 'cash' && targetBill)
      ? allowedOutlets[0]
      : undefined);
  const billNumber = alertOutlet === toolOutlet?.id ? targetBill : undefined;
  function setView(next: string) {
    if (next === 'cash')
      setCashTab(receipt?.paymentMethod.startsWith('manual_') ? 'manual' : 'cash');
    if (next === 'cash' && receipt) setToolOutlets((prev) => ({ ...prev, cash: receipt.outletId }));
    void navigate({
      to:
        next === 'cash'
          ? '/assisted-orders/cashier'
          : next === 'checks'
            ? '/assisted-orders/table-checks'
            : '/assisted-orders',
      search:
        next === 'cash' && receipt
          ? {
              outletId: receipt.outletId,
              bill: receipt.number,
              collection: receipt.paymentMethod === 'cash_on_delivery' ? 'cash' : 'manual',
            }
          : next === 'handover' || next === 'folios'
            ? { tool: next }
            : {},
    });
  }
  const menuOutletId = view === 'checks' ? toolOutlet?.id : outletId;
  const desktopOrder = !!pos && view === 'order';
  const authorised = !!outlets.data?.some((o) => o.id === menuOutletId) && !blocked(outlets.error);
  const context = useQuery<PosContext>({
    queryKey: ['assisted-menu', user.id, menuOutletId, view, Boolean(pos)],
    enabled:
      Boolean(menuOutletId) &&
      ['order', 'checks'].includes(view) &&
      (!desktopOrder || (reachable && authorised)),
    refetchInterval: 15000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    queryFn: ({ signal }) =>
      desktopOrder
        ? fetchMenu(user, menuOutletId!, signal)
        : api<Context>(
            endpoint +
              '/outlets/' +
              menuOutletId +
              (view === 'order' ? '?posMenus=1&showStock=1' : ''),
          ),
  });
  const unfinished = useQuery({
    queryKey: ['assisted-pending-cards', user.id],
    enabled: !local && view === 'order',
    queryFn: () => api<(Receipt & { destination: string })[]>(endpoint + '/pending-cards'),
  });
  useEffect(() => {
    if (
      pos &&
      view === 'order' &&
      !outletId &&
      outlets.data?.some((o) => o.id === deskSetting('outlet') && o.open)
    ) {
      const configured = outlets.data.find((o) => o.id === deskSetting('outlet'))!;
      setOutlet(configured.id);
      setDestination(defaultDestination(configured.name));
    } else if (
      view === 'order' &&
      !outletId &&
      outlets.data?.length === 1 &&
      outlets.data[0]?.open
    ) {
      setOutlet(outlets.data[0]!.id);
      setDestination(defaultDestination(outlets.data[0]!.name));
    }
  }, [outlets.data, outletId, view]);
  const [section, pick] = useState<Section>();
  const [sent, notice] = useState('');
  // Never load a previous operator's outlet directory or bypass a server denial.
  const [minute, tick] = useState(0);
  useEffect(() => {
    if (!desktopOrder) return;
    const id = setInterval(() => tick((m) => m + 1), 60000);
    return () => clearInterval(id);
  }, [desktopOrder]);
  const denied = desktopOrder && (!authorised || blocked(context.error));
  const live =
    !desktopOrder ||
    (!denied &&
      reachable &&
      context.isSuccess &&
      outlets.isSuccess &&
      !!context.data?.snapshot &&
      fresh(context.data.snapshot.at));
  const saved = useMemo(
    () =>
      desktopOrder && !denied && !live && menuOutletId ? savedMenu(user, menuOutletId) : undefined,
    [desktopOrder, denied, live, menuOutletId, user.id, minute, context.dataUpdatedAt],
  );
  const source = live ? context.data : saved;
  const connected = reachable && live;
  const independent =
    !!pos &&
    !pos.practice &&
    desktopOrder &&
    !reachable &&
    !!saved?.snapshot?.stored &&
    !saved.paused &&
    (!local || Date.now() < local.until);
  const offlineCash =
    independent && permitsQueue && !!saved?.checkoutMethods?.includes('cash_on_delivery');
  const menu: Context | undefined =
    source && view === 'order' && source.posMenus?.order.includes('services')
      ? {
          ...source,
          items: [...source.items, ...serviceShortcuts],
        }
      : source;
  const visible = menuView(menu, section);
  function switchMenu(next: Section) {
    pick(next);
    setCategory('');
    setPage(0);
    setSearch('');
    setItem('');
    notice('');
  }
  const outlet = outlets.data?.find((o) => o.id === outletId);

  useEffect(() => {
    if (!desktopOrder || !reachable || !authorised || !outlet) return;
    void import('../../desktop/template-cache.js')
      .then((m) => m.syncTemplates(user.id, outlet.id))
      .catch(() => {});
  }, [desktopOrder, reachable, authorised, outlet?.id, user.id]);
  const checkStock = useStockCheck(outletId ?? '', lines, setError);
  async function selectProduct(product: Item) {
    if (await checkStock(product, 1)) {
      setError('');
      setItem(product.id);
    }
  }
  const scanInput = useRef<HTMLInputElement>(null);
  const scanner = useSalesScanner({
    currency: menu?.currency,
    input: scanInput,
    items: menu?.items ?? [],
    outlet,
    record: connected,
    enabled:
      !counter &&
      !receipt &&
      !pending &&
      view === 'order' &&
      !pos &&
      !inApp() &&
      !quote &&
      !busy &&
      !itemId &&
      !!menu &&
      !menu.paused &&
      !!destination,
    async add(hit, units, scanLinkId, scanSku) {
      if (!(await checkStock(hit, units))) return false;
      setSearch('');
      setError('');
      switchMenu(sectionOf(hit));
      if (hit.serviceType || hit.allergenTags.length || hit.modifierGroups.length)
        return setItem(hit.id, scanLinkId, scanSku);
      setLines((old) => {
        const match = old.find(
          (l) =>
            l.outletMenuItemId === hit.id &&
            l.scanLinkId === scanLinkId &&
            l.scanSku === scanSku &&
            !l.notes &&
            !l.options &&
            l.quantity + units <= 99 &&
            l.unitPriceMinor === Number(hit.priceMinor),
        );
        if (match)
          return old.map((l) => (l === match ? { ...l, quantity: l.quantity + units } : l));
        return [
          ...old,
          {
            key: crypto.randomUUID(),
            name: hit.name,
            quantity: units,
            scanLinkId,
            scanSku,
            outletMenuItemId: hit.id,
            selectedModifiers: [],
            options: '',
            notes: null,
            unitPriceMinor: Number(hit.priceMinor),
          },
        ];
      });
    },
  });
  const item = menu?.items.find((i) => i.id === itemId);
  const activeCategory =
    category && visible.items.some((i) => categoryKey(i) === category) ? category : '';
  const filtered =
    visible.items.filter(
      (i) =>
        (!activeCategory || categoryKey(i) === activeCategory) &&
        [i.name, i.sku].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
    ) ?? [];
  const lastPage = Math.max(0, Math.ceil(filtered.length / perPage) - 1);
  const currentPage = Math.min(page, lastPage);
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0);
  const [kind, locationId] = destination.split('/');
  const charge = useCharge(
    destinationPricing(menu, destination),
    menuLines(menu, lines),
    menu?.currency ?? '',
    !!menu?.canWaive && connected,
    !!quote || busy,
  );
  const pricing = charge.pricing;
  useEffect(() => {
    if (restored?.serviceUnits) charge.setCount(String(restored.serviceUnits));
  }, [restored]);
  useEffect(() => {
    saveUnits(charge.input.serviceUnits);
  }, [charge.input.serviceUnits]);
  useEffect(() => {
    if (!lines.length) {
      charge.setCount('1');
      charge.waive(null);
    }
  }, [lines.length]);
  useEffect(() => {
    charge.waive(null);
  }, [outletId, destination]);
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
      (m) =>
        !['card', 'room_charge'].includes(m) &&
        (!independent || m !== 'cash_on_delivery' || offlineCash),
    ),
    ...(menu?.cardAvailable ? ['card' as const] : []),
    ...(eligibleRoom ? ['room_charge' as const] : []),
  ];
  const selected = methods.includes(method) ? method : (methods[0] ?? 'cash_on_delivery');
  const [localReview, reviewLocally] = useState(false);
  const offlineOrder =
    independent &&
    methods.includes(selected) &&
    ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(selected);
  useEffect(() => {
    if (
      desktopOrder &&
      quote &&
      !busy &&
      (localReview === connected || (!connected && !offlineOrder))
    ) {
      setQuote(null);
    } else if (menu?.checkoutMethods && quote && !busy && !methods.includes(method)) {
      setQuote(null);
      setError('Payment method disabled. Choose an available method and review the order again.');
    }
  }, [menu, quote, busy, method, methods, desktopOrder, connected, offlineOrder, localReview]);
  const destinationValid =
    kind === 'pickup' ||
    (kind === 'room' && menu?.rooms.some((r) => r.id === locationId)) ||
    (kind === 'table' && menu?.tables.some((t) => t.id === locationId));
  const compactService =
    inApp() && destinationValid && !menu?.paused && !!methods.length && !!outlet?.open;
  const collapsed = compactService && !editingService;
  const paymentFields = (
    <>
      <label className="assisted-service-field">
        Payment method
        <select
          disabled={busy}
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
            disabled={busy}
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
          />
        </label>
      )}
    </>
  );
  const resetPayment = () => {
    setMethod('manual_pos');
    setGuestName('');
  };
  function chooseOutlet(id: string) {
    pick(undefined);
    notice('');
    setEditingService(false);
    setViewTicket(false);
    setToolOutlets({});
    setOutlet(id);
    const site = outlets.data?.find((o) => o.id === id);
    if (site && !local) orderStation(site.propertyId, user.id, site.id);
    setDestination(defaultDestination(site?.name));
    setCategory('');
    setItem('');
    setSearch('');
    setPage(0);
    setError('');
    resetPayment();
  }
  useEffect(() => {
    if (
      (!inApp() && !pos) ||
      view !== 'order' ||
      busy ||
      quote ||
      pending ||
      receipt ||
      lines.length
    )
      return;
    let active = true;
    async function scanned(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (detail?.type !== 'card') return;
      try {
        const result = await api<{ outletId: string; destination: string }>(
          '/api/v1/staff/mobile/destination',
          { method: 'POST', body: JSON.stringify({ qrToken: detail.token }) },
        );
        if (!active) return;
        if (!outlets.data?.some((o) => o.id === result.outletId && o.open))
          throw new Error('Refresh your assigned outlets and try again.');
        chooseOutlet(result.outletId);
        setDestination(result.destination);
        setEditingService(false);
      } catch (e) {
        if (active) setError(message(e));
      }
    }
    window.addEventListener('hotelqr:native', scanned);
    return () => {
      active = false;
      window.removeEventListener('hotelqr:native', scanned);
    };
  }, [outlets.data, lines.length, view, busy, quote, pending, receipt]);
  const promoField = quantity > 0 && !quote && (
    <details className="pos-promotion" open={promoCode.trim() ? true : undefined}>
      <summary>Promo code</summary>
      <label>
        Enter code
        <input
          type="text"
          value={promoCode}
          onChange={(event) => setPromoCode(event.target.value)}
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
      </label>
    </details>
  );
  const draft = (): Omit<AssistedDraft, 'payment'> => ({
    outletId,
    ...(promoCode.trim() && { promoCode: promoCode.trim().toUpperCase() }),
    ...charge.input,
    destination:
      kind === 'table' || kind === 'room' ? { kind, id: locationId! } : { kind: 'pickup' },
    items: lines.map(({ key: _key, name: _name, options: _options, ...line }) => line),
  });
  function requireRoute(items: { outletMenuItemId: string }[]) {
    const rule = menu?.preparationRule;
    if (!rule || !menu) return;
    for (const line of items) {
      const item = menu.items.find((i) => i.id === line.outletMenuItemId);
      const section = item && sectionOf(item);
      if (!section || (section !== 'services' && rule[section] !== rule.source))
        throw Error('This order needs another outlet. Reconnect before placing it.');
    }
  }
  async function review() {
    if (!connected && promoCode.trim()) {
      setError('Reconnect to check the promo code, or clear it to place the order offline.');
      return;
    }
    if (!charge.valid) {
      setError('Check the service count or exemption reason.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!connected) requireRoute(lines);
      reviewLocally(!connected);
      const id = crypto.randomUUID();
      setCheckoutId(id);
      setMethod(selected);
      if (
        !connected &&
        ((inApp() && selected === 'cash_on_delivery') || offlineOrder) &&
        menu &&
        pricing
      ) {
        setQuote({
          ...orderTotals(
            lines.map((l) => ({ linePriceMinor: l.quantity * l.unitPriceMinor })),
            pricing,
          ),
          currency: menu.currency,
        });
        return;
      }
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
      if (!connected || !navigator.onLine) requireRoute(attempt.body.items);
      if (!connected || !navigator.onLine) {
        const minutes = menu?.duplicateMinutes ?? 5;
        const ids = new Set(attempt.body.items.map((x) => x.outletMenuItemId));
        const previous =
          minutes &&
          localOrders(user.id).find(
            (x) =>
              x.body.outletId === attempt.body.outletId &&
              x.body.requestId !== attempt.body.requestId &&
              Math.abs(Date.now() - x.at) <= minutes * 60000 &&
              x.body.items.some((i) => ids.has(i.outletMenuItemId)),
          );
        if (
          previous &&
          !window.confirm(
            'Similar offline order · ' +
              previous.destination +
              ' · ' +
              new Date(previous.at).toLocaleString() +
              '. Confirm this is a separate order before saving.',
          )
        )
          return;
      }
      const cash = attempt.body.payment?.method === 'cash_on_delivery';
      if (
        desktopOrder &&
        !connected &&
        localReview &&
        offlineOrder &&
        quote &&
        saved?.snapshot &&
        outlet &&
        fresh(saved.snapshot.at) &&
        (!local || Date.now() < local.until)
      ) {
        const at = Date.now();
        const reference = offlineNumber(attempt);
        const items = attempt.body.items.map((item) => {
          const notes = (
            'Offline ' +
            reference +
            ' | Check paper ticket before preparing. ' +
            (item.notes ?? '')
          ).trim();
          if (notes.length > 500)
            throw Error('Shorten item notes to 440 characters for offline orders.');
          return { ...item, notes };
        });
        const row = {
          ...attempt,
          at,
          currency: saved.currency,
          body: { ...attempt.body, items, pricingRevision: saved.pricingRevision },
          ticket: {
            quote,
            operator: user.name,
            terminal: deskSetting('name'),
            hotel: outlet.property,
            lines,
            version: saved.snapshot.version,
          },
        };
        vault.setItem(
          draftKey,
          JSON.stringify({
            at,
            outletId,
            destination,
            lines,
            serviceUnits: savedUnits,
            committing: attempt.body.requestId,
          }),
        );
        enqueueLocal(user.id, row);
        setLines([]);
        setPromoCode('');
        setDestination(defaultDestination(outlet?.name));
        setQuote(null);
        resetPayment();
        setItem('');
        setViewTicket(false);
        setLocalNumber(offlineNumber(row));
        return;
      }
      if (desktopOrder && (!connected || localReview)) {
        setQuote(null);
        setError('Reconnect and review this order before submitting.');
        return;
      }
      if (cash && (inApp() || offlineCash) && !navigator.onLine && menu) {
        enqueueCash(user.id, { ...attempt, currency: menu.currency, at: Date.now() });
        setLines([]);
        setPromoCode('');
        setDestination(defaultDestination(outlet?.name));
        setQuote(null);
        resetPayment();
        setViewTicket(false);
        setItem('');
        window.scrollTo({ top: 0 });
        return;
      }
      (pos ? vault : cash ? localStorage : sessionStorage).setItem(
        storage,
        JSON.stringify(attempt),
      );
      setPending(attempt);
      if (!navigator.onLine) {
        setError(
          cash
            ? 'Cash order saved on this device. Send it when the connection returns.'
            : 'Connect to verify this payment.',
        );
        return;
      }
      const result = await submitChecked((token) =>
        post<Receipt>('', token ? { ...attempt.body, repeatCheck: token } : attempt.body),
      );
      setReceipt({ ...result, outletId: attempt.body.outletId });
      setPlacedAt(attempt.destination);
      resetPayment();
      vault.removeItem(storage);
      localStorage.removeItem(storage);
      setPending(null);
      setQuote(null);
      setLines([]);
      setViewTicket(false);
      setItem('');
      setDestination(defaultDestination(outlet?.name));
      void client.invalidateQueries();
    } catch (e) {
      if (e instanceof ApiError && [400, 403, 404, 409, 422].includes(e.status)) {
        vault.removeItem(storage);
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
  const savedOrders = (
    <>
      {' '}
      {outbox.error && <p role="alert">{outbox.error}</p>}
      {outbox.rows.length > 0 && (
        <section className="assisted-panel" aria-label="Offline orders">
          <h2>Offline orders</h2>
          <p>
            Local orders are unpaid. Hand the printed ticket to the kitchen and check for duplicates
            after sync. Sign in online as the original operator to sync.
          </p>
          {outbox.rows.map((row) => (
            <article key={row.body.requestId} className="mobile-outbox">
              <strong>
                {row.ticket && offlineNumber(row) + ' · '}
                {row.destination} · {money(row.body.expectedTotalMinor, row.currency)}
              </strong>
              <small>
                {new Date(row.at).toLocaleString()} · {row.body.requestId.slice(0, 8)}
              </small>
              <p role="status">
                {row.number
                  ? 'Confirmed · ' + row.number
                  : (row.failure ?? (outbox.busy ? 'Sending…' : 'Queued for connection'))}
              </p>
              {row.ticket && !row.number && <LocalPrint row={row} user={user.id} />}
              <div className="ops-actions">
                {row.number
                  ? !local && <PrintOrder outletId={row.body.outletId} reference={row.number} />
                  : row.failure && (
                      <button
                        className="ops-button"
                        disabled={!connected || outbox.busy}
                        onClick={() => void outbox.send(row.body.requestId)}
                      >
                        Retry same order
                      </button>
                    )}
                {(!row.ticket || row.number) && (
                  <button
                    className="ops-button"
                    disabled={outbox.busy}
                    onClick={() => {
                      if (
                        row.number ||
                        window.confirm(
                          'Remove this local entry? Check existing orders first. This cannot cancel a submitted order.',
                        )
                      )
                        outbox.dismiss(row);
                    }}
                  >
                    {row.number ? 'Done' : 'Remove local entry'}
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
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
    </>
  );
  if (local && (pending || !localOutlets?.length))
    return (
      <p role="alert">
        {pending
          ? 'A previous checkout needs online verification. Sign in online before taking another order.'
          : 'No current saved menu. Reconnect and sync prices for this profile.'}
      </p>
    );
  if ((pos || counter) && view === 'order' && !receipt && !pending)
    return (
      <>
        {!pos && (
          <button className="ops-button counter-return" onClick={() => showCounter(false)}>
            Back to standard view
          </button>
        )}
        <Desk
          charge={charge}
          user={user.id}
          outlets={outlets.data ?? []}
          outletId={outletId}
          destination={destination}
          label={destination ? location : (outlet?.name ?? 'Draft')}
          menu={menu}
          loading={!menu && (outlets.isLoading || context.isLoading)}
          failed={
            !menu &&
            (outlets.isError ||
              context.isError ||
              (desktopOrder && !!menuOutletId && (!reachable || denied)))
          }
          retry={() => {
            void outlets.refetch();
            if (outletId) void context.refetch();
          }}
          setOutlet={chooseOutlet}
          setDestination={(v) => {
            setDestination(v);
            resetPayment();
            setError('');
          }}
          lines={lines}
          setLines={setLines}
          payment={paymentFields}
          promo={promoField}
          method={selected}
          allowed={
            !!(
              charge.valid &&
              destinationValid &&
              outlet?.open &&
              lines.length &&
              menu &&
              !menu.paused &&
              methods.length &&
              (selected !== 'room_charge' || guestName.trim().length >= 2) &&
              (connected || (offlineOrder && pricing))
            )
          }
          busy={busy}
          review={() => void review()}
          quote={quote}
          internal={
            quote &&
            outlet &&
            connected &&
            !busy &&
            !local &&
            !pos?.practice &&
            !localReview && (
              <OwnerRequest
                propertyId={outlet.propertyId}
                operator={user.id}
                request={api}
                expected={Number(quote.total)}
                draft={draft()}
                done={() => {
                  setQuote(null);
                  setLines([]);
                  setPromoCode('');
                  setDestination(defaultDestination(outlet?.name));
                  resetPayment();
                  setError('');
                  notice('Executive order sent for confirmation.');
                }}
              />
            )
          }
          cancel={() => setQuote(null)}
          place={() => {
            if (quote)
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
                  expectedPromotionId: quote.promotion?.id ?? null,
                },
              });
          }}
          edit={setItem}
          editor={
            item &&
            menu && (
              <ItemEditor
                existing={lines}
                outletId={outletId ?? ''}
                key={item.id}
                item={item}
                currency={menu.currency}
                onClose={() => setItem('')}
                onAdd={(line) => {
                  if (editLink) line.scanLinkId = editLink;
                  if (editSku) line.scanSku = editSku;
                  setLines([...lines, line]);
                  setItem('');
                }}
              />
            )
          }
          error={draftError ? 'Cannot save draft. Check disk space.' : error}
          extras={savedOrders}
          extraCount={(unfinished.data?.length ?? 0) + outbox.rows.length}
          connected={connected}
          offlineOrder={offlineOrder}
          localNumber={localNumber}
        />
      </>
    );
  const tillSearchSite =
    view === 'cash' && !targetBill && !handover && !local
      ? (toolOutlet ?? allowedOutlets[0])
      : undefined;
  const showingTillSearch = !!tillSearchSite && !!tillSearch.trim();
  const serviceOutlet = (
    <label
      className={view === 'cash' ? 'till-outlet-select' : 'assisted-panel assisted-outlet-select'}
    >
      <span>Service outlet</span>
      <select
        value={toolOutlet?.id ?? ''}
        onChange={(e) => {
          setToolOutlets({ ...toolOutlets, [view]: e.target.value });
          if (view === 'cash')
            void navigate({
              to: '/assisted-orders/cashier',
              search: e.target.value ? { outletId: e.target.value } : {},
            });
        }}
      >
        <option value="">{multiple ? 'All my outlets' : 'Select outlet'}</option>
        {allowedOutlets.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <main
      className={
        'staff-page ops-workspace assisted-page' +
        (view === 'checks' && !pos ? ' service-desk' : '')
      }
      data-workspace={view}
      data-ticket={
        inApp() && view === 'order' && !!quantity && (viewTicket || !!quote) && !pending && !receipt
      }
    >
      <header className="staff-page__header">
        <div>
          {view === 'checks' && !pos && <span className="staff-eyebrow">Dining room</span>}
          <h1>
            {view === 'cash'
              ? 'Cashier & payments'
              : view === 'checks'
                ? 'Table checks'
                : view === 'handover'
                  ? 'Service handover'
                  : view === 'folios'
                    ? 'Reception folios'
                    : inApp()
                      ? 'New order'
                      : 'Place an order'}
          </h1>
          {view === 'order' &&
            outlet &&
            user.roles.some(
              (r) =>
                (r.role === 'group_admin' && !r.outletId) ||
                (r.propertyId === outlet.propertyId &&
                  (!r.outletId || r.outletId === outlet.id) &&
                  (task(user, outlet.propertyId, outlet.id, 'orders.take') ||
                    ['property_admin', 'manager', 'front_desk', 'waiter', 'cashier'].includes(
                      r.role,
                    ))),
            ) && <OrderServices key={outlet.id} user={user.id} outlet={outlet.id} />}
          {!pos && !inApp() && view === 'order' && !receipt && !pending && (
            <button className="ops-button" onClick={() => showCounter(true)}>
              Counter view
            </button>
          )}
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
        {inApp() && view === 'order' && quantity > 0 && !quote && !pending && !receipt && (
          <button type="button" className="mobile-cart" onClick={openTicket}>
            <ShoppingBasket size={19} aria-hidden /> View order ({quantity})
          </button>
        )}
        {inApp() && view === 'order' && outletId && !lines.length && !pending && !receipt && (
          <button
            type="button"
            className="mobile-scan"
            aria-label="Scan a table or room"
            disabled={!connected || !outlets.data?.length}
            onClick={() => native('scan')}
          >
            <ScanLine size={20} aria-hidden /> Scan QR
          </button>
        )}
      </header>
      {view === 'cash' && (
        <div className="till-controls">
          <div className="till-toolbar" role="group" aria-label="Till controls">
            <SummaryButton
              outletId={toolOutlet?.id}
              propertyId={(toolOutlet ?? allowedOutlets[0])?.propertyId}
              lastShift={
                !targetBill && !handover && tillPeriod === 'last_shift' ? 'latest' : undefined
              }
            />
            {!local && allowedOutlets[0] && (
              <SplitSales
                property={(toolOutlet ?? allowedOutlets[0]).propertyId}
                site={toolOutlet?.id}
              />
            )}
            {!targetBill && (
              <button
                type="button"
                className="ops-button"
                aria-pressed={handover}
                onClick={() => setHandover((v) => !v)}
              >
                <Handshake size={16} aria-hidden />
                {handover ? 'Back to till' : 'Handover'}
              </button>
            )}
            {!targetBill && !handover && allowedOutlets.length > 0 && (
              <TillViewOptions
                view={tillView}
                setView={setTillView}
                period={tillPeriod}
                setPeriod={setTillPeriod}
              />
            )}
            {serviceOutlet}
          </div>
          {!targetBill && !handover && tillPeriod === 'shift' && allowedOutlets[0] && (
            <TillShiftRanges
              operator={user.id}
              propertyId={(toolOutlet ?? allowedOutlets[0]).propertyId}
              outlets={toolOutlet ? [toolOutlet.id] : allowedOutlets.map((site) => site.id)}
            />
          )}
        </div>
      )}
      {tillSearchSite && (
        <TillOrderSearch
          key={tillSearchSite.propertyId + (toolOutlet?.id ?? '') + tillPeriod}
          propertyId={tillSearchSite.propertyId}
          outletId={toolOutlet?.id}
          actor={user.id}
          period={tillPeriod}
          view={tillView}
          term={tillSearch}
          change={setTillSearch}
        />
      )}
      {savedOrders}
      {draftError && (
        <p role="alert">
          Unable to save this draft. Stay on this screen until the order is submitted.
        </p>
      )}
      {!connected && (
        <p role="status" className="assisted-alert">
          Offline · kitchen acknowledgement and electronic payments require a connection.
        </p>
      )}
      {(!inApp() || handoverAccess || receptionAccess || cashierRoles.length > 0) && (
        <nav className="assisted-tabs" aria-label="Staff ordering tools">
          {[
            ...(canSee(user, '/assisted-orders') ? [['order', 'Place an order']] : []),
            ...(cashierRoles.length ? [['cash', 'Cashier & payments']] : []),
            ...(canSee(user, '/assisted-orders/table-checks') ? [['checks', 'Table checks']] : []),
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
                data-tool={value}
                onClick={() => setView(value!)}
              >
                <Icon size={16} aria-hidden />
                {label}
              </button>
            );
          })}
        </nav>
      )}
      {(view === 'checks' || view === 'handover') && serviceOutlet}
      {view !== 'order' && view !== 'folios' && outlets.isError && (
        <p role="alert">
          Could not load outlets. <button onClick={() => void outlets.refetch()}>Retry</button>
        </p>
      )}
      {view === 'checks' && toolOutlet && context.isLoading && (
        <LoadingSkeleton label="Loading tables…" />
      )}
      {view === 'checks' && toolOutlet && context.isError && (
        <p role="alert">
          Could not load tables. <button onClick={() => void context.refetch()}>Retry</button>
        </p>
      )}
      {view === 'folios' && receptionAccess && <Folios />}
      {view === 'handover' && toolOutlet && (
        <Handover property={toolOutlet.propertyId} key={toolOutlet.id} outletId={toolOutlet.id} />
      )}
      {view === 'order' && (
        <>
          {error && (
            <p role="alert" className="assisted-alert">
              {error}
            </p>
          )}
          {receipt ? (
            <section className="assisted-panel pos-success" role="status">
              <div className="placed-order-ids">
                <h2>
                  Order {receipt.number}
                  {receipt.paymentMethod === 'card' ? '' : ' placed'}
                </h2>
                {receipt.dailyNumber && (
                  <strong>
                    <span className="record-label">Record ID:</span> {receipt.dailyNumber}
                  </strong>
                )}
              </div>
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
                    {pos
                      ? receipt.paymentMethod === 'manual_pos'
                        ? 'Record POS payment'
                        : 'Record bank transfer'
                      : 'Review manual payments'}
                  </button>
                )}
              {canSettle(outlets.data?.find((o) => o.id === receipt.outletId)) &&
                receipt.paymentMethod === 'cash_on_delivery' && (
                  <button className="ops-button is-primary" onClick={() => setView('cash')}>
                    Collect cash
                  </button>
                )}
              {pos &&
                !canSettle(outlets.data?.find((o) => o.id === receipt.outletId)) &&
                (receipt.paymentMethod.startsWith('manual_') ||
                  receipt.paymentMethod === 'cash_on_delivery') && (
                  <p>Give the order number to the outlet cashier to record payment in Till (F6).</p>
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
              <fieldset
                disabled={busy || Boolean(quote)}
                className="assisted-panel"
                data-service-compact={!!collapsed}
              >
                <legend className="assisted-sr">Order details</legend>
                {inApp() && !outletId && !lines.length && (
                  <button
                    type="button"
                    className="mobile-location mobile-start"
                    disabled={!connected || !outlets.data?.length}
                    onClick={() => native('scan')}
                  >
                    <span className="mobile-pin">
                      <ScanLine size={25} aria-hidden />
                    </span>
                    <span>
                      <strong>Scan a table or room</strong>
                      <small>Use the QR code at the guest’s location</small>
                    </span>
                    <ChevronRight size={20} aria-hidden />
                  </button>
                )}
                {compactService && (
                  <button
                    type="button"
                    className="mobile-location"
                    aria-expanded={editingService}
                    onClick={() => setEditingService(!editingService)}
                  >
                    <span className="mobile-pin">
                      <MapPin size={22} aria-hidden />
                    </span>
                    <span>
                      <strong>{location}</strong>
                      <small>{methodNames[selected]}</small>
                    </span>
                    <b>
                      {editingService ? <Check size={15} /> : <Pencil size={14} />}
                      {editingService ? 'Done' : 'Edit'}
                    </b>
                  </button>
                )}
                <div className="assisted-heading service-intro">
                  <span className="assisted-symbol">
                    <Store aria-hidden size={21} />
                  </span>
                  <div>
                    <h2>
                      {outletId
                        ? 'Service details'
                        : inApp()
                          ? 'Choose an outlet'
                          : 'Choose a service outlet'}
                    </h2>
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
                  <div className="assisted-choices" data-outlets>
                    {outlets.data?.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className="assisted-choice"
                        disabled={!o.open}
                        onClick={() => chooseOutlet(o.id)}
                      >
                        {inApp() && <Store size={20} aria-hidden />}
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
                          setEditingService(false);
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
                    {destination &&
                      !menu.paused &&
                      (!inApp() || !quantity || (!collapsed && !viewTicket)) &&
                      paymentFields}
                    {menu.paused ? (
                      <p>Ordering is paused at this outlet.</p>
                    ) : (
                      <>
                        <CategoryTab
                          key={outletId + visible.active}
                          items={visible.items}
                          active={visible.active}
                          selected={activeCategory}
                          choose={(id) => {
                            setCategory(id);
                            setSearch('');
                            setItem('');
                            setPage(0);
                          }}
                        />
                        <nav className="assisted-sections" aria-label="Order menus">
                          {visible.tabs.map((id) => (
                            <button
                              type="button"
                              key={id}
                              className="ops-button"
                              aria-pressed={visible.active === id}
                              onClick={() => switchMenu(id)}
                            >
                              {menuLabels[id]}
                            </button>
                          ))}
                        </nav>
                        {connected && !busy && !quote && (
                          <Handoff
                            key={user.id + outletId}
                            user={user.id}
                            outlet={outletId}
                            lines={lines}
                            receive={(v) => {
                              setLines(v);
                              setDestination(defaultDestination(outlet?.name));
                              resetPayment();
                              setItem('');
                            }}
                          />
                        )}
                        {sent && <p role="status">{sent}</p>}
                        {inApp() ? (
                          <MobileFilters
                            products={visible.items}
                            search={search}
                            category={activeCategory}
                            change={(query, id) => {
                              setCategory(id);
                              setSearch(query);
                              setPage(0);
                              setItem('');
                            }}
                          />
                        ) : (
                          <>
                            <div className="assisted-heading assisted-divider">
                              <span className="assisted-symbol">
                                <BookOpen size={21} aria-hidden />
                              </span>
                              <div>
                                <h2>Outlet menu</h2>
                                <p>
                                  {visible.items.length} products at {outlet?.name}
                                </p>
                              </div>
                            </div>
                            <label>
                              Search products
                              <input
                                ref={scanInput}
                                placeholder={inApp() ? 'Find a dish or drink…' : undefined}
                                type="search"
                                onKeyDown={(event) => {
                                  if (event.key !== 'Enter' || !search.trim()) return;
                                  event.preventDefault();
                                  scanner.scan(search);
                                  setSearch('');
                                }}
                                value={search}
                                onChange={(e) => {
                                  setSearch(e.target.value);
                                  setPage(0);
                                  setItem('');
                                }}
                              />
                            </label>
                            {scanner.controls}
                          </>
                        )}
                        <div ref={menuGrid} className="assisted-choices" aria-label="Products">
                          {filtered
                            .slice(currentPage * perPage, (currentPage + 1) * perPage)
                            .map((product) =>
                              inApp() ? (
                                <MobileProduct
                                  key={product.id}
                                  product={product}
                                  price={
                                    stockError(product, lines, 1) ||
                                    money(product.priceMinor, menu.currency)
                                  }
                                  count={lines.reduce(
                                    (total, line) =>
                                      total +
                                      (line.outletMenuItemId === product.id ? line.quantity : 0),
                                    0,
                                  )}
                                  selected={itemId === product.id}
                                  open={() => void selectProduct(product)}
                                />
                              ) : (
                                <button
                                  key={product.id}
                                  type="button"
                                  className="assisted-choice"
                                  aria-pressed={itemId === product.id}
                                  onClick={() => void selectProduct(product)}
                                >
                                  <span>
                                    <strong>{product.name}</strong>
                                    <small>
                                      {stockError(product, lines, 1) ||
                                        money(product.priceMinor, menu.currency)}
                                    </small>
                                  </span>
                                  {itemId === product.id ? (
                                    <Check size={17} aria-hidden />
                                  ) : (
                                    <ChevronRight size={17} aria-hidden />
                                  )}
                                </button>
                              ),
                            )}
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
                                if (inApp()) menuGrid.current?.scrollIntoView({ block: 'start' });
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
                                if (inApp()) menuGrid.current?.scrollIntoView({ block: 'start' });
                                setItem('');
                              }}
                            >
                              <ChevronRight size={17} aria-hidden />
                            </button>
                          </div>
                        )}
                        {item?.serviceType && Number(item.priceMinor) === 0 ? (
                          <section className="assisted-panel">
                            <h3>{item.name}</h3>
                            <ServiceForm
                              key={item.id}
                              item={item}
                              menu={menu}
                              outletId={outletId}
                              destination={destination}
                              connected={connected}
                              working={setBusy}
                              done={() => {
                                setItem('');
                                notice(item.name + ' request sent');
                              }}
                            />
                            <button type="button" disabled={busy} onClick={() => setItem('')}>
                              Cancel
                            </button>
                          </section>
                        ) : (
                          item && (
                            <ItemEditor
                              existing={lines}
                              outletId={outletId ?? ''}
                              key={item.id}
                              item={item}
                              currency={menu.currency}
                              onClose={() => setItem('')}
                              onAdd={(line) => {
                                if (editLink) line.scanLinkId = editLink;
                                if (editSku) line.scanSku = editSku;
                                setLines((previous) => [...previous, line]);
                                setItem('');
                                if (!inApp()) {
                                  setSearch('');
                                  setPage(0);
                                }
                                setError('');
                              }}
                            />
                          )
                        )}
                      </>
                    )}
                  </>
                )}
                {quantity > 0 &&
                  (inApp() ? (
                    <button type="button" className="assisted-summary-link" onClick={openTicket}>
                      <ShoppingBasket size={20} aria-hidden /> View order ({quantity})
                      <strong>{menu && money(subtotal, menu.currency)}</strong>
                    </button>
                  ) : (
                    <a className="assisted-summary-link" href="#assisted-summary">
                      View order summary ({quantity}) <ArrowRight size={16} aria-hidden />
                    </a>
                  ))}
              </fieldset>
              <section
                className="assisted-panel assisted-ticket"
                ref={ticket}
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
                  {!quote && inApp() && lines.length > 0 && (
                    <button
                      className="mobile-discard"
                      aria-label="Discard draft"
                      disabled={busy}
                      type="button"
                      onClick={() => {
                        if (window.confirm('Discard this unsent order?')) {
                          setLines([]);
                          setPromoCode('');
                          chooseOutlet('');
                        }
                      }}
                    >
                      <Trash2 size={18} aria-hidden />
                    </button>
                  )}
                </div>
                {inApp() && !quote && (
                  <button
                    type="button"
                    className="mobile-return"
                    disabled={busy}
                    onClick={() => {
                      setViewTicket(false);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <ChevronLeft size={17} aria-hidden /> Back to menu
                  </button>
                )}
                {destination && destinationValid && (
                  <p className="assisted-location">
                    <MapPin size={16} aria-hidden />
                    {location}
                  </p>
                )}
                {inApp() &&
                  !quote &&
                  quantity > 0 &&
                  (!destinationValid ? (
                    <small>Choose a destination in the menu before review.</small>
                  ) : !methods.length ? (
                    <small>No payment methods are available.</small>
                  ) : !outlet?.open || menu?.paused ? (
                    <small>Ordering is paused at this outlet.</small>
                  ) : (
                    (collapsed || viewTicket) && (
                      <div className="mobile-payment">{paymentFields}</div>
                    )
                  ))}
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
                      {inApp() && (
                        <MenuPhoto
                          product={
                            menu?.items.find((i) => i.id === line.outletMenuItemId) ?? {
                              id: line.outletMenuItemId,
                              name: line.name,
                            }
                          }
                        />
                      )}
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
                            onClick={() => {
                              if (lines.length === 1) setViewTicket(false);
                              setLines(lines.filter((l) => l.key !== line.key));
                            }}
                          >
                            {inApp() ? (
                              <>
                                <X size={14} aria-hidden /> Remove
                              </>
                            ) : (
                              'Remove'
                            )}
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
                {promoField}
                {!quote && charge.form}
                {quote && charge.description && <p>{charge.description}</p>}
                {quote?.promoCode?.status === 'unavailable' && (
                  <p role="status">This code is unavailable for the current order.</p>
                )}
                {quote?.promoCode?.status === 'better_offer' && (
                  <p role="status">A better offer is already applied.</p>
                )}
                {quote ? (
                  <>
                    {!connected && inApp() && (
                      <p role="status">
                        Offline estimate. Prices and availability will be checked when you
                        reconnect. No payment is recorded.
                      </p>
                    )}
                    <dl>
                      {[
                        ['Items', quote.promotion?.listSubtotalMinor ?? quote.itemsSubtotal],
                        ...(quote.promotion
                          ? [[quote.promotion.name, '-' + quote.promotion.amountMinor]]
                          : []),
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
                        disabled={
                          busy ||
                          !methods.includes(method) ||
                          (!connected && method !== 'cash_on_delivery')
                        }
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
                              expectedPromotionId: quote.promotion?.id ?? null,
                            },
                          })
                        }
                      >
                        {!connected && inApp() ? 'Queue cash order' : 'Place order'}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    className="ops-button is-primary"
                    disabled={
                      busy ||
                      !destinationValid ||
                      (!connected && !(inApp() && pricing && selected === 'cash_on_delivery')) ||
                      !outlet?.open ||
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
      {view === 'checks' && toolOutlet && menu && (
        <TableChecks
          canSettle={canSettle(toolOutlet)}
          key={toolOutlet.id}
          outletId={toolOutlet.id}
          tables={menu.tables}
          currency={menu.currency}
          rooms={menu.rooms.filter((r) => r.roomChargeAvailable)}
          card={menu.cardAvailable}
          transfer={!!menu.bankTransferAvailable}
        />
      )}
      {view === 'cash' && handover && !targetBill && (
        <OutletBalances
          handover
          outlets={toolOutlet ? [toolOutlet] : allowedOutlets}
          actor={user.id}
          view={tillView}
          back={() => setHandover(false)}
        />
      )}
      {!showingTillSearch && !handover && multiple && !targetBill && !toolOutlet && (
        <OutletBalances
          outlets={allowedOutlets}
          actor={user.id}
          period={tillPeriod}
          view={tillView}
        />
      )}
      {view === 'cash' && targetBill && !toolOutlet && !outlets.isLoading && (
        <p role="alert">Order unavailable. Check your cashier access for this outlet.</p>
      )}
      {view === 'cash' &&
        !showingTillSearch &&
        !handover &&
        canSettle(toolOutlet) &&
        toolOutlet &&
        (billNumber ? (
          <BillPayment
            key={toolOutlet.id + billNumber + String(editMethod)}
            outletId={toolOutlet.id}
            number={billNumber}
            edit={editMethod}
          />
        ) : (
          <div className="assisted-cashier-workspace" data-task={cashTab}>
            {pos && <CashTabs tab={cashTab} select={setCashTab} />}
            <ManualPayments
              key={'manual' + toolOutlet.id + (billNumber ?? '')}
              outletId={toolOutlet.id}
              period={tillPeriod}
              view={tillView}
            />
            <TillPanel
              key={toolOutlet.id + tillPeriod}
              outletId={toolOutlet.id}
              period={tillPeriod}
              view={tillView}
            />
            <PrintLookup key={'print' + toolOutlet.id} outletId={toolOutlet.id} />
          </div>
        ))}
    </main>
  );
}
