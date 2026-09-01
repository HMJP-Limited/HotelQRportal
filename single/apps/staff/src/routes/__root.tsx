import { createRootRouteWithContext, Link, Outlet, useRouterState } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { clearSession, currentUser } from '../lib/auth.js';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout });

function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const user = currentUser();
  if (pathname === '/login') return <Outlet />;

  return (
    <div className="staff-shell">
      <aside className="staff-sidebar">
        <Link className="staff-brand" to="/">
          <span>HQ</span>
          <strong>HotelQR</strong>
        </Link>
        <nav aria-label="Staff navigation">
          <Link to="/" activeOptions={{ exact: true }}>
            Overview
          </Link>
          <Link to="/catalog">Catalog & QR</Link>
          <Link to="/kds">Kitchen</Link>
          <Link to="/runner">Runner</Link>
          <Link to="/manager">Manager</Link>
          {user?.roles.some((role) => ['property_admin', 'group_admin'].includes(role.role)) ? (
            <Link to="/privacy">Privacy</Link>
          ) : null}
        </nav>
        <div className="staff-account">
          <strong>{user?.name ?? 'Staff user'}</strong>
          <span>{user?.email}</span>
          <button
            onClick={() => {
              clearSession();
              window.location.assign('/staff/login');
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <section className="staff-content">
        <Outlet />
      </section>
    </div>
  );
}
