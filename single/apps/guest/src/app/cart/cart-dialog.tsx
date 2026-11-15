'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
export function CartDialog({
  title,
  closeLabel,
  busy,
  onClose,
  children,
}: {
  title: string;
  closeLabel: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      document.body.style.overflow = overflow;
      (trigger?.isConnected
        ? trigger
        : document.querySelector<HTMLElement>('.guest-cart h1')
      )?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className="guest-cart-dialog"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" aria-label={closeLabel} disabled={busy} onClick={onClose}>
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}
