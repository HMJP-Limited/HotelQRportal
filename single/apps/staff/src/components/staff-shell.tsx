import { menuOrder } from '../workspaces/navigation.js';
import { ExecutiveLinks, useExecutiveMenu } from '../lib/executive-menu.js';
import { connectStaffRealtime } from '../lib/realtime.js';
import { balancePages, useBalanceRights } from '../features/shift-balances.js';
import { KeyRound } from 'lucide-react';
import { splitAccess } from '../lib/portal-policy.js';
import { splitPages } from '../lib/split-pages.js';
import { UsersRound } from 'lucide-react';
import { useTargetCount } from '../lib/use-target-count.js';
import { Target as TargetIcon } from 'lucide-react';
import { MyAccessLink } from './my-access-link.js';
import { isReportingDirector } from '@hotelqr/contracts';
import { RoleWorkspace } from '../workspaces/role-workspace.js';
import { DirectorWorkspace } from './director-workspace.js';
import { ShiftDuty } from '../desktop/shift-duty.js';
import { usePromotionWorkspace } from '../features/promotion-workspace.js';
import { ClipboardCheck, BadgePercent, Tag } from 'lucide-react';
import { useControlHotels } from '../lib/hotel-controls.js';
import { Pin } from 'lucide-react';
import { PageAccessMenu } from './page-access.js';
import { frontDeskAccount } from '@hotelqr/contracts';
import { accessPages, ownerAt, canSee } from '../lib/portal-policy.js';
import {
  Receipt,
  ClipboardList,
  MessageSquareText,
  Clock,
  ChartColumnBig,
  ChartNoAxesCombined,
  Coffee,
  ReceiptText as BreakfastReceipt,
} from 'lucide-react';
import { MyShifts } from '../desktop/my-shifts.js';
import { assistance } from '../lib/assistance.js';
import { Preparation } from '../features/preparation.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { hotelSkuRelease } from '@hotelqr/auth-ui/sku-release';
import { OwnerOrders } from '@hotelqr/report-ui';
import { saveOwnerStatement } from '../desktop/owner-statement.js';
import { SyncCentre } from '../desktop/sync-centre.js';
import { usePosConnection, ConnectionAlert } from '../desktop/connection.js';
import { PosGuide } from '../desktop/guide.js';
import { TonePicker } from '../desktop/tone-picker.js';
import { IncomingOrders } from '../desktop/incoming.js';
import { usePosHeaderLayout } from '../desktop/window-header.js';
import { DesktopMenuBar } from '../desktop/menu-bar.js';
import { StaffSupport, useSupportAttention, useSupportConfig } from '../features/staff-support.js';
import { TerminalInfo, TerminalDock } from '../desktop/dock.js';
import { DesktopActions, LockTerminal, TerminalSettings } from '../desktop/toolbar.js';
import { DeskStyle, useDeskPolicy } from '../lib/desk-style.js';
import { ProfileSettings } from '../desktop/profiles.js';
import { pos } from '../desktop/bridge.js';
import { MobileDock } from './mobile-dock.js';
import { inApp } from '../lib/mobile.js';
import { flushSync } from 'react-dom';
import { LoadingSkeleton, SignInSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { McpDialog } from './mcp-dialog.js';
import { SessionClock } from '@hotelqr/auth-ui/session-clock';
import { ReportInbox } from '@hotelqr/report-ui';
import { RoleFrame } from '../workspaces/role-frame.js';
import { sharedPortal, type Nav } from '../workspaces/navigation.js';
import { BellRing } from 'lucide-react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { HotelLogo, useHotelBrand } from '@hotelqr/auth-ui/brand';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  ExternalLink,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { accessToken, clearSession, revokeSession, type StaffIdentity } from '../lib/auth.js';
import { StaffLocaleSelect, useStaffI18n } from '../lib/i18n.js';
import { StaffAppearanceSync, useStaffAppearance } from '../lib/appearance.js';
import { api } from '../lib/api.js';
import {
  isHotelOwner,
  hasStaffRole,
  staffNavigation,
  sidebarGroup,
  staffRoleLabel,
  type StaffNavItem,
} from '../lib/staff-navigation.js';
import { useStaffAlerts } from '../lib/use-staff-alerts.js';
import type { AlertOutlet } from '../lib/staff-alerts.js';
import type { WorkspaceScope } from '../lib/workspace-scope.js';
import { useWorkspaceLayout } from '../lib/workspace-layout.js';

type Panel = 'profile' | 'notifications';
type ShellProps = { children: ReactNode; user: StaffIdentity };
export function StaffShell(props: ShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [connected, network] = useState(navigator.onLine);
  useEffect(() => {
    const changed = () => network(navigator.onLine);
    window.addEventListener('online', changed);
    window.addEventListener('offline', changed);
    return () => {
      window.removeEventListener('online', changed);
      window.removeEventListener('offline', changed);
    };
  }, []);
  const cashier =
    !frontDeskAccount(props.user) && props.user.roles.find((r) => r.role === 'cashier');
  const hotel = useRouterState({
    select: (s) => (s.location.search as { propertyId?: string }).propertyId,
  });
  const [signingOut, setSigningOut] = useState(false);
  const client = useQueryClient();
  async function signOut() {
    // Unmount the protected route, its dialogs and subscribers before invalidating
    // their identity. A slow logout must never render an anonymous workspace.
    flushSync(() => setSigningOut(true));
    client.clear();
    if (pos) {
      clearSession();
      try {
        // The native lock revokes the captured refresh cookie, closes secondary
        // windows and resets navigation history even if the server is offline.
        await pos.lock();
        return;
      } catch {
        // If the bridge is unavailable, still complete sign-out via the portal.
      }
    }
    await revokeSession();
    if (!assistance) window.location.replace('/login');
  }
  const alertRoles = props.user.roles.filter((r) =>
    ['stock_keeper', 'group_admin', 'property_admin'].includes(r.role),
  );
  const alertHotel =
    alertRoles.find((r) => r.propertyId === hotel)?.propertyId ?? alertRoles[0]?.propertyId;
  const warning =
    alertHotel && !pos?.practice && !assistance ? (
      <StockWarning
        key={props.user.id + alertHotel}
        propertyId={alertHotel}
        userId={props.user.id}
      />
    ) : null;
  if (signingOut) return <SignInSkeleton label="Signing out…" />;
  if (cashier && !pos?.practice && !props.user.roles.some((r) => r.role === 'group_admin')) {
    const propertyId =
      props.user.roles.find((r) => r.role === 'cashier' && r.propertyId === hotel)?.propertyId ??
      cashier.propertyId;
    return (
      <ShiftDuty
        key={props.user.id + propertyId}
        propertyId={propertyId}
        userId={props.user.id}
        online={connected}
        signOut={signOut}
        operator={props.user.name}
      >
        <>
          {warning}
          <StaffWorkspace {...props} onSignOut={signOut} />
        </>
      </ShiftDuty>
    );
  }
  if (!frontDeskAccount(props.user) && isReportingDirector(props.user))
    return (
      <>
        <DirectorWorkspace {...props} onSignOut={signOut} />
        <McpDialog />
      </>
    );
  if (!assistance && !pos?.practice && (pathname === '/accounts' || pathname === '/stores'))
    return (
      <>
        {warning}
        <RoleWorkspace
          key={pathname}
          user={props.user}
          finance={pathname === '/accounts'}
          signOut={signOut}
        />
      </>
    );
  return (
    <>
      {warning}
      <StaffWorkspace {...props} onSignOut={signOut} />
    </>
  );
}

function StaffWorkspace({
  children,
  user,
  onSignOut,
}: ShellProps & { onSignOut: () => Promise<void> }) {
  const { t } = useStaffI18n();
  const { layout, chooseLayout, compact: compactLayout } = useWorkspaceLayout();
  const guideButton = useRef<HTMLButtonElement>(null);
  const sharedNavigation =
    !pos ||
    (!pos.practice &&
      user.roles.some((r) =>
        [
          'supervisor',
          'stock_keeper',
          'hotel_manager',
          'manager',
          'accountant',
          'director',
          'property_admin',
          'group_admin',
        ].includes(r.role),
      ));
  const compact = !sharedNavigation || compactLayout;
  const posHeaderLayout = usePosHeaderLayout();
  const brand = useHotelBrand();
  const appearance = useStaffAppearance();
  const navigatePortal = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const client = useQueryClient();
  const sku = useSkuProperties(user.id);
  const controlHotels = useControlHotels(user.id);
  const items = staffNavigation(
      user,
      sku.isSuccess && sku.data.length > 0,
      sku.data?.some((p) => p.inventory),
    ),
    owner = isHotelOwner(user),
    role = staffRoleLabel(user);
  if (!assistance && !pos?.practice) {
    if (sku.data?.some((h) => h.inventory))
      items.unshift({
        to: '/stores',
        group: 'Store & Inventory',
        icon: ClipboardCheck,
        label: 'Stores dashboard',
        description: 'Goods, stock movements and cycle counts',
      });
    if (
      user.roles.some((r) =>
        ['accountant', 'manager', 'group_admin', 'property_admin'].includes(r.role),
      ) ||
      user.grants?.some((g) => g.tasks.includes('finance.read'))
    )
      items.unshift({
        to: '/accounts',
        group: 'Accounting',
        icon: Receipt,
        label: 'Accounts dashboard',
        description: 'Revenue, settlements and close checks',
      });
  }
  if (controlHotels.data?.length && !controlHotels.isError)
    items.push({
      to: '/management/hotel-controls',
      label: 'Hotel controls',
      description: 'Finance, people, reservations and approvals',
      group: 'Management',
      icon: ClipboardCheck,
    });
  if (user.roles.some((r) => r.role !== 'director'))
    items.push({
      to: '/people',
      label: 'People & Payroll',
      description: 'My employment, leave and pay',
      group: 'Shifts & team',
      icon: ClipboardCheck,
    });
  items.push({
    to: '/guides',
    label: 'Guide library',
    description: 'Illustrated guides for your role',
    group: 'Shifts & team',
    icon: ClipboardCheck,
  });
  const sidebarPreference = `hotelqr.staff.sidebar-collapsed.${user.id}`;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(sidebarPreference) === 'true';
    } catch {
      return false;
    }
  });
  const sidebarId = useId();
  const sidebarLabel = t(sidebarCollapsed ? 'nav.expandSidebar' : 'nav.collapseSidebar');
  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      localStorage.setItem(sidebarPreference, String(next));
    } catch {
      // The toggle still works when browser storage is unavailable.
    }
  }
  const [drawerOpen, setDrawerOpen] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [panel, setPanel] = useState<Panel | null>(null);
  const [refreshing, setRefreshing] = useState(false),
    [network, setOnline] = useState(navigator.onLine);
  const connection = usePosConnection();
  const online = network && (!connection || connection.state === 'online');
  const [scope, setScope] = useState<WorkspaceScope | null>(null);
  const drawer = useRef<HTMLDialogElement>(null),
    mobileTrigger = useRef<HTMLButtonElement>(null),
    panelElement = useRef<HTMLDivElement>(null);
  const profileTrigger = useRef<HTMLButtonElement>(null),
    notificationsTrigger = useRef<HTMLButtonElement>(null);
  const profileId = useId(),
    notificationsId = useId();
  const desk = frontDeskAccount(user);
  const outlets = useQuery({
    queryKey: desk ? ['desk-outlets', user.id] : ['staff-outlets'],
    queryFn: () =>
      desk ? Promise.resolve([] as AlertOutlet[]) : api<AlertOutlet[]>('/api/v1/staff/outlets'),
    retry: 1,
  });
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Array<{ id: string; name: string }>>('/api/v1/admin/properties'),
    enabled: hasStaffRole(user, 'property_admin'),
    retry: 1,
  });
  const capabilities = useQuery({
    queryKey: ['staff-public-capabilities'],
    queryFn: async () => {
      const r = await fetch('/api/v1/auth/sso/status');
      if (!r.ok) throw Error('Portal details unavailable');
      return r.json() as Promise<{ hotelName?: string; adminOrigin?: string | null }>;
    },
    staleTime: 300_000,
    retry: 1,
  });
  const visibleScope = scope?.pathname === pathname ? scope : null;
  const defaultPropertyId =
    properties.data?.[0]?.id ?? outlets.data?.[0]?.propertyId ?? user.roles[0]?.propertyId ?? '';
  const requestedHotel = useRouterState({
    select: (s) => String((s.location.search as { propertyId?: string }).propertyId ?? ''),
  });
  const pagePropertyId =
    [
      '/hotel-operations',
      '/support',
      '/support-requests',
      '/support-reminders',
      '/transactions',
      '/sales-archive',
      '/greetings',
      '/staff-shifts',
      '/my-balances',
      '/payment-verification',
      '/balance-ranking',
      '/sales-ranking',
      '/executive-orders',
      '/shift-reports',
      '/god-view',
      '/outlet-comparison',
      '/performance-targets',
      '/team',
      '/tax-compliance',
      '/promotions',
      '/order-discounts',
    ].includes(pathname) && user.roles.some((role) => role.propertyId === requestedHotel)
      ? requestedHotel
      : '';
  const propertyId = pagePropertyId || visibleScope?.propertyId || defaultPropertyId;
  if (
    propertyId &&
    !assistance &&
    !pos?.practice &&
    !user.roles.some((r) => r.role === 'director')
  ) {
    const full =
      user.roles.some(
        (r) =>
          r.propertyId === propertyId &&
          !r.outletId &&
          ['hotel_manager', 'group_admin'].includes(r.role),
      ) ||
      user.grants?.some(
        (g) => g.propertyId === propertyId && g.tasks.some((t) => t.startsWith('ops.')),
      );
    items.unshift({
      to: '/hotel-operations',
      propertyId,
      group: 'Team & service',
      label: user.roles.some((r) => r.propertyId === propertyId && r.role === 'supervisor')
        ? 'Supervisor duty dashboard'
        : user.roles.some((r) => r.propertyId === propertyId && r.role === 'stock_keeper')
          ? 'Stock Keeper dashboard'
          : full
            ? 'Hotel operations'
            : 'My follow-ups',
      icon: ClipboardCheck,
      description: 'Duty brief, exceptions and assigned follow-ups',
    });
  }
  const deskPolicy = useDeskPolicy(user.id, propertyId);
  const group = deskPolicy.supervisor
    ? 'supervisor'
    : user.roles.find((r) => r.propertyId === propertyId)?.role;
  const grouped =
    deskPolicy.policy.groupThemes[group as keyof typeof deskPolicy.policy.groupThemes];
  const portalTheme =
    grouped && grouped !== 'stores' && grouped !== 'accounts'
      ? grouped
      : (appearance.data?.theme ?? 'slate_operations');
  const logoSurface = ['slate_operations', 'concierge'].includes(portalTheme) ? 'light' : 'dark';
  const breakfastHotel =
    [
      '/breakfast',
      '/breakfast-receipts',
      '/management/catalogue/sku',
      '/sales-archive',
      ...splitPages.map((s) => s.to),
      '/my-orders',
      '/summary',
    ].includes(pathname) && user.roles.some((r) => r.propertyId === requestedHotel)
      ? requestedHotel
      : propertyId;
  const balanceRights = useBalanceRights(propertyId, online && !assistance && !desk);
  if (online && !assistance && !pos?.practice && propertyId) {
    for (const [id, label, icon, view] of balancePages)
      if (
        view === 'mine'
          ? balanceRights?.mine
          : view === 'verify'
            ? balanceRights?.verify
            : balanceRights?.team
      )
        items.push({
          to: `/${id}` as const,
          propertyId,
          label,
          icon,
          group: 'Shifts & team',
          description: label,
        });
    if (canSee(user, '/duty-stock', propertyId))
      items.push({
        to: '/duty-stock',
        propertyId,
        label: 'Shift counts & balances',
        group: 'Outlet stock',
        icon: ClipboardCheck,
        description: 'Record opening and closing stock and review differences',
      });
    if (ownerAt(user, propertyId))
      items.push({
        to: '/credentials',
        propertyId,
        label: 'Credential vault',
        group: 'Credentials',
        icon: KeyRound,
        description: 'Manage encrypted project credentials',
      });
  }
  const views = useQuery({
    queryKey: ['oversight-access', user.id, propertyId],
    enabled: !!propertyId && online && !assistance && !pos?.practice,
    queryFn: () =>
      api<Record<string, boolean>>('/api/v1/staff/oversight/' + propertyId + '/access'),
    retry: false,
    refetchInterval: 60000,
  });
  if (
    online &&
    !assistance &&
    !pos?.practice &&
    propertyId &&
    canSee(user, '/staff-shifts', propertyId)
  )
    items.push({
      to: '/staff-shifts',
      propertyId,
      label: 'Staff shifts',
      group: 'Shifts & team',
      icon: Clock,
      description: 'Extend shifts, review transactions and print staff summaries',
    });
  if (online && !assistance && !pos?.practice && propertyId)
    items.push({
      to: '/shift-reports',
      propertyId,
      label: 'Shift history',
      group: 'Shifts & team',
      icon: Receipt,
      description: 'Review employee orders, payments and shift emails',
    });
  if (online && !assistance && !pos?.practice && views.data?.transactions)
    items.push({
      to: '/transactions',
      propertyId,
      label: 'Orders & reconciliation',
      group: 'Transaction Centre',
      icon: Receipt,
      description: 'Transaction Centre · Orders & reconciliation',
    });
  if (online && !assistance && !pos?.practice && views.data?.god)
    items.push({
      to: '/god-view',
      propertyId,
      label: 'Hotel performance',
      group: 'God View',
      icon: ChartNoAxesCombined,
      description: 'God View · Hotel performance',
    });
  if (online && !assistance && !pos?.practice && views.data?.god)
    items.push({
      to: '/outlet-comparison',
      propertyId,
      label: 'Outlet comparison',
      group: 'God View',
      icon: ChartColumnBig,
      description: 'God View · Outlet comparison',
    });
  const varianceCount = useTargetCount(
    propertyId,
    user.id,
    !!(online && !assistance && !pos?.practice && views.data?.god),
  );
  if (online && !assistance && !pos?.practice && views.data?.god)
    items.push({
      to: '/performance-targets',
      propertyId,
      label: 'Performance targets' + (varianceCount ? ' (' + varianceCount + ')' : ''),
      group: 'God View',
      icon: TargetIcon,
      description: 'God View · Performance targets and variance alerts',
    });
  if (online && !assistance && !pos?.practice && views.data?.team)
    items.push({
      to: '/team',
      propertyId,
      label: 'Staff directory',
      group: 'Shifts & team',
      icon: UsersRound,
      description: 'Staff profiles, roles, invitations and account status',
    });
  if (online && !assistance && !pos?.practice && views.data?.tax)
    items.push({
      to: '/tax-compliance',
      propertyId,
      label: 'Tax workspace',
      group: 'Tax & Compliance',
      icon: ClipboardCheck,
      description: 'Tax & Compliance · Tax workspace',
    });
  const support = useSupportConfig(propertyId, user.id, online && !assistance);
  const supportEnabled = online && !!support.data && Object.values(support.data).some(Boolean);
  const supportAttention = useSupportAttention(
    propertyId,
    user.id,
    supportEnabled,
    !!support.data?.chat,
  );
  const executiveMenu = useExecutiveMenu(propertyId, user.id, online && !desk);
  const supportItems: StaffNavItem[] = [];
  if (sharedNavigation && !assistance && support.data && propertyId) {
    if (support.data.chat)
      supportItems.push({
        to: '/support',
        label: 'Live chat & tickets',
        description: 'Get help and track support tickets',
        group: 'Support & AI',
        icon: MessageSquareText,
        propertyId,
      });
    supportItems.push({
      to: '/support-requests',
      label: 'Support requests',
      description: 'Send and review order requests',
      group: 'Support & AI',
      icon: ClipboardList,
      propertyId,
    });
    if (support.data.reminders)
      supportItems.push({
        to: '/support-reminders',
        label: 'Balance follow-up',
        description: 'Review outstanding payments',
        group: 'Support & AI',
        icon: Clock,
        propertyId,
      });
  }
  items.push(...supportItems);
  const promotionAccess = usePromotionWorkspace(
    propertyId,
    user.id,
    online && sharedNavigation && !assistance && !desk,
  );
  if (
    sharedNavigation &&
    !assistance &&
    (canSee(user, '/assisted-orders', propertyId) ||
      ownerAt(user, propertyId) ||
      !!promotionAccess.data?.discountOutlets?.length)
  ) {
    items.push({
      to: '/promotions',
      propertyId,
      label: 'Promotions & codes',
      description: 'Find campaigns and eligible offer channels',
      group: 'Promotion & Discount',
      icon: Tag,
    });
  }
  if (sharedNavigation && !assistance && !!promotionAccess.data?.discountOutlets?.length) {
    items.push({
      to: '/order-discounts',
      propertyId,
      label: 'Order discounts',
      description: 'Apply an authorized fixed or percentage discount',
      group: 'Promotion & Discount',
      icon: BadgePercent,
    });
  }
  const availability = useQuery({
    queryKey: ['breakfast-access', user.id, breakfastHotel],
    queryFn: () =>
      api<{ view: boolean; analytics?: boolean; receipts?: boolean }>(
        '/api/v1/staff/breakfast/' + breakfastHotel + '/access',
      ),
    enabled: !desk && !pos?.practice && !!breakfastHotel,
    retry: false,
    refetchInterval: 60000,
    gcTime: 0,
  });
  if (!pos?.practice && breakfastHotel && availability.data?.view && !availability.isError) {
    items.push({
      to: '/breakfast',
      propertyId: breakfastHotel,
      label: availability.data.analytics ? 'Breakfast analytics' : 'Breakfast register',
      description: availability.data.analytics
        ? 'Service, payments and reports'
        : 'Occupancy, meals, kitchen, deliveries and reports',
      group: 'Operations',
      icon: Coffee,
    });
    if (availability.data.receipts)
      items.push({
        to: '/breakfast-receipts',
        propertyId: breakfastHotel,
        label: 'Breakfast receipts',
        description: 'Review and print breakfast delivery bills',
        group: 'Operations',
        icon: BreakfastReceipt,
      });
  }
  if (!pos?.practice && breakfastHotel) {
    if (canSee(user, '/my-orders', breakfastHotel))
      items.push({
        to: '/my-orders',
        propertyId: breakfastHotel,
        label: 'My orders',
        description: 'Your orders, receipts and history',
        group: 'Operations',
        icon: Receipt,
      });
    if (canSee(user, '/summary'))
      items.push({
        to: '/summary',
        label: 'Sales summaries',
        description: 'Review and print period summaries',
        group: 'Operations',
        icon: ChartNoAxesCombined,
      });
    if (
      online &&
      !assistance &&
      views.data?.archive &&
      canSee(user, '/sales-archive', breakfastHotel)
    )
      items.push({
        to: '/sales-archive',
        propertyId: breakfastHotel,
        label: 'Sales archive',
        group: 'Transaction Centre',
        description: 'Find and print archived sales',
        icon: Receipt,
      });
    for (const page of splitPages)
      if (splitAccess(user, breakfastHotel, page.to))
        items.push({
          ...page,
          propertyId: breakfastHotel,
          group: 'Split Orders',
          description: 'Split orders · ' + page.label,
        });
  }
  const pinKey = 'hotelqr.staff.pins.' + user.id + '.' + breakfastHotel;
  const [pinState, setPinState] = useState<{ key: string; paths: string[] }>();
  const pins = pinState?.key === pinKey ? pinState.paths : readPins(pinKey);
  if (desk) {
    const allowed = items.filter((i) => canSee(user, i.to));
    items.splice(0, items.length, ...allowed);
  }
  const pinned = items.filter((i) => pins.includes(i.to));
  function togglePin(path: string) {
    const paths = pins.includes(path)
      ? pins.filter((p) => p !== path)
      : [path, ...pins].slice(0, 5);
    setPinState({ key: pinKey, paths });
    try {
      localStorage.setItem(pinKey, JSON.stringify(paths));
    } catch {
      /* Private mode keeps shortcuts in memory. */
    }
  }
  const currentPage =
    items.find((item) => item.to === pathname)?.label ??
    (pathname === '/my-access' ? 'My access' : undefined) ??
    accessPages[pathname] ??
    (pathname === '/summary'
      ? 'Summary'
      : pathname === '/split-orders'
        ? 'Split orders'
        : 'Staff workspace');

  const hotel = useQuery({
    queryKey: ['staff-hotel-information', propertyId, user.id],
    queryFn: () =>
      api<import('@hotelqr/contracts').BrandIdentity>(
        '/api/v1/staff/hotel-information/' + propertyId,
      ),
    enabled:
      panel === 'profile' && !!propertyId && user.roles.some((r) => r.propertyId === propertyId),
    retry: 1,
  }).data;
  const propertyName =
    visibleScope?.propertyName ||
    properties.data?.find((p) => p.id === propertyId)?.name ||
    capabilities.data?.hotelName ||
    'Hotel workspace';
  const propertyOutlets = (outlets.data ?? []).filter(
    (o) =>
      o.propertyId === propertyId && (!visibleScope?.outletId || o.id === visibleScope.outletId),
  );
  const stockAlerts = useQuery({
    queryKey: ['stores', propertyId, user.id],
    queryFn: () =>
      api<{ rows: { alert: string }[]; records: { late: boolean }[] }>(
        '/api/v1/staff/sku/' + propertyId + '/stores',
      ),
    enabled:
      panel === 'notifications' && !!sku.data?.some((p) => p.id === propertyId && p.inventory),
    staleTime: 30000,
    retry: false,
    refetchInterval: 60000,
    select: (d) => d.rows.filter((r) => r.alert).length + d.records.filter((r) => r.late).length,
  });
  const canReview =
    !!propertyId && online && !pos?.practice && canSee(user, '/staff-shifts', propertyId);
  const pendingShifts = useQuery({
    queryKey: ['shift-approvals', propertyId, user.id],
    queryFn: () =>
      api<{ pending: number }>('/api/v1/staff/oversight/' + propertyId + '/shift-approvals'),
    enabled: canReview,
    refetchInterval: 30000,
    retry: false,
  });
  useEffect(() => {
    if (!canReview) return;
    const socket = connectStaffRealtime();
    socket.on('shift.changed', ({ property }) => {
      void client.invalidateQueries({ queryKey: ['shift-approvals', property] });
      void client.invalidateQueries({ queryKey: ['staff-shifts', property] });
    });
    return () => {
      socket.disconnect();
    };
  }, [canReview, client, user.id]);
  const alerts = useStaffAlerts(user, propertyId, propertyOutlets, outlets.data ?? []);
  const name = (user.isTestAccount ? 'LIVE TEST · ' : '') + (user.name || t('account.fallback'));
  const parts = name.trim().split(/\s+/);
  const initials = (parts[0]?.[0] ?? 'S') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '');
  let adminOrigin: string | undefined;
  try {
    const url = new URL(capabilities.data?.adminOrigin ?? '');
    if (url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname))
      adminOrigin = url.origin;
  } catch {
    /* A missing portal address is shown as unavailable. */
  }
  useEffect(() => {
    const update = (event: Event) => setScope((event as CustomEvent<WorkspaceScope>).detail);
    window.addEventListener('hotelqr:workspace-scope', update);
    return () => window.removeEventListener('hotelqr:workspace-scope', update);
  }, []);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    setPanel(null);
    setDrawerOpen(false);
    setSearchOpen(false);
  }, [pathname]);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (document.querySelector('.staff-role-scope')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (document.querySelector('dialog[open]:not(.staff-page-search)')) return;
        setDrawerOpen(false);
        setPanel(null);
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', open);
    return () => window.removeEventListener('keydown', open);
  }, []);
  useEffect(() => {
    const el = drawer.current;
    if (!el) return;
    if (drawerOpen) {
      el.showModal();
      const overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        el.close();
        document.body.style.overflow = overflow;
      };
    }
  }, [drawerOpen]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 901px)');
    const resize = () => {
      if (media.matches && !compact && !inApp()) {
        setDrawerOpen(false);
        if (drawer.current?.open) {
          drawer.current.close();
          document.getElementById('staff-page-content')?.focus();
        }
      }
    };
    resize();
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, [compact]);
  useEffect(() => {
    if (!panel) return;
    const trigger = panel === 'profile' ? profileTrigger : notificationsTrigger;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!panelElement.current?.contains(target) && !trigger.current?.contains(target))
        setPanel(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPanel(null);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', key);
    panelElement.current?.querySelector<HTMLElement>('a,button')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', key);
    };
  }, [panel]);
  const closePanel = () => {
    const last = panel;
    setPanel(null);
    (last === 'profile' ? profileTrigger : notificationsTrigger).current?.focus();
  };
  const refresh = async () => {
    setRefreshing(true);
    try {
      await client.refetchQueries({ type: 'active' });
    } finally {
      setRefreshing(false);
    }
  };
  const navigation = (mobile = false) => (
    <>
      {mobile && (
        <button
          className="staff-shell-icon staff-sidebar__close"
          aria-label="Close navigation"
          onClick={() => setDrawerOpen(false)}
        >
          <X aria-hidden="true" />
        </button>
      )}

      <button
        className="staff-sidebar__search"
        type="button"
        aria-label="Find a page"
        title="Search pages (Ctrl K / ⌘ K)"
        onClick={() => {
          setDrawerOpen(false);
          setPanel(null);
          setSearchOpen(true);
        }}
      >
        <Search aria-hidden="true" />
        <span>Find a page</span>
        <kbd aria-hidden="true">⌘ / Ctrl K</kbd>
      </button>
      <nav
        id={mobile ? 'staff-mobile-navigation' : 'staff-desktop-navigation'}
        className="staff-navigation"
        aria-label={t('nav.label')}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a')) setDrawerOpen(false);
        }}
      >
        {!!pinned.length && <NavGroup title="Pinned" items={pinned} />}
        {menuOrder([
          'Operations',
          'Orders & payments',
          'Split Orders',
          'Executive Orders',
          'Transaction Centre',
          'Outlet stock',
          'Credentials',
          'My shift',
          'Shifts & team',
          'God View',
          'Tax & Compliance',
          'Promotion & Discount',
          'Support & AI',
          'Breakfast',
          'Accounting',
          'Finance & reports',
          'Team & service',
          'Product Catalogue',
          'Store & Inventory',
          'Management',
        ]).map((title) =>
          title === 'Executive Orders' ? (
            <ExecutiveLinks key={title} menu={executiveMenu} />
          ) : (
            <NavGroup
              key={title}
              title={title}
              items={items.filter((i) => sidebarGroup(i) === title)}
            />
          ),
        )}
      </nav>
      <div className="staff-sidebar__footer">
        {!pos && (
          <a
            className="staff-sidebar__security"
            href="/downloads/HotelQR-Staff-Pilot43-3.4.2.apk"
            download
            title="HotelQR Staff · Pilot 43 · 3.4.2"
          >
            <Download aria-hidden="true" />
            <span>Download Android app</span>
          </a>
        )}
        <Link
          to="/security"
          className="staff-sidebar__security"
          aria-label="My account security"
          title="My account security"
          onClick={() => setDrawerOpen(false)}
        >
          <ShieldCheck aria-hidden="true" />
          <span>My account security</span>
        </Link>
        <p>
          <span className="staff-sidebar__dot" aria-hidden="true" />
          {role}
        </p>
      </div>
    </>
  );
  const guide = (
    <PosGuide
      trigger={guideButton}
      pages={items.map((item) => item.to)}
      incoming={alerts.incoming.enabled}
    />
  );
  const searchPages = (
    <button
      className="staff-shell-search"
      aria-label="Search pages"
      aria-haspopup="dialog"
      onClick={() => {
        setPanel(null);
        setSearchOpen(true);
      }}
    >
      <Search aria-hidden="true" />
      <span>Search pages</span>
      <kbd>Ctrl K</kbd>
    </button>
  );
  const terminalMenu = pos && (
    <DesktopMenuBar
      layout={posHeaderLayout}
      items={items}
      guide={() => guideButton.current?.click()}
      search={() => setSearchOpen(true)}
      refresh={() => {
        void refresh();
      }}
      support={supportEnabled}
      attention={supportAttention.total}
      executive={executiveMenu}
    />
  );
  const refreshWorkspace = (
    <button
      className="staff-shell-icon staff-header-refresh"
      aria-label="Refresh workspace"
      title="Refresh workspace"
      disabled={refreshing || !online}
      onClick={() => void refresh()}
    >
      <RefreshCw className={refreshing ? 'is-spinning' : ''} aria-hidden="true" />
      {pos && <span>Refresh workspace</span>}
    </button>
  );
  const portal = !desk && !assistance && !pos?.practice && sharedPortal(user.roles, propertyId);
  if (portal && propertyId) {
    const sections = new Map<string, string>();
    const idFor = (path: string) =>
      path === '/' ? 'home' : path === '/my-access' ? 'access' : path.slice(1);
    const nav: Nav[] = items.map((item) => {
      const id = idFor(item.to);
      const section = sidebarGroup(item);
      sections.set(
        id,
        portal.role !== 'supervisor'
          ? section
          : id === 'hotel-operations'
            ? 'Duty'
            : ['security', 'notifications', 'access'].includes(id) || section === 'Account'
              ? 'My account'
              : section,
      );
      return [
        id,
        item.label,
        item.icon,
        id === 'staff-shifts' ? pendingShifts.data?.pending : undefined,
      ];
    });
    if (portal.role === 'supervisor') {
      const first = [
        'hotel-operations',
        'staff-shifts',
        'shift-reports',
        'my-shifts',
        'shift-handover',
      ];
      const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : 99);
      nav.sort((a, b) => rank(a[0]) - rank(b[0]));
      const home = nav.findIndex(([id]) => id === 'home');
      if (home >= 0 && nav.some(([id]) => id === 'hotel-operations')) nav.splice(home, 1);
      const split = nav.find(([id]) => id === 'split-orders');
      if (split) split[1] = 'Split review';
      const history = nav.find(([id]) => id === 'shift-reports');
      if (history)
        history[1] = user.grants?.some(
          (g) => g.propertyId === propertyId && g.tasks.includes('shifts.history'),
        )
          ? 'Team shift history'
          : 'My shift history';
    }
    const personal: Nav[] = [
      ['access', 'My access', ShieldCheck],
      ['security', 'My account security', KeyRound],
      ['notifications', 'Notifications', BellRing],
    ];
    for (const entry of personal)
      if (!sections.has(entry[0])) {
        nav.push(entry);
        sections.set(entry[0], 'My account');
      }
    const go = (id: string) => {
      const item = items.find((i) => idFor(i.to) === id);
      const to = item?.to ?? (id === 'access' ? '/my-access' : id === 'home' ? '/' : '/' + id);
      void navigatePortal({
        to,
        search: {
          propertyId: item?.propertyId ?? propertyId,
          ...(to === '/' ? { operations: 1 } : {}),
        } as never,
      });
    };
    return (
      <RoleFrame
        portal={portal}
        sections={sections}
        property={propertyId}
        hotel={propertyName}
        user={user}
        finance={portal.role !== 'stock_keeper'}
        page={idFor(pathname)}
        go={go}
        nav={nav}
        signOut={onSignOut}
        other={false}
        unread={alerts.unread}
        title={currentPage}
        tools={
          <div className="director-scope staff-role-scope">
            <ShieldCheck size={16} />
            <strong>
              {user.isTestAccount && 'LIVE TEST · '}
              {portal.label}
            </strong>
            <span>{visibleScope?.outletName || propertyName}</span>
            {canReview && !!pendingShifts.data?.pending && (
              <button onClick={() => go('staff-shifts')}>
                Shift extensions awaiting approval ({pendingShifts.data.pending})
              </button>
            )}
          </div>
        }
      >
        <McpDialog />
        <div className="director-content">{children}</div>
      </RoleFrame>
    );
  }
  return (
    <div
      className="staff-shell staff-shell--fixed"
      data-pos-header={pos ? posHeaderLayout : undefined}
      data-compact={compact}
      data-sidebar-collapsed={sidebarCollapsed}
    >
      <McpDialog />
      {!assistance && <SessionClock request={api} token={accessToken} clear={clearSession} />}
      <a href="#staff-page-content" className="staff-skip-link">
        Skip to page content
      </a>
      {sharedNavigation && (
        <>
          <aside id={sidebarId} className="staff-sidebar">
            {navigation()}
          </aside>
          <dialog
            className="staff-nav-drawer"
            ref={drawer}
            aria-label="Staff navigation"
            onCancel={() => setDrawerOpen(false)}
            onClose={() => setDrawerOpen(false)}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                const r = event.currentTarget.getBoundingClientRect();
                if (
                  event.clientX < r.left ||
                  event.clientX > r.right ||
                  event.clientY < r.top ||
                  event.clientY > r.bottom
                )
                  setDrawerOpen(false);
              }
            }}
          >
            {navigation(true)}
          </dialog>
        </>
      )}
      <section className="staff-content">
        <header className="staff-topbar">
          {posHeaderLayout === 'compact' && terminalMenu}
          {pos ? (
            <>
              {sharedNavigation && (
                <>
                  <button
                    className="staff-shell-icon staff-menu-toggle"
                    type="button"
                    aria-label="Menu"
                    ref={mobileTrigger}
                    aria-expanded={drawerOpen}
                    onClick={() => setDrawerOpen(true)}
                  >
                    <Menu />
                  </button>
                  <button
                    className="staff-shell-icon staff-sidebar-toggle"
                    type="button"
                    aria-label={sidebarLabel}
                    aria-expanded={!sidebarCollapsed}
                    aria-controls={sidebarId}
                    onClick={toggleSidebar}
                  >
                    {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                  </button>
                </>
              )}
              <TerminalInfo hotel={propertyName} />
            </>
          ) : (
            <div className="staff-topbar__leading">
              <Link
                className="staff-header-logo"
                to="/"
                aria-label={`${brand?.hotelName ?? propertyName} — staff overview`}
              >
                <HotelLogo hotelName={propertyName} surface={logoSurface} variant="logo" />
              </Link>
              <button
                type="button"
                className="staff-shell-icon staff-menu-toggle"
                ref={mobileTrigger}
                aria-label="Menu"
                aria-haspopup="dialog"
                aria-expanded={drawerOpen}
                aria-controls="staff-mobile-navigation"
                onClick={() => {
                  setPanel(null);
                  setDrawerOpen(true);
                }}
              >
                <Menu aria-hidden="true" />
              </button>
              <button
                type="button"
                className="staff-shell-icon staff-sidebar-toggle"
                aria-controls={sidebarId}
                aria-expanded={!sidebarCollapsed}
                aria-label={sidebarLabel}
                title={sidebarLabel}
                onClick={toggleSidebar}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen aria-hidden="true" />
                ) : (
                  <PanelLeftClose aria-hidden="true" />
                )}
              </button>
              <div className="staff-topbar__context">
                <strong className="portal-compact-page">{currentPage}</strong>
                <div className="staff-topbar__property">
                  <Building2 aria-hidden="true" />
                  <span title={propertyName}>{propertyName}</span>
                </div>
                <div className="staff-topbar__breadcrumb">
                  <span>{visibleScope?.outletName || 'Staff portal'}</span>
                  <ChevronRight aria-hidden="true" />
                  <strong>{currentPage}</strong>
                </div>
              </div>
            </div>
          )}
          {alerts.incoming.enabled && (
            <IncomingOrders
              key={'incoming:' + user.id + ':' + propertyId}
              incoming={alerts.incoming}
              sound={alerts.sound}
            />
          )}
          <div className="staff-topbar__actions">
            {!assistance && !pos?.practice && <MyAccessLink />}
            {!pos && guide}
            <DeskStyle user={user} property={propertyId} settings={deskPolicy} id={portalTheme} />
            {!pos && supportItems.length > 0 && (
              <Link
                className="staff-shell-icon support-launch"
                aria-label={
                  supportAttention.total
                    ? `Staff support, ${supportAttention.total} items need attention`
                    : 'Staff support'
                }
                title="Staff support"
                to={
                  supportAttention.waiting
                    ? '/support'
                    : supportAttention.reviews
                      ? '/support-requests'
                      : supportAttention.balances
                        ? '/support-reminders'
                        : support.data?.chat
                          ? '/support'
                          : '/support-requests'
                }
                search={{ propertyId }}
              >
                <MessageSquareText size={18} aria-hidden />
                <span>Staff support</span>
                {!!supportAttention.total && <b aria-hidden>{supportAttention.total}</b>}
              </Link>
            )}
            {!desk && !!propertyId && online && !pos?.practice && (
              <OwnerOrders
                key={'owner:' + user.id + ':' + propertyId}
                request={api}
                operator={user.id}
                propertyId={propertyId}
                save={pos ? (lines) => saveOwnerStatement(lines, user.id) : undefined}
              />
            )}
            {!desk && !!propertyId && online && !pos?.practice && (
              <Preparation
                playOnce={alerts.playOnce}
                key={'prep:' + user.id + ':' + propertyId}
                property={propertyId}
                user={user.id}
              />
            )}
            {pos && (
              <>
                <LockTerminal />
                <DesktopActions>
                  {guide}
                  <StaffSupport
                    key={user.id + propertyId}
                    property={propertyId}
                    user={user.id}
                    online={online}
                  />
                  <TerminalSettings user={user} />
                  {!pos.practice && <ProfileSettings name={user.name} />}

                  {searchPages}
                  {refreshWorkspace}
                  {canSee(user, '/reports') && (
                    <ReportInbox request={api} hrefBase="/reports" inline />
                  )}
                </DesktopActions>
              </>
            )}
            {!pos && canSee(user, '/reports') && <ReportInbox request={api} hrefBase="/reports" />}
            {connection && items.some((item) => item.to === '/assisted-orders') ? (
              <SyncCentre key={user.id} user={user} online={online} />
            ) : connection && !online ? (
              <ConnectionAlert connection={connection} />
            ) : (
              <span
                className={online ? 'staff-connection' : 'staff-connection is-offline'}
                aria-live="polite"
                aria-atomic="true"
                title={
                  online
                    ? 'Your device is online'
                    : 'Your device is offline; updates will resume when connected'
                }
              >
                {online ? <span aria-hidden="true" /> : <WifiOff aria-hidden="true" />}
                {online ? 'Online' : 'Offline'}
              </span>
            )}
            {!pos && searchPages}
            {!pos && refreshWorkspace}
            <button
              ref={notificationsTrigger}
              className="staff-shell-icon staff-notifications-trigger"
              aria-label={`Notifications${alerts.unread ? `, ${alerts.unread} unread` : ''}`}
              title="Notifications"
              aria-haspopup="dialog"
              aria-expanded={panel === 'notifications'}
              aria-controls={notificationsId}
              onClick={() =>
                setPanel((value) => (value === 'notifications' ? null : 'notifications'))
              }
            >
              <Bell aria-hidden="true" />
              {alerts.unread > 0 && (
                <span className="staff-notification-count" aria-hidden="true">
                  {alerts.unread > 99 ? '99+' : alerts.unread}
                </span>
              )}
            </button>
            <div className="staff-header-divider" />
            <button
              ref={profileTrigger}
              className="staff-profile-trigger"
              aria-label={`Open profile for ${name}`}
              aria-haspopup="dialog"
              aria-expanded={panel === 'profile'}
              aria-controls={profileId}
              onClick={() => setPanel((value) => (value === 'profile' ? null : 'profile'))}
            >
              <span className="staff-avatar" aria-hidden="true">
                {initials.toUpperCase()}
              </span>
              <span className="staff-profile-trigger__text">
                <strong>{name}</strong>
                <small>{role}</small>
              </span>
              <ChevronDown aria-hidden="true" />
            </button>
          </div>
          {panel && (
            <div
              ref={panelElement}
              id={panel === 'profile' ? profileId : notificationsId}
              role="dialog"
              aria-label={panel === 'profile' ? 'Your profile' : 'Notifications'}
              className={`staff-header-panel staff-header-panel--${panel}`}
            >
              <div className="staff-header-panel__heading">
                <div>
                  <h2>{panel === 'profile' ? 'Your profile' : 'Notifications'}</h2>
                  {panel === 'notifications' && <p>Current service alerts</p>}
                </div>
                <button
                  className="staff-shell-icon"
                  aria-label={panel === 'profile' ? 'Close profile' : 'Close notifications'}
                  onClick={closePanel}
                >
                  <X aria-hidden="true" />
                </button>
              </div>
              {panel === 'profile' ? (
                <>
                  <div className="staff-profile-identity">
                    <span className="staff-avatar" aria-hidden="true">
                      {initials.toUpperCase()}
                    </span>
                    <div>
                      <strong>{name}</strong>
                      <span>{user.email}</span>
                      <small>{role}</small>
                    </div>
                  </div>
                  {propertyId && !pos?.practice && (
                    <MyShifts property={propertyId} user={user.id} />
                  )}
                  {hotel && (
                    <details style={{ padding: '12px 18px', overflowWrap: 'anywhere' }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                        Hotel information
                      </summary>
                      <address
                        style={{ display: 'grid', gap: 6, fontStyle: 'normal', marginTop: 10 }}
                      >
                        <strong>{hotel.displayName}</strong>
                        {hotel.tagline && <span>{hotel.tagline}</span>}
                        {hotel.address && <span>{hotel.address}</span>}
                        {hotel.phone && <span>{hotel.phone}</span>}
                        {hotel.email && <span>{hotel.email}</span>}
                        {hotel.websiteUrl && <span>{hotel.websiteUrl}</span>}
                      </address>
                    </details>
                  )}
                  <div className="staff-profile-locale">
                    <StaffLocaleSelect />
                    {!pos && (
                      <label className="staff-locale-select">
                        {t('layout.label')}
                        <select
                          value={layout}
                          onChange={(event) => chooseLayout(event.target.value)}
                        >
                          <option value="auto">{t('layout.auto')}</option>
                          <option value="compact">{t('layout.compact')}</option>
                          <option value="full">{t('layout.full')}</option>
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="staff-profile-links">
                    {!pos && (
                      <a href="/downloads/HotelQR-Staff-Pilot43-3.4.2.apk" download>
                        <Download aria-hidden="true" />
                        <span>
                          Download Android app<small>HotelQR Staff · Pilot 43 · 3.4.2</small>
                        </span>
                        <ChevronRight aria-hidden="true" />
                      </a>
                    )}
                    {!pos && (
                      <a href={'/downloads/' + hotelSkuRelease.filename} download>
                        <Download aria-hidden="true" />
                        <span>
                          Hotel SKU<small>Barcode registration · Android</small>
                        </span>
                        <ChevronRight aria-hidden="true" />
                      </a>
                    )}
                    <Link to="/security" onClick={() => setPanel(null)}>
                      <ShieldCheck aria-hidden="true" />
                      <span>
                        My account security<small>Password, passkeys, PIN & sessions</small>
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </Link>
                    {owner && adminOrigin && (
                      <a href={adminOrigin}>
                        <ExternalLink aria-hidden="true" />
                        <span>
                          Open QR Admin<small>Hotel settings, staff & access</small>
                        </span>
                        <ChevronRight aria-hidden="true" />
                      </a>
                    )}
                    {owner && capabilities.isError && (
                      <p role="status">
                        QR Admin link is unavailable.{' '}
                        <button onClick={() => void capabilities.refetch()}>Retry</button>
                      </p>
                    )}
                  </div>
                  {pos && (
                    <button className="staff-profile-signout" onClick={() => void pos?.lock()}>
                      Switch operator · F12
                    </button>
                  )}
                  <button
                    type="button"
                    className="staff-profile-signout"
                    onClick={() => void onSignOut()}
                  >
                    <LogOut aria-hidden="true" />
                    {t('account.signOut')}
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/notifications"
                    search={{ propertyId }}
                    className="ops-button"
                    onClick={() => setPanel(null)}
                  >
                    Notification history
                  </Link>
                  {alerts.canHearOrders && (
                    <div className="staff-alert-toolbar">
                      {alerts.sound.preferred && (
                        <span role="status">
                          {alerts.sound.enabled
                            ? 'New order sound enabled'
                            : 'New order sound enabled · Click or tap the page to activate audio.'}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-pressed={alerts.sound.preferred}
                        onClick={() => void alerts.sound.toggle()}
                      >
                        {alerts.sound.preferred ? 'Mute new order sound' : 'Enable new order sound'}
                      </button>
                      {alerts.sound.preferred && <TonePicker sound={alerts.sound} />}
                      {alerts.sound.failed && (
                        <small role="status">
                          Sound could not start. Check this browser’s audio settings and try again.
                        </small>
                      )}
                    </div>
                  )}
                  {stockAlerts.isSuccess &&
                    stockAlerts.data > 0 &&
                    panel === 'notifications' &&
                    sku.data?.some((p) => p.id === propertyId && p.inventory) && (
                      <Link
                        to="/management/inventory"
                        className="staff-alert-notice"
                        onClick={() => {
                          sessionStorage.setItem('stock-property', propertyId);
                          setPanel(null);
                        }}
                      >
                        Store &amp; Inventory · {stockAlerts.data} stock alerts and overdue
                        documents
                      </Link>
                    )}
                  {alerts.localOnly && (
                    <p className="staff-alert-notice" role="status">
                      Read status is saved on this computer. Sync will retry automatically.
                    </p>
                  )}
                  <div className="staff-alert-toolbar">
                    <span>{alerts.unread} unread</span>
                    <button
                      disabled={!alerts.unread}
                      onClick={() => alerts.markRead(alerts.alerts.map((a) => a.id))}
                    >
                      Mark all as read
                    </button>
                    <button
                      className="staff-shell-icon"
                      aria-label="Refresh notifications"
                      disabled={alerts.isFetching || !online}
                      onClick={() => {
                        void alerts.refresh();
                        void outlets.refetch();
                      }}
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={alerts.isFetching ? 'is-spinning' : ''}
                      />
                    </button>
                  </div>
                  {!online && (
                    <p className="staff-alert-notice" role="status">
                      Offline. Showing the last available updates.
                    </p>
                  )}
                  {(alerts.isError || outlets.isError) && (
                    <p className="staff-alert-notice" role="status">
                      Some updates are unavailable.{' '}
                      <button
                        onClick={() => {
                          void alerts.refresh();
                          void outlets.refetch();
                        }}
                      >
                        Retry updates
                      </button>
                    </p>
                  )}
                  {(alerts.isLoading || outlets.isPending) && !alerts.alerts.length ? (
                    <LoadingSkeleton label="Checking service updates…" />
                  ) : !alerts.alerts.length && !alerts.isError && !outlets.isError ? (
                    <div className="staff-alert-empty">
                      <CircleCheck aria-hidden="true" />
                      <strong>No current service alerts</strong>
                      <p>Updates from your assigned workspace appear here.</p>
                    </div>
                  ) : (
                    <ul className="staff-alert-list">
                      {alerts.alerts.map((alert) => (
                        <li key={alert.id}>
                          <Link
                            to={alert.to}
                            search={
                              alert.outletId && alert.to !== '/'
                                ? { outletId: alert.outletId }
                                : undefined
                            }
                            className={alerts.isRead(alert.id) ? 'is-read' : ''}
                            onClick={() => {
                              alerts.markRead([alert.id]);
                              setPanel(null);
                            }}
                          >
                            <span
                              className={`staff-alert-symbol staff-alert-symbol--${alert.priority}`}
                            >
                              {alert.priority === 'urgent' ? (
                                <CircleAlert aria-hidden="true" />
                              ) : alert.priority === 'ready' ? (
                                <CircleCheck aria-hidden="true" />
                              ) : (
                                <Building2 aria-hidden="true" />
                              )}
                            </span>
                            <span>
                              <strong>{alert.title}</strong>
                              <small>{alert.detail}</small>
                            </span>
                            {!alerts.isRead(alert.id) && (
                              <span className="staff-alert-unread" aria-label="Unread" />
                            )}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  <footer className="staff-alert-footer">
                    {alerts.updatedAt
                      ? `Updated ${new Date(alerts.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · `
                      : ''}
                    Refreshes every 30 seconds
                  </footer>
                </>
              )}
            </div>
          )}
        </header>
        {posHeaderLayout !== 'compact' && terminalMenu}
        {pos &&
          !pos.practice &&
          !assistance &&
          propertyId &&
          !user.roles.some((r) => r.role === 'cashier') && (
            <ShiftDuty
              key={user.id + propertyId}
              propertyId={propertyId}
              userId={user.id}
              online={online}
            />
          )}
        <div
          data-workspace={pathname}
          className="staff-route-content"
          id="staff-page-content"
          tabIndex={-1}
        >
          {canReview && !!pendingShifts.data?.pending && (
            <div className="pos-duty-notice" role="alert">
              <a href={'/staff-shifts?propertyId=' + propertyId + '&requests=1'}>
                Shift extensions awaiting approval ({pendingShifts.data.pending})
              </a>
            </div>
          )}
          <StaffAppearanceSync override={portalTheme} />
          {children}
        </div>
      </section>
      {pos && (
        <TerminalDock
          items={items}
          openGuide={() => guideButton.current?.click()}
          key={user.id + propertyId}
          user={user}
          propertyId={propertyId}
        />
      )}
      {inApp() && (
        <MobileDock
          user={user}
          path={pathname}
          openAlerts={() => setPanel('notifications')}
          openMenu={() => setDrawerOpen(true)}
        />
      )}
      {!assistance && ownerAt(user, breakfastHotel) && (
        <PageAccessMenu
          key={pathname + ':' + breakfastHotel}
          user={user.id}
          path={pathname}
          property={breakfastHotel}
          hotel={properties.data?.find((p) => p.id === breakfastHotel)?.name ?? propertyName}
          adminOrigin={adminOrigin}
        />
      )}
      <PageSearch
        pins={pins}
        togglePin={togglePin}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        items={items}
      />
    </div>
  );
}
function NavGroup({ title, items }: { title: string; items: StaffNavItem[] }) {
  if (!items.length) return null;
  return (
    <section className="staff-nav-group staff-nav-group--fixed" aria-label={title}>
      <h2 className="staff-nav-title">{title}</h2>
      <div>
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            search={item.propertyId ? { propertyId: item.propertyId } : undefined}
            aria-label={item.label}
            title={item.label}
            activeOptions={{ exact: true }}
            activeProps={{ 'aria-current': 'page' }}
          >
            <item.icon aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
function readPins(key: string): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(data)) return data.filter((x: unknown) => typeof x === 'string').slice(0, 5);
  } catch {
    /* Ignore unavailable browser storage. */
  }
  return [];
}
function PageSearch({
  open,
  onClose,
  items,
  pins,
  togglePin,
}: {
  pins: string[];
  togglePin: (path: string) => void;
  open: boolean;
  onClose: () => void;
  items: StaffNavItem[];
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [search, setSearch] = useState('');
  const filtered = items.filter((item) =>
    `${item.label} ${item.description} ${sidebarGroup(item)}`
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      setSearch('');
      el.showModal();
      const overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        el.close();
        document.body.style.overflow = overflow;
      };
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="staff-page-search"
      aria-label="Search pages"
      onCancel={onClose}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const r = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < r.left ||
            event.clientX > r.right ||
            event.clientY < r.top ||
            event.clientY > r.bottom
          )
            onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('a')];
          const index = links.indexOf(document.activeElement as HTMLAnchorElement);
          links[
            index < 0
              ? event.key === 'ArrowDown'
                ? 0
                : links.length - 1
              : (index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length
          ]?.focus();
        }
      }}
    >
      <div className="staff-page-search__input">
        <Search aria-hidden="true" />
        <input
          aria-label="Find a page"
          type="search"
          placeholder="Where would you like to go?"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              ref.current?.querySelector<HTMLAnchorElement>('a')?.click();
            }
          }}
          autoFocus
        />
        <button className="staff-shell-icon" aria-label="Close page search" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="portal-pin-hint">
        <Pin size={14} aria-hidden /> Pin up to five pages to the sidebar for this hotel.
      </div>
      <div className="staff-page-search__results">
        {filtered.length ? (
          <ul>
            {filtered.map((item) => (
              <li className="portal-result" key={item.to}>
                <Link
                  to={item.to}
                  search={item.propertyId ? { propertyId: item.propertyId } : undefined}
                  onClick={onClose}
                >
                  <item.icon aria-hidden="true" />
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                  <span className="staff-search-group">{sidebarGroup(item)}</span>
                </Link>
                <button
                  type="button"
                  aria-pressed={pins.includes(item.to)}
                  aria-label={(pins.includes(item.to) ? 'Unpin ' : 'Pin ') + item.label}
                  title={pins.includes(item.to) ? 'Unpin from sidebar' : 'Pin to sidebar'}
                  onClick={() => togglePin(item.to)}
                >
                  <Pin size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">No pages match “{search}”. Try another name.</p>
        )}
      </div>
      <footer>
        Search the pages available to your role.
        <span>↑ ↓ to move · Enter to open · Esc to close</span>
      </footer>
    </dialog>
  );
}

function StockWarning({ propertyId, userId }: { propertyId: string; userId: string }) {
  const alerts = useQuery({
    queryKey: ['stock-alerts', propertyId, userId],
    queryFn: () =>
      api<{ id: string; product: string; location: string; available: number; minimum: number }[]>(
        '/api/v1/staff/sku/' + propertyId + '/stock-alerts',
      ),
    refetchInterval: 30000,
    retry: false,
  });
  if (!alerts.data?.length) return null;
  return (
    <details
      style={{
        position: 'fixed',
        right: 16,
        bottom: 78,
        zIndex: 50,
        background: '#fff4d6',
        color: '#532900',
        border: '1px solid #a85b18',
        borderRadius: 10,
        padding: 10,
        maxWidth: '90vw',
        maxHeight: '45vh',
        overflow: 'auto',
      }}
    >
      <summary style={{ cursor: 'pointer' }}>
        <strong role="status">Low stock ({alerts.data.length})</strong>
      </summary>
      {alerts.data.map((row) => (
        <div key={row.id}>
          {row.location} · {row.product} — {row.available} left (minimum {row.minimum})
        </div>
      ))}
    </details>
  );
}
