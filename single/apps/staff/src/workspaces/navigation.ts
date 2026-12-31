import type { StaffIdentity } from '../lib/auth.js';
import type { LucideIcon } from 'lucide-react';
export type Nav = [string, string, LucideIcon, number?];
const groups: Record<string, string> = {
  'financial-statements': 'Ledger & reports',
  'inventory-onboarding': 'Go-live controls',
  rollout: 'Go-live controls',
  certification: 'Go-live controls',
  'duty-stock': 'Outlet stock',
  credentials: 'Credentials',
  'staff-directory': 'Shifts & team',
  'director-staff': 'Shifts & team',
  'director-executive': 'Reports & analytics',
  'bf-register': 'Breakfast',
  'bf-receipts': 'Breakfast',
  'bf-reports': 'Breakfast',
  home: 'Workspace',
  search: 'Workspace',
  alerts: 'Workspace',
  scan: 'Workspace',
  actions: 'Workspace',
  'all-orders': 'Orders & adjustments',
  'refund-requests': 'Orders & adjustments',
  'order-changes': 'Orders & adjustments',
  sales: 'Sales & collections',
  transactions: 'Sales & collections',
  bank: 'Sales & collections',
  cash: 'Sales & collections',
  close: 'Sales & collections',
  distributions: 'Sales & collections',
  expenses: 'Expenditure',
  planning: 'Expenditure',
  Payables: 'Expenditure',
  'Supplier statements': 'Expenditure',
  'Petty cash': 'Expenditure',
  levels: 'Stock operations',
  movements: 'Stock operations',
  counts: 'Stock operations',
  shifts: 'Stock operations',
  purchasing: 'Procurement',
  receive: 'Procurement',
  documents: 'Procurement',
  'stock-requests': 'Procurement',
  controls: 'Administration',
  guides: 'My account',
  people: 'My account',
  setup: 'Administration',
  sku: 'Catalogue',
  'my-balances': 'My shift',
  'payment-verification': 'Shifts & team',
  'balance-ranking': 'Shifts & team',
  'sales-ranking': 'Shifts & team',
  'staff-shifts': 'Shifts & team',
  'director-reports': 'Shifts & team',
  'my-shifts': 'My shift',
  'shift-handover': 'My shift',
  approvals: 'Shifts & team',
  'service-dispatch': 'Shifts & team',
  library: 'Reports & analytics',
  god: 'Reports & analytics',
  comparison: 'Reports & analytics',
  targets: 'Reports & analytics',
  tax: 'Reports & analytics',
  chat: 'Support & AI',
  requests: 'Support & AI',
  reminders: 'Support & AI',
  notifications: 'My account',
  access: 'My account',
  security: 'My account',
};
export const section = (id: string, finance: boolean, director = false) =>
  (director && id === 'home') || id.startsWith('god-')
    ? 'God View'
    : ((id === 'setup' && finance ? 'Administration' : groups[id]) ??
      (finance ? 'Ledger & reports' : 'Stock operations'));
// Keep the same order on the sidebar and desktop, even when grants load asynchronously.
const sequence = [
  'File',
  'God View',
  'Workspace',
  'Operations',
  'Orders',
  'Orders & payments',
  'Orders & adjustments',
  'Split Orders',
  'Sales & collections',
  'Transaction Centre',
  'Executive Orders',
  'Breakfast',
  'Store & Inventory',
  'Stock operations',
  'Outlet stock',
  'Procurement',
  'Product Catalogue',
  'Catalogue',
  'Expenditure',
  'Shifts & team',
  'Team & service',
  'My shift',
  'Finance',
  'Accounting',
  'Finance & reports',
  'Ledger & reports',
  'Reports & analytics',
  'Tax & Compliance',
  'Promotion & Discount',
  'Management',
  'Go-live controls',
  'Administration',
  'Credentials',
  'Support & AI',
  'My account',
  'View',
  'Help',
];
export function menuOrder(names: string[], role = '') {
  const primary: Record<string, string[]> = {
    'Director oversight': [
      'God View',
      'Sales & collections',
      'Transaction Centre',
      'Reports & analytics',
    ],
    Storekeeping: [
      'Stock operations',
      'Store & Inventory',
      'Outlet stock',
      'Procurement',
      'Catalogue',
    ],
    'Shift Supervisor': [
      'Duty',
      'Shifts & team',
      'My shift',
      'Split Orders',
      'Transaction Centre',
      'Outlet stock',
      'Team & service',
      'Operations',
      'Orders & payments',
    ],
    'Hotel Manager': ['Operations', 'Sales & collections', 'Shifts & team'],
    Accounting: [
      'Sales & collections',
      'Transaction Centre',
      'Accounting',
      'Ledger & reports',
      'Tax & Compliance',
    ],
  };
  const order = [...new Set(['File', 'Workspace', ...(primary[role] ?? []), ...sequence])];
  const rank = (name: string) =>
    order.includes(name) ? order.indexOf(name) : order.indexOf('Management');
  return [...new Set(names)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
export function groupPages(
  nav: Nav[],
  finance: boolean,
  director = false,
  sections?: Map<string, string>,
) {
  const result = new Map<string, Nav[]>();
  for (const item of nav) {
    const key = sections?.get(item[0]) ?? section(item[0], finance, director);
    result.set(key, [...(result.get(key) ?? []), item]);
  }
  return new Map(menuOrder([...result.keys()]).map((name) => [name, result.get(name)!]));
}

// The label is presentation only. Access remains scoped by the authorised page list.
export function workspaceLabel(
  roles: StaffIdentity['roles'],
  propertyId: string,
  finance: boolean,
  director = false,
) {
  if (director) return 'Director oversight';
  if (!finance) return 'Storekeeping';
  const has = (role: string) => roles.some((r) => r.propertyId === propertyId && r.role === role);
  return (has('manager') || has('hotel_manager')) && !has('accountant')
    ? 'Hotel Manager'
    : 'Accounting';
}

// Keep mixed operational and administrative identities in their existing workspace.
export function sharedPortal(roles: StaffIdentity['roles'], property: string) {
  const local = roles.filter((r) => r.propertyId === property);
  const labels = {
    hotel_manager: 'Hotel Manager',
    supervisor: 'Shift Supervisor',
    stock_keeper: 'Storekeeping',
    accountant: 'Accounting',
  } as const;
  if (!local.length || local.some((r) => !Object.hasOwn(labels, r.role))) return;
  for (const role of Object.keys(labels) as (keyof typeof labels)[]) {
    if (local.some((r) => r.role === role)) return { role, label: labels[role] };
  }
}
