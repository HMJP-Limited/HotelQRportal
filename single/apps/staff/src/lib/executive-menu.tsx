import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { executivePages } from '@hotelqr/report-ui';
import {
  ChartNoAxesCombined,
  ClipboardList,
  BookUser,
  Send,
  Receipt,
  FileChartColumn,
  History,
  Users,
  Settings2,
} from 'lucide-react';
import { api } from './api.js';
import { pos } from '../desktop/bridge.js';
import { assistance } from './assistance.js';

const icons = {
  overview: ChartNoAxesCombined,
  inbox: ClipboardList,
  mine: BookUser,
  requests: Send,
  all: Receipt,
  reports: FileChartColumn,
  audit: History,
  accounts: Users,
  policy: Settings2,
};
export function useExecutiveMenu(propertyId: string, operator: string, online: boolean) {
  const navigate = useNavigate();
  const active = useRouterState({
    select: (s) =>
      s.location.pathname === '/executive-orders'
        ? String((s.location.search as { page?: string }).page || 'overview')
        : '',
  });
  const enabled = online && !!propertyId && !pos?.practice && !assistance;
  const { data } = useQuery({
    queryKey: ['owner-orders', propertyId, operator, 'staff', 'inbox'],
    queryFn: () =>
      api<NonNullable<Parameters<typeof executivePages>[0]>>(
        '/api/v1/staff/owner-orders/' + propertyId + '?view=inbox',
      ),
    enabled,
    retry: false,
    gcTime: 0,
    staleTime: 15000,
  });
  const entries = executivePages(enabled ? data : undefined).map(({ id, label }) => ({
    id,
    label,
    icon: icons[id],
    active: active === id,
    run: () => void navigate({ to: '/executive-orders', search: { propertyId, page: id } }),
  }));
  return { label: 'Executive Orders', icon: BookUser, entries, propertyId };
}
export function ExecutiveLinks({
  menu,
  role,
}: {
  menu: ReturnType<typeof useExecutiveMenu>;
  role?: boolean;
}) {
  if (!menu.entries.length) return null;
  return (
    <section
      className={role ? undefined : 'staff-nav-group staff-nav-group--fixed'}
      aria-label={menu.label}
    >
      {role ? <h3>{menu.label}</h3> : <h2 className="staff-nav-title">{menu.label}</h2>}
      {role ? (
        menu.entries.map(({ id, icon: Icon, label, active, run }) => (
          <button key={id} type="button" aria-current={active ? 'page' : undefined} onClick={run}>
            <Icon />
            <span>{label}</span>
          </button>
        ))
      ) : (
        <div>
          {menu.entries.map(({ id, icon: Icon, label, active }) => (
            <Link
              key={id}
              to="/executive-orders"
              search={{ propertyId: menu.propertyId, page: id }}
              activeOptions={{ exact: true, includeSearch: true }}
              aria-current={active ? 'page' : undefined}
            >
              <Icon />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
