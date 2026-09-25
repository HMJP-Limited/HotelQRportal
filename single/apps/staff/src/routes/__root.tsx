import { createRootRouteWithContext, Link, Outlet, useRouterState } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { currentUser, revokeSession } from '../lib/auth.js';
import { StaffLocaleSelect, useStaffI18n } from '../lib/i18n.js';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout });

function RootLayout() {
  const { t } = useStaffI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const user = currentUser();
  const roles = new Set(user?.roles.map((assignment) => assignment.role) ?? []);
  const has = (...allowed: string[]) =>
    roles.has('group_admin') || allowed.some((role) => roles.has(role));
  if (
    pathname === '/login' ||
    pathname === '/setup' ||
    pathname === '/activate' ||
    pathname === '/sso/callback'
  ) {
    return <Outlet />;
  }

  return (
    <div className="staff-shell">
      <aside className="staff-sidebar">
        <Link className="staff-brand" to="/">
          <span>HQ</span>
          <strong>HotelQR</strong>
        </Link>
        <StaffLocaleSelect />
        <nav aria-label={t('nav.label')}>
          <Link to="/" activeOptions={{ exact: true }}>
            {t('nav.overview')}
          </Link>
          {has('group_admin', 'property_admin', 'manager') ? (
            <Link to="/catalog">{t('nav.catalog')}</Link>
          ) : null}
          {has('group_admin', 'property_admin', 'manager') ? (
            <Link to="/restaurant">Restaurant setup</Link>
          ) : null}
          {has('group_admin', 'property_admin', 'manager') ? (
            <Link to="/finance">Finance</Link>
          ) : null}
          {has('kitchen', 'bar', 'manager', 'property_admin') ? (
            <Link to="/kds">{t('nav.kitchen')}</Link>
          ) : null}
          {has('runner', 'waiter', 'manager') ? <Link to="/runner">{t('nav.runner')}</Link> : null}
          {has('manager', 'property_admin', 'group_admin') ? (
            <Link to="/manager">{t('nav.manager')}</Link>
          ) : null}
          <Link to="/security">{t('nav.security')}</Link>
          {user?.roles.some((role) => ['property_admin', 'group_admin'].includes(role.role)) ? (
            <>
              <Link to="/team">{t('nav.team')}</Link>
              <Link to="/audit">{t('nav.audit')}</Link>
              <Link to="/privacy">{t('nav.privacy')}</Link>
            </>
          ) : null}
        </nav>
        <div className="staff-account">
          <strong>{user?.name ?? t('account.fallback')}</strong>
          <span>{user?.email}</span>
          {roles.has('group_admin') ? <span>Hotel super admin</span> : null}
          <button
            onClick={async () => {
              await revokeSession();
              window.location.assign('/login');
            }}
          >
            {t('account.signOut')}
          </button>
        </div>
      </aside>
      <section className="staff-content">
        <Outlet />
      </section>
    </div>
  );
}
