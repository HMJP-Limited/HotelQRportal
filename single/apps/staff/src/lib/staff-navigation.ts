import {
  LayoutDashboard,
  CookingPot,
  BellRing,
  ClipboardList,
  Wallet,
  Store,
  MapPin,
  UtensilsCrossed,
  BookOpen,
  Settings2,
  Palette,
  QrCode,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { StaffIdentity } from './auth.js';

export type StaffPage =
  | '/'
  | '/kds'
  | '/runner'
  | '/manager'
  | '/finance'
  | '/management/outlets'
  | '/management/destinations'
  | '/management/dishes'
  | '/management/catalogue/red'
  | '/management/catalogue/blue'
  | '/management/catalogue/other'
  | '/management/outlet-menu'
  | '/restaurant'
  | '/management/qr-cards'
  | '/management/brand'
  | '/security';
export interface StaffNavItem {
  to: StaffPage;
  label: string;
  description: string;
  icon: LucideIcon;
  group: 'Operations' | 'Management' | 'Product Catalogue' | 'Account';
}
export const isHotelOwner = (user: StaffIdentity) =>
  user.roles.some((r) => r.role === 'group_admin' && !r.outletId);
export const hasStaffRole = (user: StaffIdentity, ...roles: string[]) =>
  isHotelOwner(user) || user.roles.some((r) => roles.includes(r.role));
export function staffNavigation(user: StaffIdentity): StaffNavItem[] {
  const items: StaffNavItem[] = [
    {
      to: '/',
      label: 'Overview',
      description: 'Service activity and your workspace',
      icon: LayoutDashboard,
      group: 'Operations',
    },
  ];
  if (hasStaffRole(user, 'kitchen', 'bar', 'manager', 'property_admin'))
    items.push({
      to: '/kds',
      label: 'Kitchen',
      description: 'Tickets, preparation and availability',
      icon: CookingPot,
      group: 'Operations',
    });
  if (hasStaffRole(user, 'runner', 'waiter', 'manager'))
    items.push({
      to: '/runner',
      label: 'Runner',
      description: 'Ready orders and deliveries',
      icon: BellRing,
      group: 'Operations',
    });
  if (hasStaffRole(user, 'manager', 'property_admin'))
    items.push(
      {
        to: '/manager',
        label: 'Manager',
        description: 'Live service, actions and shifts',
        icon: ClipboardList,
        group: 'Operations',
      },
      {
        to: '/finance',
        label: 'Finance',
        description: 'Expenses, budgets and business days',
        icon: Wallet,
        group: 'Operations',
      },
    );
  if (hasStaffRole(user, 'property_admin'))
    items.push(
      {
        to: '/management/outlets',
        label: 'Outlet Management',
        description: 'Manage service outlets',
        icon: Store,
        group: 'Management',
      },
      {
        to: '/management/destinations',
        label: 'Destinations',
        description: 'Rooms, tables and directions',
        icon: MapPin,
        group: 'Management',
      },
      {
        to: '/management/dishes',
        label: 'All Products',
        description: 'Every product, image and stock setting',
        icon: UtensilsCrossed,
        group: 'Product Catalogue',
      },
      {
        to: '/management/catalogue/red',
        label: 'Red Menu',
        description: 'Red Menu products, prices and stock',
        icon: BookOpen,
        group: 'Product Catalogue',
      },
      {
        to: '/management/catalogue/blue',
        label: 'Blue Menu',
        description: 'Blue Menu products, prices and stock',
        icon: BookOpen,
        group: 'Product Catalogue',
      },
      {
        to: '/management/catalogue/other',
        label: 'Other Products',
        description: 'Products outside the imported menus',
        icon: UtensilsCrossed,
        group: 'Product Catalogue',
      },
      {
        to: '/management/outlet-menu',
        label: 'Outlet Menus',
        description: 'Outlet prices and availability',
        icon: BookOpen,
        group: 'Management',
      },
      {
        to: '/restaurant',
        label: 'Restaurant setup',
        description: 'Service and restaurant configuration',
        icon: Settings2,
        group: 'Management',
      },
      {
        to: '/management/qr-cards',
        label: 'Print QR Cards',
        description: 'Create and export guest QR cards',
        icon: QrCode,
        group: 'Management',
      },
      {
        to: '/management/brand',
        label: 'Brand Settings',
        description: 'Hotel logos, colours and branding kit',
        icon: Palette,
        group: 'Management',
      },
    );
  items.push({
    to: '/security',
    label: 'My account security',
    description: 'Password, passkeys, PIN and sessions',
    icon: ShieldCheck,
    group: 'Account',
  });
  return items;
}
export function staffRoleLabel(user: StaffIdentity) {
  if (isHotelOwner(user)) return 'Hotel administrator';
  const roles: Record<string, string> = {
    property_admin: 'Property administrator',
    manager: 'Shift manager',
    kitchen: 'Kitchen team',
    bar: 'Bar team',
    runner: 'Service runner',
    waiter: 'Service team',
    front_desk: 'Front desk',
  };
  for (const role of Object.keys(roles))
    if (user.roles.some((r) => r.role === role)) return roles[role]!;
  return 'Staff member';
}
