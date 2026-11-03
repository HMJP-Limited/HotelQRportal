import { useEffect, useRef, useState, type ReactNode } from 'react';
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
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (!compact || !node) return;
    const previous = document.activeElement as HTMLElement;
    if (open) {
      node.showModal();
      return () => {
        node.close();
        previous?.focus();
      };
    }
    node.close();
  }, [open, compact]);
  return compact ? (
    <dialog
      ref={dialog}
      className="owner-sidebar owner-nav-dialog"
      aria-label="QR Admin menu"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <button type="button" className="owner-nav-close" onClick={close}>
        Close menu <span aria-hidden="true">×</span>
      </button>
      {children}
    </dialog>
  ) : (
    <aside className="owner-sidebar">{children}</aside>
  );
}
