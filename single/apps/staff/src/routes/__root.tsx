import { createRootRouteWithContext, Outlet, useRouterState } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { currentUser } from '../lib/auth.js';
import { StaffShell } from '../components/staff-shell.js';
export interface RouterContext {
  queryClient: QueryClient;
}
export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout });
function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const user = currentUser();
  if (!user || ['/login', '/setup', '/activate', '/sso/callback'].includes(pathname))
    return <Outlet />;
  return (
    <StaffShell user={user}>
      <Outlet />
    </StaffShell>
  );
}
