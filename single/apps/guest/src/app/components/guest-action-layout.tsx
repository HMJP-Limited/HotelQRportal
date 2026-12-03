'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

const ActionSlot = createContext<HTMLElement | null>(null);

export function GuestActionLayout({
  enabled,
  maxWidth,
  children,
}: {
  enabled: boolean;
  maxWidth: number;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${maxWidth}px) and (min-height: 501px)`);
    const viewport = window.visualViewport;
    const update = () => setFits(query.matches && (viewport?.height ?? innerHeight) >= 501);
    update();
    query.addEventListener('change', update);
    viewport?.addEventListener('resize', update);
    return () => {
      query.removeEventListener('change', update);
      viewport?.removeEventListener('resize', update);
    };
  }, [maxWidth]);

  return (
    <ActionSlot.Provider value={enabled && fits ? slot : null}>
      <div className="guest-action-scroll">{children}</div>
      <div className="guest-action-slot" ref={setSlot} />
    </ActionSlot.Provider>
  );
}

export function GuestPageAction({
  children,
  language,
  label,
}: {
  children: ReactNode;
  language: string;
  label: string;
}) {
  const slot = useContext(ActionSlot);
  const [open, setOpen] = useState(true);
  const id = useId();
  useLayoutEffect(() => {
    if (!slot) return;
    const main = slot.parentElement;
    // Keep the viewport and its scroll region in sync through client-side navigation.
    main?.setAttribute('data-guest-action-docked', '');
    document.body.setAttribute('data-guest-action-docked', '');
    return () => {
      main?.removeAttribute('data-guest-action-docked');
      document.body.removeAttribute('data-guest-action-docked');
    };
  }, [slot]);
  if (!slot) return children;

  const hide = language === 'ar' ? 'إخفاء لوحة الإجراءات' : 'Hide action panel';
  const show = language === 'ar' ? 'إظهار' : 'Show';

  return createPortal(
    <div className="guest-action-bar" data-expanded={open}>
      <div id={id} className="guest-action-controls" hidden={!open}>
        {children}
      </div>
      <button
        className="guest-action-toggle"
        type="button"
        aria-controls={id}
        aria-expanded={open}
        aria-label={open ? hide : `${show} · ${label}`}
        onClick={() => setOpen(!open)}
      >
        {!open && <span>{label}</span>}
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d={open ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'} />
        </svg>
      </button>
    </div>,
    slot,
  );
}
