import { isReportingDirector } from '@hotelqr/contracts';
import { redirect } from '@tanstack/react-router';
import { api } from '../lib/api.js';
import { assistance } from '../lib/assistance.js';
import { createRootRouteWithContext, Outlet, useRouterState } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { isAuthenticated, setPageTasks, currentUser } from '../lib/auth.js';
import { StaffShell } from '../components/staff-shell.js';
import { useLayoutEffect } from 'react';
import { initializeStaffAppearance } from '../lib/appearance.js';
export interface RouterContext {
  queryClient: QueryClient;
}
export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context, location }) => {
    const user = currentUser();
    if (
      !user ||
      !isAuthenticated() ||
      assistance ||
      ['/activate', '/login', '/setup', '/sso/callback'].includes(location.pathname)
    )
      return;
    if (isReportingDirector(user)) {
      if (!['/shift-reports', '/god-view', '/transactions', '/tax-compliance', '/security', '/my-access', '/executive-analytics', '/outlet-comparison', '/performance-targets', '/team'].includes(location.pathname)) {
        throw redirect({ to: '/god-view', search: { propertyId: user.roles[0]!.propertyId }, replace: true });
      }
      return;
    }
    try {
      const data = await context.queryClient.fetchQuery({
        queryKey: ['my-page-access', user.id],
        queryFn: ({ signal }) =>
          api<NonNullable<Parameters<typeof setPageTasks>[1]>>('/api/v1/staff/my-page-access', {
            signal:
              typeof AbortSignal.any === 'function'
                ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
                : signal,
          }),
        staleTime: 15000,
        retry: false,
        networkMode: 'always',
      });
      setPageTasks(user.id, data);
    } catch {
      setPageTasks(user.id);
    }
  },
  component: RootLayout,
});
function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const user = currentUser();
  const publicPage = !user || ['/login', '/setup', '/activate', '/sso/callback'].includes(pathname);
  useLayoutEffect(() => {
    if (publicPage) initializeStaffAppearance();
  }, [publicPage, pathname]);
  if (publicPage) return <Outlet />;
  return (
    <StaffShell key={user.id} user={user}>
      <Outlet />
    </StaffShell>
  );
}
