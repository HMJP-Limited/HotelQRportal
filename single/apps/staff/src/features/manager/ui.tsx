import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { human } from './types.js';
export function Status({ value }: { value: string }) {
  return <span className={`manager-status is-${value}`}>{human(value)}</span>;
}
export function Stats({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; detail?: string }>;
}) {
  return (
    <div className="manager-stat-grid" data-staff-widgets="">
      {items.map((item) => (
        <article key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
          {item.detail && <small>{item.detail}</small>}
        </article>
      ))}
    </div>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="manager-empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Loading({ text = 'Loading management data…' }: { text?: string }) {
  return (
    <div className="manager-empty" role="status">
      <RefreshCw aria-hidden="true" />
      {text}
    </div>
  );
}
export function ReadError({
  text,
  stale,
  retry,
}: {
  text: string;
  stale?: boolean;
  retry: () => void;
}) {
  return (
    <p className="manager-feedback is-error" role="alert">
      {text}{' '}
      {stale
        ? 'The last successful snapshot is shown; related updates are paused.'
        : 'Data is unavailable.'}
      <button className="manager-button" onClick={retry}>
        Retry
      </button>
    </p>
  );
}
