import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
export function OwnerNavigation({
  open,
  close,
  children,
}: {
  open: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1000px)').matches);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1000px)');
    const update = () => {
      setCompact(media.matches);
      if (!media.matches) close();
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [close]);
  useEffect(() => {
    const node = dialog.current;
    if (!compact || !node) return;
    const previous = document.activeElement as HTMLElement;
    if (open) {
      const overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      node.showModal();
      return () => {
        node.close();
        document.body.style.overflow = overflow;
        if (previous?.isConnected) previous.focus({ preventScroll: true });
      };
    }
    node.close();
  }, [open, compact]);
  return compact ? (
    <dialog
      ref={dialog}
      id="owner-menu-dialog"
      className="owner-sidebar owner-nav-dialog"
      aria-label="QR Admin menu"
      aria-modal="true"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((node) => node.getClientRects().length && !node.closest('[hidden], [inert]'));
        const first = items[0],
          last = items.at(-1);
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === event.currentTarget)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <button type="button" className="owner-nav-close" aria-label="Close menu" onClick={close}>
        <X size={20} aria-hidden="true" />
      </button>
      {children}
    </dialog>
  ) : (
    <aside id="owner-desktop-sidebar" className="owner-sidebar" aria-label="QR Admin sidebar">
      {children}
    </aside>
  );
}
