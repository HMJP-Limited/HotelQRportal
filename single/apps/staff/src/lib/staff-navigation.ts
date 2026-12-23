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
  | '/summary'
  | '/my-orders'
  | '/split-orders'
  | '/breakfast'
  | '/breakfast-receipts'
  | '/management/brand'
  | '/management/catalogue/sku'
  | '/management/hotel-controls'
  | '/management/inventory';
export interface StaffNavItem {
  to: StaffPage;
  propertyId?: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: StaffPortalPage['group'];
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
  if (hasSkuAccess)
    items.push({
      to: '/management/catalogue/sku',
      label: 'SKU & Barcodes',
      description: 'Register product codes, review assignments and print barcode labels',
      group: 'Product Catalogue',
      icon: Barcode,
    });
  if (inventory)
    items.push({
      to: '/management/inventory',
      label: 'Store & Inventory',
      description: 'Stock cards, transfers, purchases, counts and production',
      icon: Store,
      group: 'Management',
    });
  return items;
}
export function staffRoleLabel(user: StaffIdentity) {
  if (isHotelOwner(user)) return 'Hotel administrator';
  // Keep the existing display precedence when a person holds several roles.
  for (const role of [
    'property_admin',
    'manager',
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
