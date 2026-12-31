import { balancePages } from '../features/shift-balances.js';
import { godPeriods, godPeriod } from '../features/god-periods.js';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  BadgeCheck,
  ChartColumnBig,
  ChartNoAxesCombined,
  ChartPie,
  Coffee,
  FileText,
  LockKeyhole,
  Receipt,
  ShieldCheck,
  Target,
  UsersRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { useTargetCount } from '../lib/use-target-count.js';
import type { Nav } from '../workspaces/navigation.js';
import { RoleFrame } from '../workspaces/role-frame.js';
import './director-workspace.css';

export function DirectorWorkspace({
  user,
  children,
  onSignOut,
}: {
  user: StaffIdentity;
  children: ReactNode;
  onSignOut: () => Promise<void>;
}) {
  const location = useRouterState({ select: (s) => s.location });
  const navigate = useNavigate();
  const requested = new URLSearchParams(location.searchStr).get('propertyId');
  const assignments = user.roles.filter((r) => r.role === 'director');
  const propertyId =
    assignments.find((r) => r.propertyId === requested)?.propertyId ?? assignments[0]!.propertyId;
  const varianceCount = useTargetCount(propertyId, user.id, true);
  const directory = useQuery({
    queryKey: ['director-properties', user.id, assignments[0]!.propertyId],
    queryFn: () =>
      api<{ id: string; name: string }[]>(
        '/api/v1/staff/oversight/' + assignments[0]!.propertyId + '/directory',
      ),
    retry: false,
    gcTime: 0,
  });
  const properties =
    directory.data?.filter((p) => assignments.some((a) => a.propertyId === p.id)) ?? [];
  const property = properties.find((p) => p.id === propertyId);
  const full = assignments.some((r) => r.propertyId === propertyId && !r.outletId);
  const entries: Nav[] = [
    ['home', 'God View', ChartNoAxesCombined],
    ...godPeriods.map(({ id, label, icon }): Nav => ['god-' + id, label, icon]),
    ['comparison', 'Outlet comparison', ChartColumnBig],
    ['targets', 'Performance targets', Target, varianceCount],
    ['director-executive', 'Executive analytics', ChartPie],
    ['tax', 'Tax & Compliance', FileText],
    ['transactions', 'Transaction Centre', Receipt],
    ...balancePages
      .filter(([, , , view]) => view !== 'mine')
      .map(([id, text, icon]): Nav => [id, text, icon]),
    ['staff-shifts', 'Staff shifts', FileText],
    ['director-reports', 'Shift reports', FileText],
    ['director-staff', 'Staff directory', UsersRound],
  ];
  if (full)
    entries.push(
      ['bf-register', 'Breakfast analytics', Coffee],
      ['bf-receipts', 'Breakfast receipts', Receipt],
    );
  entries.push(
    ['greetings', 'Greetings & Celebrations', FileText],
    ['guides', 'Guide library', BadgeCheck],
    ['access', 'My access', BadgeCheck],
    ['security', 'Account security', ShieldCheck],
  );
  const routes = {
    greetings: '/greetings',
    home: '/god-view',
    comparison: '/outlet-comparison',
    targets: '/performance-targets',
    'director-executive': '/executive-analytics',
    tax: '/tax-compliance',
    transactions: '/transactions',
    'my-balances': '/my-balances',
    'payment-verification': '/payment-verification',
    'balance-ranking': '/balance-ranking',
    'sales-ranking': '/sales-ranking',
    'staff-shifts': '/staff-shifts',
    'director-reports': '/shift-reports',
    'director-staff': '/team',
    'bf-register': '/breakfast',
    'bf-receipts': '/breakfast-receipts',
    guides: '/guides',
    access: '/my-access',
    security: '/security',
  } as const;
  const route = (id: string) => routes[id as keyof typeof routes];
  const period =
    location.pathname === '/god-view'
      ? godPeriod(new URLSearchParams(location.searchStr).get('period'))
      : undefined;
  const active = period
    ? entries.find(([id]) => id === 'god-' + period.id)
    : entries.find(([id]) => route(id) === location.pathname);
  function jump(id: string) {
    const selected = godPeriods.find((g) => id === 'god-' + g.id);
    if (selected) {
      void navigate({ to: '/god-view', search: { propertyId, period: selected.id } });
      return;
    }
    if (entries.some(([key]) => key === id))
      void navigate({ to: route(id), search: { propertyId } as never });
  }
  return (
    <RoleFrame
      key={propertyId}
      director
      finance
      property={propertyId}
      hotel={property?.name ?? 'Director reports'}
      user={user}
      page={active?.[0] ?? ''}
      go={jump}
      nav={entries}
      signOut={onSignOut}
      other={false}
      unread={0}
      title={active?.[1] ?? 'Reports'}
      tools={
        <div className="director-scope">
          <LockKeyhole size={16} aria-hidden />
          <strong>{user.isTestAccount && 'LIVE TEST · '}Director oversight</strong>
          <span>{full ? 'Entire property' : 'Assigned outlets'}</span>
          {properties.length > 1 && (
            <select
              value={propertyId}
              aria-label="Property"
              onChange={(e) =>
                void navigate({ to: '/god-view', search: { propertyId: e.target.value } })
              }
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      }
    >
      <div className="director-content">{children}</div>
    </RoleFrame>
  );
}
