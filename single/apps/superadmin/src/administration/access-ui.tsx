import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useRef, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Smartphone,
  MonitorCog,
  Clock3,
  Workflow,
  BadgeCheck,
  Building2,
  BriefcaseBusiness,
  FileClock,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { StudioPage, useSettingsGuard } from './settings-studio.js';
import type { OwnerSection } from './navigation-data.js';
import './access-studio.css';

export const accessPages = [
  ['access/groups', 'Staff Access Groups', Users],
  ['access/timeouts', 'Session & Link Timeouts', Clock3],
  ['access/mobile', 'Staff Mobile', Smartphone],
  ['access/terminals', 'POS Terminals', MonitorCog],
  ['access/staff-mcp', 'Staff Operations MCP', Workflow],
  ['access/security', 'Account Security', ShieldCheck],
  ['access/staff', 'Staff Management', Users],
  ['access/shifts', 'Shift Management', Clock3],
  ['access/guides', 'Guide library', BriefcaseBusiness],
  ['access/people', 'People & Payroll', BriefcaseBusiness],
  ['access/departments', 'Departments', Building2],
  ['access/job-titles', 'Job Titles', BriefcaseBusiness],
  ['access/cards', 'Badge & PIN · ID Cards', BadgeCheck],
  ['access/sso', 'Corporate SSO', KeyRound],
  ['access/audit', 'Audit History', FileClock],
  ['access/privacy', 'Privacy & Data Requests', Fingerprint],
] as const;
export type AccessSection = (typeof accessPages)[number][0];
export type AccessNavigation = (section: OwnerSection) => void;
export function canLeaveAccess() {
  return window.dispatchEvent(new Event('hotelqr:before-admin-navigation', { cancelable: true }));
}
export function AccessPage({
  title,
  description,
  section,
  navigate,
  children,
}: {
  title: string;
  description: string;
  section: AccessSection;
  navigate?: AccessNavigation;
  children: ReactNode;
}) {
  return (
    <StudioPage
      title={title}
      description={description}
      eyebrow="Access & Audit"
      className="access-studio-page"
    >
      <nav className="access-section-nav" aria-label="Access and audit pages">
        {accessPages.map(([id, label, Icon]) => (
          <a
            href={`/${id}`}
            key={id}
            aria-current={id === section ? 'page' : undefined}
            onClick={(event) => {
              if (
                navigate &&
                event.button === 0 &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                event.preventDefault();
                navigate(id);
              }
            }}
          >
            <Icon aria-hidden="true" />
            {label}
          </a>
        ))}
      </nav>
      <label className="access-mobile-nav">
        Access & Audit page
        <select
          aria-label="Access & Audit page"
          value={section}
          onChange={(event) => {
            const match = accessPages.find(([id]) => id === event.target.value);
            if (!match) return;
            const [target] = match;
            if (navigate) navigate(target);
            else if (canLeaveAccess()) window.location.assign(`/${target}`);
          }}
        >
          {accessPages.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="access-content">{children}</div>
    </StudioPage>
  );
}
export function AccessMetric({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return (
    <section className="access-metric">
      <Icon aria-hidden="true" />
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{detail}</p>
    </section>
  );
}
export function AccessState({
  loading,
  error,
  retry,
  children,
}: {
  loading?: boolean;
  error?: Error | null;
  retry?: () => void;
  children?: ReactNode;
}) {
  if (error)
    return (
      <div className="access-state form-error" role="alert">
        <p>{error.message}</p>
        {retry && (
          <button type="button" className="policy-secondary" onClick={retry}>
            Retry loading
          </button>
        )}
      </div>
    );
  if (loading) return <LoadingSkeleton label="Loading saved records…" />;
  return children ? <div className="access-state">{children}</div> : null;
}
export function AccessNotice({ notice, error }: { notice?: string; error?: string }) {
  return (
    <>
      {notice && (
        <p className="form-success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
/** Serialize immediately, including the interval before React renders pending state. */
export function useAccessMutation<T, V>(
  operation: (value: V) => Promise<T>,
  onSuccess?: (data: T, value: V) => Promise<unknown> | void,
) {
  const lock = useRef(false);
  const mutation = useMutation<T, Error, V>({ mutationFn: operation, onSuccess });
  useSettingsGuard(false, mutation.isPending);
  async function run(value: V) {
    if (lock.current) return false;
    lock.current = true;
    try {
      await mutation.mutateAsync(value);
      return true;
    } catch {
      return false;
    } finally {
      lock.current = false;
    }
  }
  return { ...mutation, run };
}
export function accessDate(value: string | null | undefined) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not recorded'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
