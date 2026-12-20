'use client';

import { menuOpened } from '../lib/order-metrics';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  useEffect,
  type ReactNode,
  type RefObject,
} from 'react';
import { displayMoney } from '../lib/display-money';
import type { CartResponse, GuestPropertyContext, LanguageTag } from '@hotelqr/contracts';
import { guestCopy } from '../lib/guest-copy';
import { MenuIcon } from './menu-icon';
import { menuCartHref, menuFilterHref, readMenuQuery } from './menu-navigation';

type OrderPanelState = {
  cart: CartResponse | null;
  setCart: (cart: CartResponse) => void;
  collapsed: boolean;
  toggle: (collapsed: boolean) => void;
  openButton: RefObject<HTMLButtonElement | null>;
  closeButton: RefObject<HTMLButtonElement | null>;
  summaryId: string;
};
const OrderPanel = createContext<OrderPanelState | null>(null);

export function useOrderPanel() {
  const panel = useContext(OrderPanel);
  if (!panel) throw new Error('Missing order panel provider');
  return panel;
}
export function OrderPanelProvider({
  children,
  initialCart,
}: {
  children: ReactNode;
  initialCart: CartResponse | null;
}) {
  useEffect(() => {
    if (initialCart?.cartId) menuOpened(initialCart.cartId);
  }, [initialCart?.cartId]);
  const [cart, setCart] = useState(initialCart);
  useEffect(() => setCart(initialCart), [initialCart]);
  const [choice, setChoice] = useState<boolean | null>(null);
  const preference = 'hotelqr.orderPanel.' + (cart?.cartId ?? '');
  useEffect(() => {
    try {
      setChoice(sessionStorage.getItem(preference) === 'closed' ? true : null);
    } catch {
      setChoice(null);
    }
  }, [preference]);
  const collapsed = choice ?? !cart?.items.length;
  const summaryId = useId();
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function toggle(next: boolean) {
    setChoice(next);
    try {
      if (next) sessionStorage.setItem(preference, 'closed');
      else sessionStorage.removeItem(preference);
    } catch {
      // The in-memory choice still applies when browser storage is unavailable.
    }
    requestAnimationFrame(() =>
      (next ? openButton : closeButton).current?.focus({ preventScroll: true }),
    );
  }
  return (
    <OrderPanel.Provider
      value={{ cart, setCart, collapsed, toggle, openButton, closeButton, summaryId }}
    >
      {children}
    </OrderPanel.Provider>
  );
}

function useMenuCartHref(language: LanguageTag) {
  const params = useSearchParams();
  const browse = readMenuQuery(
    {
      menu: params.get('menu') ?? undefined,
      category: params.get('category') ?? undefined,
      q: params.get('q') ?? undefined,
      filter: params.getAll('filter'),
      dietary: params.getAll('dietary'),
    },
    true,
  );
  return menuCartHref(
    menuFilterHref(
      language,
      browse.allergens,
      browse.dietary,
      browse.query,
      browse.category,
      browse.section,
    ),
  );
}

export function MenuBasketLink({ label, language }: { label: string; language: LanguageTag }) {
  const { cart } = useOrderPanel();
  const href = useMenuCartHref(language);
  const quantity = cart?.items.reduce((sum, line) => sum + line.quantity, 0);
  return (
    <Link className="hero-cart-link" href={href}>
      {label}
      {quantity !== undefined && ' (' + quantity + ')'}
    </Link>
  );
}
export function ReopenOrderPanel({ language }: { language: LanguageTag }) {
  const panel = useContext(OrderPanel);
  if (!panel?.collapsed) return null;
  const label = language === 'ar' ? 'إظهار ملخص الطلب' : 'Show order summary';
  return (
    <button
      type="button"
      ref={panel.openButton}
      className="menu-reopen-order"
      aria-label={
        label + ' (' + (panel.cart?.items.reduce((sum, line) => sum + line.quantity, 0) ?? 0) + ')'
      }
      title={label}
      aria-controls={panel.summaryId}
      aria-expanded={false}
      onClick={() => panel.toggle(false)}
    >
      <MenuIcon name="basket" />
      <span>{panel.cart?.items.reduce((sum, line) => sum + line.quantity, 0) ?? 0}</span>
    </button>
  );
}

export function OrderDock({
  language,
  sticky,
  context,
}: {
  language: LanguageTag;
  sticky: boolean;
  context: GuestPropertyContext;
}) {
  const copy = guestCopy(language);
  const href = useMenuCartHref(language);
  const panel = useContext(OrderPanel);
  const cart = panel?.cart;
  const total = cart ? displayMoney(cart.totals.total, context, language) : undefined;
  const quantity = cart?.items.reduce((sum, line) => sum + line.quantity, 0);
  const expanded = sticky ? !panel?.collapsed : !!quantity;
  const count = quantity === undefined ? '' : ' (' + quantity + ')';
  const hide = language === 'ar' ? 'إخفاء ملخص الطلب' : 'Hide order summary';

  return (
    <div
      className="guest-basket-bar order-dock"
      data-sticky={sticky}
      hidden={!expanded}
      id={panel?.summaryId}
    >
      <Link href={href} className="order-dock-link">
        <MenuIcon name="basket" />
        <span>
          {copy.viewOrder}
          {count}
          <small>{total ? copy.totalIncludesCharges : copy.totalAtCheckout}</small>
        </span>
        <strong>
          {total} <span aria-hidden="true">{language === 'ar' ? '←' : '→'}</span>
        </strong>
      </Link>
      {sticky && panel && (
        <button
          type="button"
          ref={panel.closeButton}
          aria-controls={panel.summaryId}
          aria-expanded={expanded}
          aria-label={hide}
          title={hide}
          onClick={() => panel.toggle(true)}
        >
          <MenuIcon name="close" />
        </button>
      )}
    </div>
  );
}
