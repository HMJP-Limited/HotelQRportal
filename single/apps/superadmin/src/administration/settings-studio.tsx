import { useEffect, useRef, type ReactNode } from 'react';
import { Check, RotateCcw, Save, type LucideIcon } from 'lucide-react';
import './policy-settings.css';
import './settings-studio.css';

export function useSettingsGuard(dirty: boolean, busy: boolean) {
  const state = useRef({ dirty, busy });
  state.current = { dirty, busy };
  useEffect(() => {
    const navigate = (event: Event) => {
      if (event.defaultPrevented) return;
      if (
        state.current.busy ||
        (state.current.dirty && !window.confirm('Discard unsaved settings?'))
      )
        event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (state.current.dirty || state.current.busy) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('hotelqr:before-admin-navigation', navigate);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('hotelqr:before-admin-navigation', navigate);
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
}
export function StudioPage({
  title,
  description,
  children,
  eyebrow = 'Settings',
  className = '',
}: {
  title: string;
  description: string;
  children: ReactNode;
  eyebrow?: string;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null),
    pointer = useRef(false);
  function reveal(element: HTMLElement) {
    if (element.closest('dialog') || !root.current?.contains(element)) return;
    const viewport = window.visualViewport;
    const top =
      Math.max(
        viewport?.offsetTop ?? 0,
        document.querySelector('.owner-header')?.getBoundingClientRect().bottom ?? 0,
      ) + 16;
    let bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 16;
    const bar = root.current.querySelector<HTMLElement>('.policy-save-area.is-sticky');
    if (bar && getComputedStyle(bar).position === 'sticky' && !bar.contains(element)) {
      const rect = bar.getBoundingClientRect();
      if (rect.top < bottom && rect.bottom > top) bottom = Math.min(bottom, rect.top - 16);
    }
    const rect = element.getBoundingClientRect();
    if (rect.top < top || rect.bottom > bottom)
      window.scrollBy({ top: rect.top - top - Math.max(0, (bottom - top - rect.height) / 2) });
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (pointer.current) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) reveal(active);
    });
    return () => cancelAnimationFrame(frame);
  }, [children]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const adjust = () =>
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) reveal(active);
      });
    viewport?.addEventListener('resize', adjust);
    return () => viewport?.removeEventListener('resize', adjust);
  }, []);
  return (
    <div
      className={`owner-page policy-settings-page studio-settings-page ${className}`}
      ref={root}
      onPointerDownCapture={() => {
        pointer.current = true;
      }}
      onPointerUpCapture={() => {
        pointer.current = false;
      }}
      onPointerCancelCapture={() => {
        pointer.current = false;
      }}
      onKeyDownCapture={() => {
        pointer.current = false;
      }}
      onFocusCapture={(event) => {
        const element = event.target;
        if (!pointer.current)
          requestAnimationFrame(() => {
            if (element === document.activeElement) reveal(element);
          });
      }}
    >
      <header className="staff-page__header">
        <span className="staff-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <div className="policy-settings studio-settings">{children}</div>
    </div>
  );
}
export function StudioSummary({
  icon: Icon,
  eyebrow,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <section className="studio-summary">
      <span className="policy-hero-icon">
        <Icon aria-hidden="true" />
      </span>
      <div>
        <span className="policy-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {children}
    </section>
  );
}
export function StudioSaveBar({
  dirty,
  busy,
  saved,
  error,
  reset,
  label,
  disabled = false,
  idleLabel = 'All changes saved',
  detail,
  onSave,
}: {
  dirty: boolean;
  busy: boolean;
  saved: boolean;
  error?: string;
  reset: () => void;
  label: string;
  disabled?: boolean;
  idleLabel?: string;
  detail: string;
  onSave?: () => void;
}) {
  return (
    <div className={`policy-save-area${dirty || busy ? ' is-sticky' : ''}`}>
      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}
      <div className="policy-save-bar">
        <div>
          <span className="policy-save-status" role="status">
            {busy ? (
              <Save aria-hidden="true" />
            ) : dirty ? (
              <span className="policy-dirty-dot" />
            ) : (
              <Check aria-hidden="true" />
            )}
            {busy
              ? 'Saving settings…'
              : dirty
                ? 'Unsaved changes'
                : saved
                  ? 'Changes saved.'
                  : idleLabel}
          </span>
          <p>{detail}</p>
        </div>
        <div className="policy-save-actions">
          <button
            type="button"
            className="policy-secondary"
            disabled={busy || !dirty}
            onClick={reset}
          >
            <RotateCcw aria-hidden="true" />
            Discard changes
          </button>
          <button
            type={onSave ? 'button' : 'submit'}
            onClick={onSave}
            disabled={busy || !dirty || disabled}
          >
            <Save aria-hidden="true" />
            {busy ? 'Saving…' : label}
          </button>
        </div>
      </div>
    </div>
  );
}
