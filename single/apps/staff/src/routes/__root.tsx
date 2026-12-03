import { createRootRouteWithContext, Outlet, useRouterState } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { currentUser } from '../lib/auth.js';
import { StaffShell } from '../components/staff-shell.js';
import { useLayoutEffect } from 'react';
import { initializeStaffAppearance } from '../lib/appearance.js';
export interface RouterContext {
  queryClient: QueryClient;
}
export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout });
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
