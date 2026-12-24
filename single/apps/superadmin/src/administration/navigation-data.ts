import {
  Download,
  PackageCheck,
  CalendarClock,
  History,
  ShieldCheck as Certificate,
} from 'lucide-react';
import { Receipt, ChefHat, Truck, Boxes } from 'lucide-react';
import {
  Activity,
  Smartphone,
  MonitorCog,
  Clock3,
  Workflow,
  Archive,
  BadgeCheck,
  BookOpen,
  Building2,
  BriefcaseBusiness,
  CircleDollarSign,
  CreditCard,
  FileClock,
  FileText,
  Fingerprint,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Mail,
  MessageSquare,
  Webhook,
  Bell,
  Palette,
  Printer,
  QrCode,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wallet,
  Wheat,
  type LucideIcon,
} from 'lucide-react';

export const adminPages = {
  'software/signing': 'Certificates & Signing',
  'software/backups': 'Backup Settings',
  'software/resources': 'Server Resources',
  'software/history': 'Update History',
  'software/policy': 'Update Policies',
  'software/releases': 'Release Management',
  'software/updates': 'Software Updates',
  'software/mobile': 'Mobile Updates',
  'software/hotel-view': 'Hotel View',
  'software/hotel-sku': 'Hotel SKU',
  'reports/library': 'Report Library',
  'reports/schedules': 'Report Schedules',
  'reports/recipients': 'Report Recipients',
  'reports/deliveries': 'Delivery History',
  'notifications/channels': 'Notification Channels',
  'notifications/email': 'Email Settings',
  'notifications/sms': 'SMS Settings',
  'notifications/webhooks': 'Webhook Settings',
  'notifications/templates': 'Message Templates',
  'notifications/rules': 'Event Rules',
  'notifications/history': 'Delivery History',
  'settings/staff-signin': 'Staff Sign-in',
  'settings/order-routing': 'Split Orders',
  'settings/promotions': 'Promotions',
  'settings/transactions': 'Transaction Privileges',
  'settings/breakfast': 'Breakfast Management',
  'settings/hotel-information': 'Hotel Information',
  'settings/general': 'General Settings',
  'settings/brand': 'Logos & Brand Kit',
  'settings/currencies': 'Currency Settings',
  'settings/allergens': 'Allergen Policy',
  'settings/retention': 'Data Retention',
  'printing/receipts': 'Receipt Templates',
  'printing/stations': 'Kitchen & Bar Templates',
  'printing/delivery': 'Delivery Templates',
  'printing/cashier': 'Cashier Templates',
  'printing/financial': 'Financial Templates',
  'printing/inventory': 'Inventory Templates',
  'printing/automatic': 'Automatic Printing',
  'printing/history': 'Print History',
  'printing/designer': 'Template Designer',
  'settings/printers': 'Printer Management',
  'settings/receipts': 'Receipt Printing',
  'settings/appearance': 'Portal Appearance',
  'settings/guest-ordering': 'Guest Ordering',
  'settings/qr-designs': 'QR Code Printing',
  'settings/guest-information': 'Guest Information Cards',
  'payments/moniepoint': 'Moniepoint',
  'payments/providers': 'Payment Providers',
  'payments/vat-service-charges': 'VAT & Service Charges',
  'payments/business-days': 'Business days',
  'payments/firs': 'FIRS eInvoicing',
  'payments/room-charges': 'Room Charges & PMS',
  'access/timeouts': 'Session & Link Timeouts',
  'access/mobile': 'Staff Mobile',
  'access/terminals': 'POS Terminals',
  'access/staff-mcp': 'Staff Operations MCP',
  'access/groups': 'Staff Access Groups',
  'access/security': 'Account Security',
  'access/staff': 'Staff Management',
  'access/shifts': 'Shift Management',
  'access/departments': 'Departments',
  'access/job-titles': 'Job Titles',
  'access/cards': 'Badge & PIN · ID Cards',
  'access/sso': 'Corporate SSO',
  'access/audit': 'Audit History',
  'access/privacy': 'Privacy & Data Requests',
} as const;

export type OwnerSection =
  | keyof typeof adminPages
  | 'overview'
  | 'operations'
  | 'team'
  | 'finance'
  | 'configuration'
  | 'audit';
export interface OwnerNavItem {
  section: OwnerSection;
  label: string;
  icon: LucideIcon;
  keywords: string;
}
export const workspaceItems: OwnerNavItem[] = [
  {
    section: 'overview',
    label: 'Command overview',
    icon: LayoutDashboard,
    keywords: 'dashboard home',
  },
  {
    section: 'operations',
    label: 'Live operations',
    icon: Activity,
    keywords: 'orders service outlets',
  },
  { section: 'finance', label: 'Finance', icon: Wallet, keywords: 'revenue transactions money' },
  {
    section: 'access/staff',
    label: 'Staff Management',
    icon: Users,
    keywords: 'people directory employees invitations roles',
  },
  {
    section: 'access/terminals',
    label: adminPages['access/terminals'],
    icon: MonitorCog,
    keywords:
      'desktop tills Windows POS printer devices approval approve register cashier computer',
  },
  {
    section: 'access/mobile',
    label: adminPages['access/mobile'],
    icon: Smartphone,
    keywords: 'devices phones tablets android ios sessions revoke push mobile',
  },
  {
    section: 'configuration',
    label: 'Hotel configuration',
    icon: Building2,
    keywords: 'property setup',
  },
  {
    section: 'settings/qr-designs',
    label: 'QR Code Printing',
    icon: QrCode,
    keywords: 'QR Card Designs printing artwork templates paper room table scan',
  },
  {
    section: 'settings/guest-information',
    label: adminPages['settings/guest-information'],
    icon: BookOpen,
    keywords: 'printing hotel room directory extensions WhatsApp notices fee sticker design',
  },
];
const icons: Record<keyof typeof adminPages, LucideIcon> = {
  'reports/library': FileText,
  'reports/schedules': FileClock,
  'reports/deliveries': Archive,
  'reports/recipients': Users,
  'notifications/channels': Bell,
  'notifications/email': Mail,
  'notifications/sms': MessageSquare,
  'notifications/webhooks': Webhook,
  'notifications/templates': FileText,
  'notifications/rules': SlidersHorizontal,
  'notifications/history': FileClock,
  'settings/staff-signin': CreditCard,
  'settings/order-routing': CreditCard,
  'settings/promotions': CreditCard,
  'settings/transactions': CreditCard,
  'settings/breakfast': Building2,
  'settings/hotel-information': Building2,
  'settings/general': SlidersHorizontal,
  'settings/brand': Palette,
  'settings/currencies': CircleDollarSign,
  'settings/allergens': Wheat,
  'settings/retention': Archive,
  'printing/receipts': Receipt,
  'printing/stations': ChefHat,
  'printing/delivery': Truck,
  'printing/cashier': Wallet,
  'printing/financial': CircleDollarSign,
  'printing/inventory': Boxes,
  'printing/automatic': Workflow,
  'printing/history': FileClock,
  'printing/designer': SlidersHorizontal,
  'settings/printers': Printer,
  'settings/receipts': FileText,
  'settings/appearance': Sparkles,
  'settings/guest-ordering': BookOpen,
  'settings/qr-designs': QrCode,
  'settings/guest-information': BookOpen,
  'payments/moniepoint': CreditCard,
  'payments/providers': CreditCard,
  'payments/vat-service-charges': CircleDollarSign,
  'payments/business-days': CircleDollarSign,
  'payments/firs': FileText,
  'payments/room-charges': MapPin,
  'access/timeouts': Clock3,
  'access/mobile': Smartphone,
  'software/hotel-view': Smartphone,
  'software/hotel-sku': Smartphone,
  'software/updates': Download,
  'software/mobile': Smartphone,
  'software/releases': PackageCheck,
  'software/policy': CalendarClock,
  'software/history': History,
  'software/signing': Certificate,
  'software/backups': Archive,
  'software/resources': Activity,
  'access/terminals': MonitorCog,
  'access/staff-mcp': Workflow,
  'access/groups': Users,
  'access/security': ShieldCheck,
  'access/staff': Users,
  'access/shifts': CalendarClock,
  'access/departments': Building2,
  'access/job-titles': BriefcaseBusiness,
  'access/cards': BadgeCheck,
  'access/sso': KeyRound,
  'access/audit': FileClock,
  'access/privacy': Fingerprint,
};
const keywords: Partial<Record<keyof typeof adminPages, string>> = {
  'notifications/templates': 'message text variables locale publish email SMS push',
  'notifications/rules': 'event channel routing recipients consent alerts',
  'notifications/history': 'unified message delivery attempts retry provider email SMS push',
  'notifications/email': 'SMTP Resend Brevo mail sender provider notification delivery channel',
  'reports/recipients': 'report access grants verification recipients storage',
  'settings/staff-signin': 'login phone email password authentication',
  'settings/order-routing': 'kitchen route bar tickets food drinks',
  'settings/promotions': 'campaign promotion discount sale coupon promo code',
  'settings/transactions': 'cashier void refund cancel comp payments privileges approve',
  'settings/breakfast': 'breakfast meal kitchen extras delegates delivery runner',
  'settings/hotel-information':
    'profile business contact address website email phone name tagline registration TIN supplier invoice identity',
  'settings/brand': 'logo identity colours colors branding',
  'settings/receipts': 'receipt designs POS thermal printer paper 58 76 80 A4 A5 letter print',
  'settings/currencies': 'exchange rates NGN USD EUR GBP',
  'settings/appearance': 'theme dashboard design authentication',
  'settings/guest-ordering': 'menu customer design',
  'payments/moniepoint': 'manual terminal transfers reconciliation',
  'payments/providers': 'paystack flutterwave stripe gateway',
  'payments/vat-service-charges': 'VAT tax percentage fee outlet rate fixed special',
  'payments/business-days': 'cashier automatic schedule outlet float',
  'payments/firs': 'tax invoices e-invoicing',
  'payments/room-charges': 'reservation opera pms',
  'access/mobile': 'devices phones tablets android ios sessions revoke push mobile',
  'software/hotel-view': 'owner executive reporting android download devices alert rules approvals',
  'software/hotel-sku':
    'android apk download app install barcode scanner phone checksum approval devices sessions',
  'access/timeouts':
    'staff login idle logout session duration invitation email expiry password reset MFA',
  'access/staff-mcp':
    'model context protocol integration tools specification roadmap operations approval',
  'access/shifts':
    'shift management rota staff roster times schedule templates outlets individual overrides',
  'access/departments': 'staff department directory profile invitation',
  'access/job-titles': 'staff employment job title position profile invitation',
  'software/resources': 'disk usage memory cpu ram storage monitoring alerts cleanup schedule',
  'software/backups':
    'storage box object s3 backup signing keys google drive onedrive dropbox ftp schedule',
  'access/groups': 'roles permissions access groups matrix comparison responsibilities',
  'access/cards': 'badge PIN staff employee ID card issuance',
  'access/sso': 'Microsoft Entra Google Workspace Okta sign in',
  'access/privacy': 'data requests GDPR',
};
export const navigationGroups = [
  { id: 'software', label: 'Software & Devices', icon: MonitorCog },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'notifications', label: 'Notification Settings', icon: Bell },
  { id: 'printing', label: 'Print & Document Management', icon: Printer },
  { id: 'settings', label: 'Settings', icon: Settings2 },
  { id: 'payments', label: 'Payment Settings', icon: CreditCard },
  { id: 'access', label: 'Access & Audit', icon: ShieldCheck },
].map((group) => ({
  ...group,
  items: Object.entries(adminPages)
    .filter(
      ([section]) =>
        (['settings/printers', 'settings/receipts'].includes(section)
          ? group.id === 'printing'
          : section.startsWith(`${group.id}/`)) &&
        !workspaceItems.some((item) => item.section === section),
    )
    .map(([section, label]) => ({
      section: section as keyof typeof adminPages,
      label,
      icon: icons[section as keyof typeof adminPages],
      keywords: keywords[section as keyof typeof adminPages] ?? '',
    })),
}));

export function matchesNavigation(item: OwnerNavItem, query: string) {
  const text =
    `${item.label} ${item.section.replace('/', ' ')} ${item.keywords}`.toLocaleLowerCase();
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
