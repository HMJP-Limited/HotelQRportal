import { teamPages } from './team-pages.js';
import { storePages, type StorePage } from './store-pages.js';
import { canSee } from './portal-policy.js';
import {
  Barcode,
  LayoutDashboard,
  NotebookTabs,
  FileBarChart2,
  CookingPot,
  BellRing,
  ClipboardList,
  Wallet,
  Store,
  MapPin,
  UtensilsCrossed,
  BookOpen,
  Settings2,
  QrCode,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { StaffIdentity } from './auth.js';

import {
  STAFF_PORTAL_PAGES,
  STAFF_ACCESS_GROUPS,
  isStaffHotelOwner,
  hasStaffAccessRole,
  type StaffPortalPage,
} from '@hotelqr/contracts';

export type StaffPage =
  | StaffPortalPage['to']
  | '/hotel-operations'
  | '/stores'
  | '/accounts'
  | '/duty-stock'
  | '/credentials'
  | '/support'
  | '/support-requests'
  | '/support-reminders'
  | '/transactions'
  | '/staff-shifts'
  | '/my-balances'
  | '/payment-verification'
  | '/balance-ranking'
  | '/sales-ranking'
  | '/shift-reports'
  | '/god-view'
  | '/outlet-comparison'
  | '/performance-targets'
  | '/team'
  | '/tax-compliance'
  | '/promotions'
  | '/order-discounts'
  | '/summary'
  | '/my-orders'
  | '/sales-archive'
  | import('./split-pages.js').SplitPagePath
  | '/breakfast'
  | '/breakfast-receipts'
  | '/management/brand'
  | '/management/catalogue/sku'
  | '/reception'
  | '/reception-folios'
  | '/management/hotel-controls'
  | '/guides'
  | '/people'
  | StorePage['to']
  | (typeof teamPages)[number]['to'];
export interface StaffNavItem {
  to: StaffPage;
  propertyId?: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group:
    | StaffPortalPage['group']
    | 'Store & Inventory'
    | 'Credentials'
    | 'Outlet stock'
    | 'Accounting'
    | 'Team & service'
    | 'Split Orders'
    | 'Support & AI'
    | 'Transaction Centre'
    | 'Shifts & team'
    | 'God View'
    | 'Tax & Compliance'
    | 'Promotion & Discount';
}
// Sidebar headings are independent from the operating roles used by the mobile dock and Overview.
export function sidebarGroup({ to, group }: StaffNavItem) {
  if (['/my-shifts', '/my-balances', '/shift-handover'].includes(to)) return 'My shift';
  if (to === '/breakfast' || to === '/breakfast-receipts') return 'Breakfast';
  if (to === '/finance' || to === '/reports' || to === '/summary') return 'Finance & reports';
  if (to.startsWith('/assisted-orders') || to === '/all-orders' || to === '/my-orders')
    return 'Orders & payments';
  return group;
}
export const isHotelOwner = isStaffHotelOwner;
export const hasStaffRole = hasStaffAccessRole;
const icons: Record<StaffPortalPage['icon'], LucideIcon> = {
  overview: LayoutDashboard,
  checks: NotebookTabs,
  reports: FileBarChart2,
  kitchen: CookingPot,
  runner: BellRing,
  manager: ClipboardList,
  finance: Wallet,
  outlets: Store,
  destinations: MapPin,
  products: UtensilsCrossed,
  menu: BookOpen,
  setup: Settings2,
  qr: QrCode,
  security: ShieldCheck,
};
export function staffNavigation(
  user: StaffIdentity,
  hasSkuAccess = false,
  inventory = false,
): StaffNavItem[] {
  const items: StaffNavItem[] = STAFF_PORTAL_PAGES.filter((page) => canSee(user, page.to)).map(
    (page) => ({
      to: page.to,
      label: page.label,
      description: page.description,
      group: page.group,
      icon: icons[page.icon],
    }),
  );
  if (canSee(user, '/reception'))
    items.push({
      to: '/reception',
      group: 'Operations',
      label: 'Reception',
      description: 'Booking diary, rooms and current shift',
      icon: NotebookTabs,
    });
  if (canSee(user, '/reception-folios'))
    items.push({
      to: '/reception-folios',
      group: 'Operations',
      label: 'Reception folios',
      description: 'Current stays, room charges and guest statements',
      icon: NotebookTabs,
    });
  if (hasSkuAccess)
    items.push({
      to: '/management/catalogue/sku',
      label: 'SKU & Barcodes',
      description: 'Register product codes, review assignments and print barcode labels',
      group: 'Product Catalogue',
      icon: Barcode,
    });
  if (inventory) for (const page of storePages) items.push({ ...page, group: 'Store & Inventory' });
  for (const page of teamPages)
    if (canSee(user, page.to)) items.push({ ...page, group: 'Team & service' });
  return items;
}
export function staffRoleLabel(user: StaffIdentity) {
  if (isHotelOwner(user)) return 'Super Admin';
  // Keep the existing display precedence when a person holds several roles.
  for (const role of [
    'ceo',
    'hotel_manager',
    'supervisor',
    'security',
    'stock_keeper',
    'property_admin',
    'kitchen',
    'bar',
    'runner',
    'waiter',
    'front_desk',
    'accountant',
    'cashier',
  ])
    if (user.roles.some((r) => r.role === role))
      return STAFF_ACCESS_GROUPS.find((group) => group.role === role)!.label;
  return 'Staff member';
}
