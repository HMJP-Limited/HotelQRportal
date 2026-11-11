import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useWorkspace } from './context.js';

export function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="staff-panel admin-panel">
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="panel-empty">{children}</p>;
}
export function Search({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="management-search">
      {label}
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search by name or reference…"
      />
    </label>
  );
}

export function Drawer({
  title,
  trigger,
  children,
  disabled = false,
  modal = false,
  closeOnSave = true,
  modern = false,
  busy = false,
}: {
  title: string;
  busy?: boolean;
  trigger?: string;
  children: ReactNode;
  disabled?: boolean;
  modal?: boolean;
  closeOnSave?: boolean;
  modern?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const { mutate } = useWorkspace();
  useEffect(() => {
    if (!open && !mutate.isPending && restoreFocus.current) {
      restoreFocus.current = false;
      const frame = requestAnimationFrame(() => triggerRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [open, mutate.isPending]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="secondary"
        disabled={disabled || mutate.isPending || busy}
        onClick={() => {
          mutate.reset();
          setOpen(true);
        }}
      >
        {trigger ?? title}
      </button>
      {open && (
        <EditorDialog
          title={title}
          modern={modern}
          busy={busy}
          modal={modal}
          closeOnSave={closeOnSave}
          close={() => {
            setOpen(false);
            restoreFocus.current = true;
          }}
        >
          {children}
        </EditorDialog>
      )}
    </>
  );
}
function EditorDialog({
  title,
  children,
  modal,
  close,
  closeOnSave,
  modern,
  busy,
}: {
  title: string;
  busy: boolean;
  children: ReactNode;
  modal: boolean;
  close: () => void;
  closeOnSave: boolean;
  modern: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { mutate, savedVersion } = useWorkspace();
  const openedVersion = useRef(savedVersion);
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    if (savedVersion !== openedVersion.current) {
      openedVersion.current = savedVersion;
      setDirty(false);
      if (closeOnSave) close();
    }
  }, [savedVersion, close, closeOnSave]);
  useBlocker({
    shouldBlockFn: () =>
      mutate.isPending ||
      busy ||
      (dirty && !window.confirm('Discard unsaved changes in this panel?')),
    enableBeforeUnload: dirty || mutate.isPending || busy,
  });
  const dismiss = () => {
    if (!mutate.isPending && !busy) {
      if (dirty) setDiscard(true);
      else close();
    }
  };
  return (
    <dialog
      ref={ref}
      className={
        (modal ? 'management-dialog' : 'management-dialog management-drawer') +
        (modern ? ' ops-modern-dialog' : '')
      }
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="secondary"
          aria-label="Close panel"
          disabled={mutate.isPending || busy}
          onClick={dismiss}
        >
          ×
        </button>
      </header>
      {discard ? (
        <div className="management-discard" role="alert">
          <p>Discard your unsaved changes?</p>
          <button type="button" onClick={close}>
            Discard changes
          </button>
          <button type="button" className="secondary" onClick={() => setDiscard(false)}>
            Keep editing
          </button>
        </div>
      ) : null}
      <div onChangeCapture={() => setDirty(true)}>
        {mutate.error ? (
          <p className="form-error" role="alert">
            {mutate.error.message}
          </p>
        ) : null}
        <fieldset
          className="management-editor-fields"
          disabled={mutate.isPending || busy || discard}
        >
          {children}
        </fieldset>
        {mutate.isPending ? <p role="status">Saving…</p> : null}
      </div>
    </dialog>
  );
}
export function ConfirmButton({
  title,
  description,
  action,
  label = 'Remove',
  modern = false,
  disabled = false,
}: {
  title: string;
  description: string;
  action: () => void;
  label?: string;
  modern?: boolean;
  disabled?: boolean;
}) {
  const { mutate } = useWorkspace();
  return (
    <Drawer title={title} trigger={label} modal modern={modern} disabled={disabled}>
      <p>{description}</p>
      <button className="danger-link" disabled={mutate.isPending} type="button" onClick={action}>
        Confirm {label.toLowerCase()}
      </button>
    </Drawer>
  );
}
export function formatMoney(minor: number, currency: string) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100);
}
export const defaultDayparts = [
  { daypart: 'breakfast', start: '06:00', end: '11:00' },
  { daypart: 'lunch', start: '11:00', end: '15:00' },
  { daypart: 'dinner', start: '15:00', end: '22:00' },
  { daypart: 'late_night', start: '22:00', end: '06:00' },
];
