import { useState, type ReactNode } from 'react';
import { useWorkspace } from './context.js';
import { AdminDialog } from './dialog.js';
export function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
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
export function ConfirmButton({
  title,
  description,
  action,
  label = 'Remove',
}: {
  title: string;
  description: string;
  action: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { mutate } = useWorkspace();
  return (
    <>
      <button type="button" disabled={mutate.isPending} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <AdminDialog title={title} busy={mutate.isPending} close={() => setOpen(false)}>
          <p>{description}</p>
          {mutate.error && <p role="alert">{mutate.error.message}</p>}
          <button
            type="button"
            disabled={mutate.isPending}
            onClick={() => {
              action();
              setOpen(false);
            }}
          >
            Confirm {label.toLowerCase()}
          </button>
        </AdminDialog>
      )}
    </>
  );
}
