import { KitchenBackground } from '../features/kitchen/auto.js';
import { canSee } from '../lib/portal-policy.js';
import { isReportingDirector, frontDeskAccount, receptionProperty } from '@hotelqr/contracts';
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
      ['/activate', '/login', '/setup', '/sso/callback'].includes(location.pathname)
    )
      return;
    if (frontDeskAccount(user)) {
      const path = location.pathname.replace(/\/$/, '') || '/';
      const home =
        receptionProperty(user) && !window.hotelPOS?.practice ? '/reception' : '/security';
      if (
        path === '/assisted-orders' &&
        new URLSearchParams(location.searchStr).get('tool') === 'folios' &&
        home === '/reception'
      )
        throw redirect({ to: '/reception-folios', replace: true });
      if (!canSee(user, path) || (home === '/security' && path !== '/security'))
        throw redirect({ to: home, replace: true });
    }
    if (assistance) return;
    if (['/stocktaking', '/business-approvals'].includes(location.pathname)) return;
    if (isReportingDirector(user)) {
      if (
        user.roles.some((r) => r.role === 'director' && !r.outletId) &&
        (location.pathname.startsWith('/management/stock-') ||
          [
            '/management/inventory',
            '/management/hotel-controls',
            '/management/catalogue/sku',
            '/hotel-operations',
            '/approvals',
            '/promotions',
            '/management/stock-purchasing',
            '/management/stock-movements',
            '/management/stock-setup',
            '/service-dispatch',
            '/sales-archive',
            '/management/outlet-menu',
            '/management/dishes',
            '/management/outlets',
            '/management/qr-cards',
            '/management/destinations',
            '/management/guest-information',
            '/order-discounts',
            '/my-shifts',
            '/duty-stock',
            '/all-orders',
            '/finance',
            '/reception',
            '/reports',
            '/people',
          ].includes(location.pathname))
      )
        return;
      if (
        ![
          '/greetings',
          '/breakfast',
          '/breakfast-receipts',
          '/payment-verification',
          '/balance-ranking',
          '/sales-ranking',
          '/staff-shifts',
          '/shift-reports',
          '/god-view',
          '/transactions',
          '/tax-compliance',
          '/security',
          '/my-access',
          '/guides',
          '/executive-orders',
          '/executive-analytics',
          '/outlet-comparison',
          '/performance-targets',
          '/team',
        ].includes(location.pathname)
      ) {
        throw redirect({
          to: '/god-view',
          search: { propertyId: user.roles[0]!.propertyId },
          replace: true,
        });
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
    if (
      location.pathname === '/' &&
      !window.hotelPOS?.practice &&
      !location.searchStr.includes('operations=1') &&
      user.roles.length
    ) {
      const gm = user.roles.find(
        (r) =>
          r.role === 'hotel_manager' &&
          !r.outletId &&
          (!(location.search as { propertyId?: string }).propertyId ||
            (location.search as { propertyId?: string }).propertyId === r.propertyId),
      );
      if (gm)
        throw redirect({
          to: '/hotel-operations',
          search: { propertyId: gm.propertyId },
          replace: true,
        });
      if (user.roles.every((r) => ['stock_keeper', 'supervisor'].includes(r.role)))
        throw redirect({
          to: '/hotel-operations',
          search: {
            propertyId:
              user.roles.find(
                (r) => r.propertyId === (location.search as { propertyId?: string }).propertyId,
              )?.propertyId ?? user.roles[0]!.propertyId,
          },
          replace: true,
        });
      if (user.roles.every((r) => ['accountant', 'manager'].includes(r.role)))
        throw redirect({ to: '/accounts', replace: true });
      if (
        user.roles.every(
          (r) => !['property_admin', 'group_admin', 'manager', 'accountant'].includes(r.role),
        )
      ) {
        const grants = currentUser()?.grants;
        const store = grants?.some((g) => !g.outletId && g.tasks.includes('stock.manage'));
        const directory = store
          ? []
          : await context.queryClient
              .fetchQuery({
                queryKey: ['sku-properties', user.id],
                queryFn: () =>
                  api<{ id: string; inventory?: boolean; storeDuty?: boolean }[]>(
                    '/api/v1/staff/sku/properties',
                    { signal: AbortSignal.timeout(3500) },
                  ),
                staleTime: 30000,
                retry: false,
                networkMode: 'always',
              })
              .catch(() => []);
        if (store || directory.some((h) => h.inventory && h.storeDuty))
          throw redirect({ to: '/stores', replace: true });
      }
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
      {!assistance && pathname !== '/business-approvals' && !window.hotelPOS?.practice && (
        <a
          href="/business-approvals"
          style={{
            display: 'inline-block',
            padding: '8px 16px',
            color: 'inherit',
            fontWeight: 650,
          }}
        >
          Business approvals ↗
        </a>
      )}
      {pathname !== '/stocktaking' &&
        !assistance &&
        user.roles.some(
          (r) =>
            !r.outletId &&
            [
              'director',
              'group_admin',
              'property_admin',
              'stock_keeper',
              'hotel_manager',
              'accountant',
            ].includes(r.role),
        ) && (
          <a
            href="/stocktaking"
            style={{
              display: 'inline-block',
              padding: '8px 16px',
              color: 'inherit',
              fontWeight: 650,
            }}
          >
            Stocktaking & approvals ↗
          </a>
        )}
      {!frontDeskAccount(user) && pathname !== '/kds' && <KitchenBackground operator={user.id} />}
      <Outlet />
    </StaffShell>
  );
}
