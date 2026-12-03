'use client';

import Link from 'next/link';
import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { LanguageTag } from '@hotelqr/contracts';
import { guestCopy } from '../lib/guest-copy';
import { MenuIcon } from './menu-icon';

type OrderPanelState = {
  collapsed: boolean;
  toggle: (collapsed: boolean) => void;
  openButton: RefObject<HTMLButtonElement | null>;
  closeButton: RefObject<HTMLButtonElement | null>;
  summaryId: string;
};
const OrderPanel = createContext<OrderPanelState | null>(null);

export function OrderPanelProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const summaryId = useId();
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function toggle(next: boolean) {
    setCollapsed(next);
    requestAnimationFrame(() =>
      (next ? openButton : closeButton).current?.focus({ preventScroll: true }),
    );
  }
  return (
    <OrderPanel.Provider value={{ collapsed, toggle, openButton, closeButton, summaryId }}>
      {children}
    </OrderPanel.Provider>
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
      aria-label={label}
      title={label}
      aria-controls={panel.summaryId}
      aria-expanded={false}
      onClick={() => panel.toggle(false)}
    >
      <MenuIcon name="basket" />
    </button>
  );
}

export function OrderDock({
  language,
  sticky,
  quantity,
  total,
}: {
  language: LanguageTag;
  sticky: boolean;
  quantity?: number;
  total?: string;
}) {
  const copy = guestCopy(language);
  const panel = useContext(OrderPanel);
  const expanded = !sticky || !panel?.collapsed;
  const count = quantity === undefined ? '' : ' (' + quantity + ')';
  const hide = language === 'ar' ? 'إخفاء ملخص الطلب' : 'Hide order summary';

  return (
    <div
      className="guest-basket-bar order-dock"
      data-sticky={sticky}
      hidden={!expanded}
      id={panel?.summaryId}
    >
      <Link href="/cart" className="order-dock-link">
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
