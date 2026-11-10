import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Building2, Check, RotateCcw, Save, type LucideIcon } from 'lucide-react';
import './policy-settings.css';

export function PolicyScope({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <div className="policy-scope">
      <Building2 aria-hidden="true" />
      <span>
        Policy for <strong>{name}</strong>
      </span>
      {children}
    </div>
  );
}
export function PolicyCard({
  title,
  description,
  icon: Icon,
  children,
  actions,
  className = '',
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`policy-card ${className}`}>
      <header>
        <span className="policy-section-icon">
          <Icon aria-hidden="true" />
        </span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {actions}
      </header>
      <div className="policy-card-body">{children}</div>
    </section>
  );
}
export function PolicyConflict({ reset, busy }: { reset: () => void; busy: boolean }) {
  return (
    <div className="policy-feedback" role="alert">
      <AlertCircle aria-hidden="true" />
      <div>
        <strong>The saved policy has changed</strong>
        <p>
          Your draft has been preserved. Load the latest policy and review it before making changes.
        </p>
        <button className="policy-text-button" type="button" disabled={busy} onClick={reset}>
          Load latest policy
        </button>
      </div>
    </div>
  );
}
export function PolicyForm({
  children,
  footer,
  label,
  submit,
}: {
  children: ReactNode;
  footer: ReactNode;
  label: string;
  submit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const form = useRef<HTMLFormElement>(null),
    saveArea = useRef<HTMLDivElement>(null);
  const pointerFocus = useRef(false);
  function reveal(element: HTMLElement) {
    const viewport = window.visualViewport;
    const top =
      Math.max(
        viewport?.offsetTop ?? 0,
        document.querySelector('.owner-header')?.getBoundingClientRect().bottom ?? 0,
      ) + 16;
    let bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 16;
    const bar = saveArea.current?.firstElementChild;
    if (bar && getComputedStyle(bar).position === 'sticky')
      bottom = Math.min(bottom, bar.getBoundingClientRect().top - 16);
    const rect = element.getBoundingClientRect();
    if (rect.top < top || rect.bottom > bottom)
      window.scrollBy({ top: rect.top - top - Math.max(0, (bottom - top - rect.height) / 2) });
  }
  useEffect(() => {
    const viewport = window.visualViewport;
    const adjust = () => {
      const element = document.activeElement;
      if (
        element instanceof HTMLElement &&
        form.current?.contains(element) &&
        !saveArea.current?.contains(element)
      )
        reveal(element);
    };
    viewport?.addEventListener('resize', adjust);
    return () => viewport?.removeEventListener('resize', adjust);
  }, []);
  // Editing can reveal or resize the save bar without changing keyboard focus.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const element = document.activeElement;
      if (
        element instanceof HTMLElement &&
        form.current?.contains(element) &&
        !saveArea.current?.contains(element)
      )
        reveal(element);
    });
    return () => cancelAnimationFrame(frame);
  }, [footer]);
  return (
    <form
      ref={form}
      aria-label={label}
      className="policy-form"
      noValidate
      onSubmit={submit}
      onPointerDownCapture={() => {
        pointerFocus.current = true;
      }}
      onPointerUpCapture={() => {
        pointerFocus.current = false;
      }}
      onPointerCancelCapture={() => {
        pointerFocus.current = false;
      }}
      onKeyDownCapture={() => {
        pointerFocus.current = false;
      }}
      onFocusCapture={(event) => {
        const element = event.target;
        if (saveArea.current?.contains(element) || pointerFocus.current) return;
        requestAnimationFrame(() => {
          if (element === document.activeElement) reveal(element);
        });
      }}
    >
      {children}
      <div className="policy-save-wrapper" ref={saveArea}>
        {footer}
      </div>
    </form>
  );
}
export function PolicySaveBar({
  dirty,
  busy,
  saved,
  error,
  conflict,
  reset,
  label,
  detail,
}: {
  dirty: boolean;
  busy: boolean;
  saved: boolean;
  error: string;
  conflict: boolean;
  reset: () => void;
  label: string;
  detail: string;
}) {
  return (
    <div className={`policy-save-area${dirty || busy ? ' is-sticky' : ''}`}>
      {error && (
        <div className="policy-save-error" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <div className="policy-save-bar">
        <div>
          <span
            className={`policy-save-status${saved && !dirty ? ' form-success' : ''}`}
            role="status"
          >
            {dirty && !busy ? (
              <span className="policy-dirty-dot" />
            ) : busy ? (
              <Save aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            {busy
              ? 'Saving policy…'
              : dirty
                ? 'Unsaved changes'
                : saved
                  ? 'Policy saved.'
                  : 'All changes saved'}
          </span>
          <p>{detail}</p>
        </div>
        <div className="policy-save-actions">
          <button
            className="policy-secondary"
            type="button"
            disabled={!dirty || busy}
            onClick={reset}
          >
            <RotateCcw aria-hidden="true" />
            Discard changes
          </button>
          <button type="submit" disabled={!dirty || busy || conflict}>
            <Save aria-hidden="true" />
            {busy ? 'Saving…' : label}
          </button>
        </div>
      </div>
    </div>
  );
}
