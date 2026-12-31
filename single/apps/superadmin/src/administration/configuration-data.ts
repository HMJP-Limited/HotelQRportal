import {
  BookOpen,
  BrainCircuit,
  Building2,
  LayoutTemplate,
  MapPin,
  MonitorCog,
  Palette,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Utensils,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  adminPages,
  navigationGroups,
  workspaceItems,
  type OwnerSection,
} from './navigation-data.js';

export interface ConfigurationFeature {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  keywords: string;
  scope: 'Property' | 'Hotel-wide' | 'Your account' | 'Staff Portal' | 'System report';
  section?: OwnerSection;
  staffPath?: string;
}
function setting(
  section: keyof typeof adminPages,
  description: string,
  keywords = '',
  scope: ConfigurationFeature['scope'] = 'Property',
): ConfigurationFeature {
  const item = [...workspaceItems, ...navigationGroups.flatMap((group) => group.items)].find(
    (item) => item.section === section,
  )!;
  return {
    id: section,
    label: adminPages[section],
    description,
    icon: item.icon,
    keywords: `${item.keywords} ${keywords}`,
    scope,
    section,
  };
}
function staff(
  id: string,
  label: string,
  description: string,
  icon: LucideIcon,
  path: string,
  keywords: string,
): ConfigurationFeature {
  return { id, label, description, icon, staffPath: path, keywords, scope: 'Staff Portal' };
}
export const configurationGroups = [
  {
    id: 'hotel',
    title: 'Hotel & guest experience',
    description: 'The essentials guests see and use.',
    icon: Building2,
    items: [
      setting('settings/staff-signin', 'Choose email, phone or both for staff password sign-in.'),
      setting('settings/order-routing', 'Route food and drink tickets to separate outlets.'),
      setting(
        'settings/transactions',
        'Control adjustments, approvals and individual limits.',
        'refund cancel payment void cashier',
      ),
      setting(
        'settings/promotions',
        'Schedule automatic campaigns and promo codes.',
        'discount coupon happy hour',
      ),
      setting(
        'settings/breakfast',
        'Set breakfast hours, extra approvals, delivery and team permissions.',
        'meal restaurant kitchen waiter runner',
      ),
      setting(
        'settings/hotel-information',
        'Edit hotel names, contact details and invoice identity.',
        'address email phone website registration TIN',
      ),
      setting(
        'settings/general',
        'Set hotel details, guest language and reservation links.',
        'identity locale booking',
      ),
      setting('settings/brand', 'Manage logos, brand colours and reusable identity assets.'),
      setting('settings/currencies', 'Choose supported currencies and maintain display rates.'),
      setting(
        'settings/guest-ordering',
        'Shape the guest ordering journey and outlet presentation.',
      ),
    ],
  },
  {
    id: 'ai',
    title: 'AI & Staff Support',
    description:
      'Configure staff support, provider connections, model routing and provider health.',
    icon: BrainCircuit,
    items: [
      setting('ai/support', 'Manage help chat, request reviewers and balance reminders.'),
      setting('ai/providers', 'Manage provider credentials and model IDs.'),
      setting('ai/routing', 'Choose primary and fallback models for staff support tasks.'),
      setting('ai/activity', 'Run provider checks and review model calls, latency and failures.'),
    ],
  },
  {
    id: 'service',
    title: 'Service, catalog & notifications',
    description: 'Manage service locations, products and notification delivery.',
    icon: Utensils,
    items: [
      staff(
        'outlets',
        'Outlet Management',
        'Create outlets and define their service settings.',
        Building2,
        '/management/outlets',
        'restaurant bar opening lead time',
      ),
      staff(
        'destinations',
        'Destinations',
        'Maintain rooms, tables, sections and directions.',
        MapPin,
        '/management/destinations',
        'delivery location room table floor seating',
      ),
      staff(
        'dishes',
        'Dish Library',
        'Manage shared products, photos, stock and translations.',
        BookOpen,
        '/management/dishes',
        'food menu catalogue catalog inventory',
      ),
      staff(
        'menus',
        'Outlet Menus',
        'Assign dishes, prices, availability and promotions.',
        Utensils,
        '/management/outlet-menu',
        'catalog price recommendations upsell',
      ),
      staff(
        'restaurant',
        'Restaurant Setup',
        'Configure restaurant categories, tables and service tools.',
        SlidersHorizontal,
        '/restaurant',
        'dining setup seating category',
      ),
      setting('settings/printers', 'Set up kitchen printing and check printer connections.'),
      staff(
        'print-qr',
        'Print QR Cards',
        'Generate guest QR cards in the required print format.',
        QrCode,
        '/management/qr-cards',
        'print download PDF tent table A6',
      ),
      setting('notifications/channels', 'Review the email, SMS and webhook delivery channels.'),
      setting('notifications/email', 'Configure email providers, senders and verification.'),
      setting(
        'notifications/greetings',
        'Approve staff and guest greetings and prepare WhatsApp cards.',
      ),
      setting('notifications/sms', 'Configure SMS providers and verify the sender connection.'),
      setting('notifications/webhooks', 'Manage signed outbound event endpoints and delivery.'),
      setting(
        'notifications/templates',
        'Review and publish message wording by event and language.',
      ),
      setting('notifications/rules', 'Choose event channels and authorised staff recipients.'),
      setting(
        'notifications/history',
        'Review delivery status and notification attempts across channels.',
      ),
    ],
  },
  {
    id: 'appearance',
    title: 'Appearance & card designs',
    description: 'Keep your portals and printed materials consistent.',
    icon: Palette,
    items: [
      setting(
        'settings/appearance',
        'Choose staff dashboard and sign-in themes.',
        'login authentication fonts design',
        'Hotel-wide',
      ),
      setting(
        'settings/qr-designs',
        'Choose the design used for this property’s QR cards.',
        'print paper templates',
      ),
      setting(
        'settings/guest-information',
        'Edit the room directory and house notices, choose a design and print guest information cards.',
        'extensions WhatsApp sticker',
      ),
      setting(
        'settings/receipts',
        'Choose the active receipt design, paper size and POS roll margins.',
        'receipt print PDF thermal 58mm 76mm 80mm A4 A5',
      ),
    ],
  },
  {
    id: 'payments',
    title: 'Payments & financial setup',
    description: 'Manage payments, scheduled reports and report access.',
    icon: Wallet,
    items: [
      setting(
        'payments/collections',
        'Paystack accounts, terminals, channel rules and exception review.',
      ),
      setting('payments/moniepoint', 'Map payment terminals and review manual or test matches.'),
      setting('payments/providers', 'Choose and configure the hotel payment provider.'),
      setting(
        'payments/vat-service-charges',
        'Manage hotel VAT and compare service charges across outlets.',
      ),
      setting(
        'payments/business-days',
        'Manage business days, opening floats and cashier schedules.',
      ),
      setting(
        'payments/room-charges',
        'Configure room-charge and property-management connections.',
      ),
      setting('payments/firs', 'Manage invoice mode, merchant details and transmission.'),
      setting('reports/library', 'Browse generated reports and download the available formats.'),
      setting('reports/schedules', 'Schedule daily, weekly, monthly and longer-period reports.'),
      setting(
        'reports/recipients',
        'Choose report recipients and grant appropriate report access.',
      ),
      setting('reports/deliveries', 'Check report delivery status and recipient notifications.'),
      {
        id: 'finance',
        section: 'finance' as const,
        label: 'Finance Overview',
        description: 'Review system-wide payments, expenses, budgets and cash.',
        icon: Wallet,
        keywords: 'revenue refunds reconciliation money report',
        scope: 'System report' as const,
      },
    ],
  },
  {
    id: 'software',
    title: 'Software & Devices',
    description: 'Manage the apps installed on your devices.',
    icon: MonitorCog,
    items: [
      setting('software/mobile', 'Manage staff mobile app releases and updates.'),
      setting(
        'software/hotel-view',
        'Download Hotel View and manage owner devices, executive access and alert thresholds.',
      ),
      setting(
        'software/hotel-sku',
        'Download Hotel SKU for Android, approve phones and manage app sessions.',
      ),
    ],
  },
  {
    id: 'people',
    title: 'People & secure access',
    description: 'Give staff the right access and protect owner sign-in.',
    icon: ShieldCheck,
    items: [
      setting(
        'access/staff',
        'Invite staff, assign roles and maintain employee profiles.',
        'team employees directory',
      ),
      setting('access/departments', 'Manage departments used on staff invitations and profiles.'),
      setting('access/job-titles', 'Manage job titles used on staff invitations and profiles.'),
      setting('access/timeouts', 'Review staff sign-in, session and invitation durations.'),
      setting('access/mobile', 'Review active mobile sessions and sign out lost devices.'),
      setting(
        'access/terminals',
        'Approve desktop tills, configure outlets and printers, and end sessions.',
      ),
      setting(
        'access/staff-mcp',
        'Review the staff operations MCP specification and rollout plan.',
      ),
      setting('access/groups', 'Compare staff groups and the features each group can access.'),
      setting('access/cards', 'Issue staff ID cards and manage badge and PIN access.'),
      setting('access/sso', 'Connect Microsoft Entra ID, Google Workspace or Okta.'),
      setting(
        'access/security',
        'Manage your authenticator, passkeys and account protection.',
        'MFA 2FA recovery password',
        'Your account',
      ),
    ],
  },
  {
    id: 'policies',
    title: 'Policies & accountability',
    description: 'Maintain operating policies and review recorded activity.',
    icon: LayoutTemplate,
    items: [
      setting('settings/allergens', 'Maintain the allergen standard used by the property.'),
      setting('settings/retention', 'Set retention periods and review financial archives.'),
      setting('access/audit', 'Search recorded changes, actors and administrative activity.'),
      setting('access/privacy', 'Review consent and handle personal-data requests.'),
    ],
  },
];
export const configurationFeatures = configurationGroups.flatMap((group) => group.items);
export function matchesConfiguration(
  feature: ConfigurationFeature,
  groupTitle: string,
  query: string,
) {
  const text =
    `${groupTitle} ${feature.label} ${feature.description} ${feature.keywords}`.toLocaleLowerCase();
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
export function staffConfigurationOrigin(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}
