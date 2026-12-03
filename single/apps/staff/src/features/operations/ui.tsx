import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, RefreshCw, Search, X } from 'lucide-react';

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}
export const human = (value: string) => value.replaceAll('_', ' ');
export function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);
}
export function minor(value: FormDataEntryValue | null, allowZero = false) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text))
    throw new Error('Enter an amount with no more than two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > 2_000_000_000 || result < (allowZero ? 0 : 1))
    throw new Error('Amount is outside the supported range.');
  return result;
}
export function localDay(timeZone?: string) {
  const parts = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function Summary({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; detail?: string; icon?: ReactNode }>;
}) {
  return (
    <div className="ops-summary" data-staff-widgets="">
      {items.map((item) => (
        <article key={item.label}>
          <span>
            {item.label}
            {item.icon}
          </span>
          <strong>{item.value}</strong>
          {item.detail && <small>{item.detail}</small>}
        </article>
      ))}
    </div>
  );
}
export function Panel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ops-panel">
      <header className="ops-panel-heading">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="ops-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ops-empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Badge({ value }: { value: string }) {
  return <span className={`ops-badge is-${value}`}>{human(value)}</span>;
}
export function QueryNotice({
  query,
  label,
}: {
  query: {
    isPending: boolean;
    isError: boolean;
    data: unknown;
    error: Error | null;
    refetch: () => unknown;
  };
  label: string;
}) {
  if (query.isError)
    return (
      <div className="ops-feedback is-error" role="alert">
        {label} could not be loaded.{' '}
        {query.data !== undefined && 'A previous snapshot is shown; editing is paused.'}{' '}
        {query.error?.message}
        <button className="ops-button" onClick={() => void query.refetch()}>
          Retry {label.toLowerCase()}
        </button>
      </div>
    );
  if (query.isPending)
    return (
      <p className="ops-empty" role="status">
        <RefreshCw aria-hidden="true" />
        Loading {label.toLowerCase()}…
      </p>
    );
  return null;
}
export function SearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (s: string) => void;
  label: string;
}) {
  return (
    <label className="ops-search">
      <span>{label}</span>
      <div>
        <Search aria-hidden="true" />
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Search by name, reference or detail…"
        />
      </div>
    </label>
  );
}
export function Tabs({
  items,
  active,
  onChange,
  label,
}: {
  items: Array<{ id: string; label: string }>;
  active: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div className="ops-tabs" role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          id={`ops-tab-${item.id}`}
          role="tab"
          aria-selected={item.id === active}
          aria-controls={`ops-panel-${item.id}`}
          tabIndex={item.id === active ? 0 : -1}
          onClick={() => onChange(item.id)}
          onKeyDown={(e) => {
            const rtl = document.documentElement.dir === 'rtl';
            let next: number;
            if (e.key === 'Home') next = 0;
            else if (e.key === 'End') next = items.length - 1;
            else if (e.key === 'ArrowRight')
              next = (index + (rtl ? -1 : 1) + items.length) % items.length;
            else if (e.key === 'ArrowLeft')
              next = (index + (rtl ? 1 : -1) + items.length) % items.length;
            else return;
            e.preventDefault();
            onChange(items[next].id);
            document.getElementById(`ops-tab-${items[next].id}`)?.focus();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
export function TabPanel({
  id,
  active,
  children,
}: {
  id: string;
  active: string;
  children: ReactNode;
}) {
  return (
    <div
      id={`ops-panel-${id}`}
      role="tabpanel"
      aria-labelledby={`ops-tab-${id}`}
      hidden={id !== active}
    >
      {children}
    </div>
  );
}
export function useList<T>(
  records: T[],
  match: (item: T) => string,
  filter: (item: T) => boolean = () => true,
  sort?: (a: T, b: T) => number,
) {
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(0);
  const filtered = records.filter(
    (item) =>
      filter(item) && match(item).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  if (sort) filtered.sort(sort);
  const last = Math.max(0, Math.ceil(filtered.length / 12) - 1),
    current = Math.min(page, last);
  return {
    search,
    setSearch: (s: string) => {
      setSearch(s);
      setPage(0);
    },
    reset: () => setPage(0),
    total: filtered.length,
    rows: filtered.slice(current * 12, current * 12 + 12),
    pager: (
      <div className="ops-pagination">
        <span>
          {filtered.length ? current * 12 + 1 : 0}–{Math.min((current + 1) * 12, filtered.length)}{' '}
          of {filtered.length}
        </span>
        <button className="ops-button" disabled={!current} onClick={() => setPage(current - 1)}>
          <ArrowLeft aria-hidden="true" />
          Previous
        </button>
        <button
          className="ops-button"
          disabled={current === last}
          onClick={() => setPage(current + 1)}
        >
          Next
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
    ),
  };
}
export function Dialog({
  title,
  description,
  busy = false,
  close,
  children,
}: {
  title: string;
  description?: string;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId(),
    opener = useRef<HTMLElement | null>(null),
    [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false);
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => {
      ref.current?.close();
      const target = opener.current;
      if (target?.isConnected) requestAnimationFrame(() => target.focus());
    };
  }, []);
  useBlocker({
    shouldBlockFn: () => busy || (dirty && !window.confirm('Discard your unsaved changes?')),
    enableBeforeUnload: busy || dirty,
  });
  const dismiss = () => {
    if (busy) return;
    if (dirty) setDiscard(true);
    else close();
  };
  return (
    <dialog
      ref={ref}
      className="ops-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <div>
          <span className="staff-eyebrow">Workspace editor</span>
          <h2 id={id}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <button className="ops-button" aria-label="Close panel" disabled={busy} onClick={dismiss}>
          <X aria-hidden="true" />
        </button>
      </header>
      {discard && (
        <div className="ops-feedback is-warning" role="alert">
          <p>Discard unsaved changes?</p>
          <button className="ops-button is-danger" onClick={close}>
            Discard changes
          </button>
          <button className="ops-button" onClick={() => setDiscard(false)}>
            Keep editing
          </button>
        </div>
      )}
      <fieldset
        disabled={busy || discard}
        className="ops-fields"
        onChangeCapture={() => setDirty(true)}
      >
        {children}
      </fieldset>
      {busy && <p role="status">Saving…</p>}
    </dialog>
  );
}
