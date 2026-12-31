import { openAssistance } from './lib/assistance.js';
import { TerminalConnection } from './desktop/connection.js';
import { captureNativeRequest } from './lib/native-transfer.js';
import { captureMcpIntent } from './components/mcp-dialog.js';
import { HotelBrandProvider } from '@hotelqr/auth-ui/brand';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { routeTree } from './routeTree.gen.js';
import './styles.css';
import './themes.css';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import './theme-fidelity.css';
import './staff-shell.css';
import './dashboard-designs.css';
import './slate-operations.css';
import './graphite-night.css';
import './auth-responsive.css';
import './auth-designs.css';
import './aura-auth.css';
import './scan-auth.css';
import './prompt-auth.css';
import './workspace-auth.css';
import './slate-auth.css';
import './sand-auth.css';
import './graphite-auth.css';
import './quiet-auth.css';
import './shift-auth.css';
import './sage-auth.css';
import './ivory-auth.css';
import './hub-auth.css';
import './overview.css';
import './kitchen.css';
import './runner.css';
import './manager.css';
import './operations.css';
import './workspace-metrics.css';
import './compact-mode.css';
import './mobile.css';
import './labels.css';
import './service-desk.css';
import './portal.css';
import './workspace.css';
import './desk-style.css';
import { inApp, mobileStart } from './lib/mobile.js';
import { currentUser, isAuthenticated } from './lib/auth.js';
import { initializeStaffAppearance } from './lib/appearance.js';
import { mountPosWindowCaption } from './desktop/window-header.js';
import { StaffI18nProvider } from './lib/i18n.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

if (window.hotelPOS) {
  document.documentElement.dataset.pos = 'true';
  mountPosWindowCaption();
  if (location.pathname === '/login') {
    localStorage.removeItem('hotelqr.staff.user');
    localStorage.removeItem('hotelqr.staff.session');
    sessionStorage.clear();
  }
}
if (inApp()) {
  document.documentElement.dataset.mobileApp = 'true';
  if (location.pathname === '/' && !location.search && !location.hash && isAuthenticated()) {
    history.replaceState(null, '', mobileStart(currentUser()));
  }
}
if (!window.hotelPOS && location.hash.startsWith('#assist='))
  void openAssistance().then((ok) => {
    if (ok) mount();
  });
else mount();

function mount() {
  if (location.pathname === '/login' && location.hash.startsWith('#supplier=')) {
    const token = location.hash.slice('#supplier='.length);
    history.replaceState(null, '', '/login');
    const root = ReactDOM.createRoot(document.getElementById('root')!);
    void import('./features/supplier25.js').then(({ SupplierReply }) =>
      root.render(<SupplierReply token={token} />),
    );
    return;
  }
  captureNativeRequest();
  captureMcpIntent();
  initializeStaffAppearance();

  const router = appRouter();
  const root = ReactDOM.createRoot(document.getElementById('root')!);
  if (
    window.hotelPOS?.practice ||
    (!window.hotelPOS && location.pathname === '/' && location.search === '?practice=1')
  ) {
    document.documentElement.dataset.pos = 'true';
    void import('./desktop/practice.js').then(({ Practice }) =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Practice />
        </QueryClientProvider>,
      ),
    );
  } else
    root.render(
      <React.StrictMode>
        <QueryClientProvider client={queryClient}>
          <HotelBrandProvider portal="Staff">
            <StaffI18nProvider>
              {window.hotelPOS ? (
                <TerminalConnection>
                  <RouterProvider router={router} />
                </TerminalConnection>
              ) : (
                <RouterProvider router={router} />
              )}
            </StaffI18nProvider>
          </HotelBrandProvider>
        </QueryClientProvider>
      </React.StrictMode>,
    );
}
function appRouter() {
  return createRouter({
    routeTree,
    defaultPreload: 'intent',
    context: { queryClient },
  });
}
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof appRouter>;
  }
}
