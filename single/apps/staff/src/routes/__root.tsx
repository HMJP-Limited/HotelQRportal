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
  if (pathname === '/login' || pathname === '/sso/callback') return <Outlet />;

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
          <Link to="/catalog">{t('nav.catalog')}</Link>
          <Link to="/kds">{t('nav.kitchen')}</Link>
          <Link to="/runner">{t('nav.runner')}</Link>
          <Link to="/manager">{t('nav.manager')}</Link>
          {user?.roles.some((role) => ['property_admin', 'group_admin'].includes(role.role)) ? (
            <>
              <Link to="/audit">{t('nav.audit')}</Link>
              <Link to="/privacy">{t('nav.privacy')}</Link>
            </>
          ) : null}
        </nav>
        <div className="staff-account">
          <strong>{user?.name ?? t('account.fallback')}</strong>
          <span>{user?.email}</span>
          <button
            onClick={async () => {
              await revokeSession();
              window.location.assign('/staff/login');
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
