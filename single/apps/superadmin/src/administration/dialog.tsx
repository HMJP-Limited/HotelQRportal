import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
export function AdminDialog({
  title,
  children,
  close,
  busy = false,
  drawer = false,
  dirty: controlledDirty,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  drawer?: boolean;
  dirty?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  const [formDirty, setDirty] = useState(false);
  const dirty = controlledDirty ?? formDirty;
  const dismiss = () => {
    if (!busy && (!dirty || window.confirm('Discard unsaved changes in this panel?'))) close();
  };
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty || busy) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const beforeNavigate = (e: Event) => {
      if (e.defaultPrevented) return;
      if (busy || (dirty && !window.confirm('Discard unsaved changes in this panel?')))
        e.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('hotelqr:before-admin-navigation', beforeNavigate);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('hotelqr:before-admin-navigation', beforeNavigate);
    };
  }, [dirty, busy]);
  useEffect(() => {
    const el = ref.current;
    const previous = document.activeElement as HTMLElement;
    el?.showModal();
    return () => {
      el?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`admin-dialog ${drawer ? 'admin-dialog--drawer' : ''}`}
      aria-labelledby={id}
      onChangeCapture={(event) => {
        if ((event.target as HTMLElement).closest('form')) setDirty(true);
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" aria-label="Close panel" disabled={busy} onClick={dismiss}>
          ×
        </button>
      </header>
      {drawer ? (
        <div className="admin-drawer-body" role="region" aria-labelledby={id} tabIndex={0}>
          {children}
        </div>
      ) : (
        children
      )}
    </dialog>
  );
}
