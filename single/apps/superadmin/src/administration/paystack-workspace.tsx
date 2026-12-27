import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, Copy, Inbox, RefreshCw, type LucideIcon } from 'lucide-react';
import type { OwnerSection } from './navigation-data.js';

export type Navigate = (next: OwnerSection) => void;

export function WorkspaceHeader({
  area,
  title,
  status,
  enabled,
  description,
  refresh,
  fetching,
  children,
}: {
  area: string;
  title: string;
  status: string;
  enabled: boolean;
  description: string;
  refresh: () => void;
  fetching: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="ps-head">
      <div>
        <div className="ps-eyebrow">
          {area}
          <span className="ps-state" data-active={enabled}>
            {status}
          </span>
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="ps-tools">
        <button type="button" disabled={fetching} onClick={refresh}>
          <RefreshCw size={16} />
          Refresh
        </button>
        {children}
      </div>
    </header>
  );
}

export function Metric({
  icon: Icon,
  name,
  value,
  hint,
  open,
}: {
  icon: LucideIcon;
  name: string;
  value: ReactNode;
  hint: string;
  open: () => void;
}) {
  return (
    <button type="button" className="ps-metric" onClick={open}>
      <span className="ps-symbol">
        <Icon size={19} />
      </span>
      <span>{name}</span>
      <ArrowUpRight size={15} />
      <strong>{value}</strong>
      <small>{hint}</small>
    </button>
  );
}

export function PanelTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <h2>
      <span className="ps-symbol">
        <Icon size={18} />
      </span>
      {children}
    </h2>
  );
}

export function Empty({
  title,
  children,
  icon: Icon = Inbox,
}: {
  title: string;
  children?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="ps-empty">
      <Icon size={28} strokeWidth={1.6} />
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function Endpoint({ title, url }: { title: string; url: string }) {
  const [status, set] = useState('');
  return (
    <div className="ps-endpoint">
      <div>
        <strong>{title}</strong>
        <code>{url}</code>
      </div>
      <button
        type="button"
        aria-label={'Copy ' + title}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set('Copied');
          } catch {
            set('Select and copy manually');
          }
        }}
      >
        {status === 'Copied' ? <Check size={15} /> : <Copy size={15} />}
        <span aria-live="polite">{status || 'Copy'}</span>
      </button>
    </div>
  );
}
