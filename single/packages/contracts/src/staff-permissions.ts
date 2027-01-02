import { hotelManagerTasks, STAFF_TASKS } from './staff-tasks.js';
import { greetingRights } from './greeting-access.js';
export const GROUP_CATEGORIES = [
  'Business Executives',
  'Management Team',
  'Supervising Staff',
  'Finance Collection',
  'Others',
] as const;
/** Staff navigation policy, shared by the staff portal and QR Admin access reference.
 * This describes page visibility, not a replacement for scoped API authorization.
 */
export const STAFF_ACCESS_GROUPS = [
  {
    role: 'group_admin',
    name: 'Super Admin',
    label: 'Super Admin',
    category: 'Business Executives',
    description:
      'All hotel settings and full operational access. MFA at sign-in and fresh verification for changes and sensitive actions.',
    scope:
      'Owned hotel / property group. Owner access requires an assignment without an outlet restriction.',
  },
  {
    role: 'property_admin',
    name: 'Property administrator',
    label: 'Property administrator',
    category: 'Management Team',
    description: 'Property operations, catalogue, finance and management approvals.',
    scope: 'Assigned property and any outlet restrictions on the assignment.',
  },
  {
    role: 'kitchen',
    name: 'Kitchen team',
    label: 'Kitchen team',
    category: 'Others',
    description: 'Accept and prepare orders, update item progress and availability.',
    scope: 'Assigned properties / outlets and station filters.',
  },
  {
    role: 'bar',
    name: 'Bar team',
    label: 'Bar team',
    category: 'Others',
    description: 'View kitchen tickets, update preparation items and mark items unavailable.',
    scope: 'Assigned properties / outlets; whole-order acceptance and progression are restricted.',
  },
  {
    role: 'runner',
    name: 'Service runner',
    label: 'Service runner',
    category: 'Others',
    description: 'Claim deliveries, record delivery progress, proof and exceptions.',
    scope: 'Assigned properties / outlets; delivery ownership and approval checks still apply.',
  },
  {
    role: 'director',
    name: 'Board of Directors',
    label: 'Director',
    category: 'Business Executives',
    description:
      'Read, print and export God View, Transaction Centre and tax reports. No shifts or operational actions.',
    scope: 'Assigned outlets or the entire assigned property. Use this role on its own.',
  },
  {
    role: 'stock_keeper',
    name: 'Stock Keeper',
    label: 'Stock Keeper',
    category: 'Supervising Staff',
    description:
      'Receive goods, keep stock records, count stock and request transfers. Approval and purchasing duties are assigned separately.',
    scope: 'Assigned outlets or the entire property. Explicit location duties take precedence.',
  },
  {
    role: 'accountant',
    name: 'Accountant',
    label: 'Accountant',
    category: 'Management Team',
    description:
      'Review financial reports and budgets, submit expenses and reconcile business days.',
    scope: 'Assigned property or outlet.',
  },
  {
    role: 'cashier',
    name: 'Cashier',
    label: 'Cashier',
    category: 'Finance Collection',
    description:
      'Operate the till, confirm manual payments, settle table checks and print receipts.',
    scope: 'Cashiers at the assigned outlet and hotel-wide super admins with MFA.',
  },
  {
    role: 'waiter',
    name: 'Service team',
    label: 'Service team',
    category: 'Others',
    description: 'Take guest orders, manage table checks, and record delivery progress.',
    scope: 'Assigned properties / outlets; proof uploads and delivery exceptions are restricted.',
  },
  {
    role: 'front_desk',
    name: 'Front desk',
    label: 'Front desk',
    category: 'Others',
    description: 'Manage reservations, arrivals, stays and guest folios in Reception.',
    scope: 'Property-wide reception duties. Outlet order entry and cashier tools are excluded.',
  },
  {
    role: 'ceo',
    name: 'CEO',
    label: 'CEO',
    category: 'Business Executives',
    description: 'Executive review, approval and delivery oversight.',
    scope: 'Assigned property or outlet and explicitly granted duties.',
  },
  {
    role: 'hotel_manager',
    name: 'General Manager (Hotel Manager)',
    label: 'General Manager (Hotel Manager)',
    category: 'Management Team',
    description:
      'Supervise staff, service and guest complaints. Review revenue, transactions, stock and campaigns.',
    scope:
      'Full operational oversight requires an entire-property assignment. Financial releases and system settings stay restricted.',
  },
  {
    role: 'supervisor',
    name: 'Shift Supervisor',
    label: 'Shift Supervisor',
    category: 'Supervising Staff',
    description: 'Supervise staff on duty and coordinate shift communications.',
    scope: 'Assigned property or outlet and explicitly granted duties.',
  },
  {
    role: 'security',
    name: 'Security',
    label: 'Security',
    category: 'Others',
    description: 'Hotel security and assigned duties.',
    scope: 'Assigned property or outlet and explicitly granted duties.',
  },
] as const;
export type StaffAccessRole = (typeof STAFF_ACCESS_GROUPS)[number]['role'];
export type StaffRoleAssignment = { role: string; propertyId: string; outletId?: string | null };
export type StaffAccessIdentity = { roles: StaffRoleAssignment[] };
export const isReportingDirector = (user: StaffAccessIdentity) =>
  user.roles.some((r) => r.role === 'director');
export const isStaffHotelOwner = (user: StaffAccessIdentity) =>
  user.roles.some((r) => r.role === 'group_admin' && !r.outletId);
// Shared by POS, Staff Web and API. The API authenticates owner sessions with MFA.
// Outlet and hotel membership must still be checked for each operation.
export const cashierAccess = (role: { role: string; outletId?: string | null }) =>
  role.role === 'cashier' || (role.role === 'group_admin' && !role.outletId);
export const hasStaffAccessRole = (user: StaffAccessIdentity, ...roles: string[]) =>
  isStaffHotelOwner(user) || user.roles.some((r) => roles.includes(r.role));
export const CASHIER_ROLES = ['cashier'] as const;
export const requiresCashier = (roles: readonly string[]) =>
  roles.length === 1 && roles[0] === 'cashier';
// Reception is a separate property workspace, even with stale order grants.
export function frontDeskAccount(
  user: { roles: readonly { role: string; propertyId?: string }[] },
  propertyId?: string,
) {
  return user.roles.some(
    (r) => r.role === 'front_desk' && (!propertyId || r.propertyId === propertyId),
  );
}
export function receptionProperty(user: { roles: readonly StaffRoleAssignment[] }) {
  return user.roles.find((r) => r.role === 'front_desk' && !r.outletId)?.propertyId;
}
export const ORDER_TAKER_ROLES = ['waiter', 'cashier'] as const;
export const OVERSIGHT_ROLES = [
  'ceo',
  'hotel_manager',
  'supervisor',
  'manager',
  'accountant',
  'property_admin',
  'group_admin',
  'director',
] as const;
// Managers retain history and correction rights on existing orders.
const operators = ['manager', 'property_admin'] as const;
export const ASSISTED_ORDER_ROLES = [...ORDER_TAKER_ROLES, ...operators] as const;
// A management assignment takes precedence over operational roles and task grants at the same hotel.
export function managementOnly(
  user: StaffAccessIdentity & { supervisor?: boolean },
  propertyId: string,
) {
  if (
    user.roles.some((r) => r.propertyId === propertyId && r.role === 'group_admin' && !r.outletId)
  )
    return false;
  return (
    !!user.supervisor ||
    user.roles.some(
      (r) => r.propertyId === propertyId && (OVERSIGHT_ROLES as readonly string[]).includes(r.role),
    )
  );
}
export function takesOrders(
  user: StaffAccessIdentity & {
    supervisor?: boolean;
    grants?: { propertyId: string; outletId?: string | null; tasks: readonly string[] }[];
  },
  propertyId?: string,
  outlet?: string,
) {
  return user.roles.some(
    (r) =>
      (!propertyId || r.propertyId === propertyId) &&
      !frontDeskAccount(user, r.propertyId) &&
      !managementOnly(user, r.propertyId) &&
      ((r.role === 'group_admin' && !r.outletId) ||
        ((!r.outletId || !outlet || r.outletId === outlet) &&
          (ORDER_TAKER_ROLES as readonly string[]).includes(r.role)) ||
        user.grants?.some(
          (g) =>
            g.propertyId === r.propertyId &&
            (!g.outletId || !outlet || g.outletId === outlet) &&
            g.tasks.includes('orders.take'),
        )),
  );
}
export const STAFF_PORTAL_PAGES = [
  {
    to: '/',
    label: 'Overview',
    description: 'Service activity and your workspace',
    icon: 'overview',
    group: 'Operations',
    roles: [],
  },
  {
    to: '/assisted-orders',
    label: 'Place an order',
    description: 'Take an order for a guest',
    icon: 'menu',
    group: 'Operations',
    roles: ASSISTED_ORDER_ROLES,
  },
  {
    to: '/assisted-orders/cashier',
    label: 'Cashier & payments',
    description: 'Confirm payments, collect cash and print bills or receipts',
    icon: 'finance',
    group: 'Operations',
    roles: CASHIER_ROLES,
  },
  {
    to: '/assisted-orders/table-checks',
    label: 'Table checks',
    description: 'Review table rounds, outstanding balances and settled checks',
    icon: 'checks',
    group: 'Operations',
    roles: ASSISTED_ORDER_ROLES,
  },
  {
    to: '/kds',
    label: 'Kitchen',
    description: 'Tickets, preparation and availability',
    icon: 'kitchen',
    group: 'Operations',
    roles: ['kitchen', 'bar', ...operators],
  },
  {
    to: '/runner',
    label: 'Runner',
    description: 'Ready orders and deliveries',
    icon: 'runner',
    group: 'Operations',
    roles: ['runner', 'waiter', 'manager'],
  },
  {
    to: '/all-orders',
    label: 'All orders',
    description: 'Review guest and staff orders across authorised outlets',
    icon: 'manager',
    group: 'Operations',
    roles: operators,
  },
  {
    to: '/manager',
    label: 'Manager',
    description: 'Live service, actions and shifts',
    icon: 'manager',
    group: 'Operations',
    roles: operators,
  },
  {
    to: '/finance',
    label: 'Finance',
    description: 'Expenses, budgets and business days',
    icon: 'finance',
    group: 'Operations',
    roles: ['accountant', ...operators],
  },
  {
    to: '/management/outlets',
    label: 'Outlet Management',
    description: 'Manage service outlets',
    icon: 'outlets',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/management/destinations',
    label: 'Destinations',
    description: 'Rooms, tables and directions',
    icon: 'destinations',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/management/dishes',
    label: 'All Products',
    description: 'Every product, image and stock setting',
    icon: 'products',
    group: 'Product Catalogue',
    roles: ['property_admin'],
  },
  {
    to: '/management/catalogue/red',
    label: 'Red Menu · Drinks & Wine',
    description: 'Red Menu products, prices and stock',
    icon: 'menu',
    group: 'Product Catalogue',
    roles: ['property_admin'],
  },
  {
    to: '/management/catalogue/blue',
    label: 'Blue Menu · Food & Meals',
    description: 'Blue Menu products, prices and stock',
    icon: 'menu',
    group: 'Product Catalogue',
    roles: ['property_admin'],
  },
  {
    to: '/management/catalogue/other',
    label: 'Personal Care & Toiletries',
    description: 'Toiletries and personal care essentials',
    icon: 'products',
    group: 'Product Catalogue',
    roles: ['property_admin'],
  },
  {
    to: '/management/catalogue/services',
    label: 'Hotel Services',
    description: 'Service availability and pricing by outlet',
    icon: 'products',
    group: 'Product Catalogue',
    roles: ['property_admin'],
  },
  {
    to: '/management/outlet-menu',
    label: 'Outlet Menus',
    description: 'Outlet prices and availability',
    icon: 'menu',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/restaurant',
    label: 'Restaurant setup',
    description: 'Service and restaurant configuration',
    icon: 'setup',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/management/qr-cards',
    label: 'Print QR Cards',
    description: 'Create and export guest QR cards',
    icon: 'qr',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/management/guest-information',
    label: 'Guest Information Cards',
    description: 'Preview and download the published hotel directory and house notices',
    icon: 'menu',
    group: 'Management',
    roles: ['property_admin'],
  },
  {
    to: '/greetings',
    label: 'Greetings & Celebrations',
    description: 'Seasonal greetings, cards and campaign duties',
    icon: 'reports',
    group: 'Operations',
    roles: [
      'group_admin',
      'property_admin',
      'hotel_manager',
      'ceo',
      'director',
      'supervisor',
      'front_desk',
    ],
  },
  {
    to: '/reports',
    label: 'My Reports',
    description: 'Reports explicitly shared with your account',
    icon: 'reports',
    group: 'Operations',
    roles: ['manager', 'property_admin'],
  },
  {
    to: '/security',
    label: 'My account security',
    description: 'Password, passkeys, PIN and sessions',
    icon: 'security',
    group: 'Account',
    roles: [],
  },
] as const;
export type StaffPortalPage = (typeof STAFF_PORTAL_PAGES)[number];
export const canOpenStaffPage = (user: StaffAccessIdentity, page: StaffPortalPage) =>
  frontDeskAccount(user) && !['/security', '/greetings'].includes(page.to)
    ? false
    : page.to === '/greetings'
      ? user.roles.some((r) => greetingRights(user, r.propertyId).length > 0)
      : isReportingDirector(user)
        ? page.to === '/security'
        : page.to === '/assisted-orders'
          ? takesOrders(user)
          : user.roles.some((r) => r.role === 'hotel_manager' && !r.outletId) &&
              hotelManagerTasks.some((k) => STAFF_TASKS[k][0] === page.to)
            ? true
            : !page.roles.length || hasStaffAccessRole(user, ...page.roles);
export function staffGroupIdentity(role: StaffAccessRole): StaffAccessIdentity {
  return { roles: [{ role, propertyId: 'reference-property', outletId: null }] };
}
/** The exact API role lists are checked against controller metadata in API tests.
 * Owner overrides are applied by RolesGuard, followed by resource scope checks.
 */
export const STAFF_ACTION_ACCESS = [
  {
    id: 'confirm',
    controller: 'manualPayments',
    label: 'Confirm a transfer or terminal payment',
    roles: CASHIER_ROLES,
    note: 'Receiving outlet cashier or a hotel-wide super admin with MFA.',
  },
  {
    id: 'correctMethod',
    controller: 'manualPayments',
    label: 'Change an unpaid order’s payment method',
    roles: CASHIER_ROLES,
    note: 'Only untouched individual bills can switch to an enabled checkout method.',
  },
  {
    id: 'changeRecorded',
    controller: 'manualPayments',
    label: 'Correct a recorded POS or bank transfer payment',
    roles: ['cashier', 'manager', 'property_admin', 'group_admin'],
    note: 'The recording cashier or a manager or administrator in scope must verify the reference and give a reason. Closed shifts and business days are protected.',
  },
  {
    id: 'acceptOrder',
    controller: 'staff',
    label: 'Accept whole orders',
    roles: ['kitchen', 'manager'],
    note: 'Bar and property administrator roles alone cannot accept or reject whole orders.',
  },
  {
    id: 'rejectOrder',
    controller: 'staff',
    label: 'Reject newly placed kitchen orders',
    roles: ['kitchen', 'manager'],
    note: 'Requires a reason and access to the whole ticket. A confirmed manual payment needs Finance review.',
  },
  {
    id: 'advanceStatus',
    controller: 'staff',
    label: 'Advance whole-order preparation',
    roles: ['kitchen', 'manager'],
    note: 'Item preparation has a separate permission.',
  },
  {
    id: 'updateItemStatus',
    controller: 'staff',
    label: 'Update preparation items',
    roles: ['kitchen', 'bar', 'manager'],
    note: 'Subject to the assigned outlet and preparation workflow.',
  },
  {
    id: 'mark86',
    controller: 'staff',
    label: 'Mark menu items unavailable',
    roles: ['kitchen', 'bar', 'manager'],
    note: 'Availability changes are scoped to authorized outlets.',
  },
  {
    id: 'pauseOutlet',
    controller: 'staff',
    label: 'Pause / resume outlet ordering',
    roles: ['manager', 'property_admin'],
    note: 'Pausing requires a reason.',
  },
  {
    id: 'claimOrder',
    controller: 'staff',
    label: 'Claim and progress deliveries',
    roles: ['runner', 'waiter', 'manager'],
    note: 'Delivery ownership and valid order transitions still apply.',
  },
  {
    id: 'createDeliveryProofUpload',
    controller: 'staff',
    label: 'Upload delivery proof',
    roles: ['runner', 'manager', 'property_admin', 'group_admin'],
    note: 'An API permission; the Runner page is not available to property administrators alone.',
  },
  {
    id: 'markDeliveryException',
    controller: 'staff',
    label: 'Record delivery exceptions',
    roles: ['runner', 'manager', 'property_admin', 'group_admin'],
    note: 'Exception type, claim ownership and approval rules still apply.',
  },
  {
    id: 'partialVoid',
    controller: 'staff',
    label: 'Void missing delivery items',
    roles: ['runner', 'manager', 'property_admin', 'group_admin'],
    note: 'Runners can only resolve items on their own claimed, active deliveries.',
  },
  {
    id: 'requestAction',
    controller: 'manager',
    label: 'Request refund / void / comp',
    roles: ['manager', 'property_admin', 'group_admin'],
    note: 'A request is not an approval. Step-up authentication and approval thresholds can apply.',
  },
  {
    id: 'approve',
    controller: 'manager',
    label: 'Approve manager actions',
    roles: ['property_admin', 'group_admin'],
    note: 'Step-up authentication, approval thresholds and separation-of-duty rules still apply.',
  },
  {
    id: 'reject',
    controller: 'manager',
    label: 'Reject a pending adjustment',
    roles: ['property_admin', 'group_admin'],
    note: 'Requires a reason. The request and original order remain on record.',
  },
  {
    id: 'createExpense',
    controller: 'finance',
    label: 'Create and submit expenses',
    roles: ['accountant', 'manager', 'property_admin', 'group_admin'],
    note: 'Draft / submission workflow; approval is separate.',
  },
  {
    id: 'decideExpense',
    controller: 'finance',
    label: 'Approve / reject expenses',
    roles: ['property_admin', 'group_admin'],
    note: 'Subject to finance approval rules and scope.',
  },
  {
    id: 'createBudget',
    controller: 'finance',
    label: 'Manage budgets and recurring costs',
    roles: ['property_admin', 'group_admin'],
    note: 'Managers can view budgets and recurring expenses, but cannot configure them.',
  },
  {
    id: 'openDay',
    controller: 'finance',
    label: 'Open a cash business day',
    roles: ['accountant', 'manager', 'property_admin', 'group_admin'],
    note: 'Requires finance duties at this property.',
  },
  {
    id: 'closeDay',
    controller: 'finance',
    label: 'Close a cash business day',
    roles: ['accountant', 'manager', 'property_admin', 'group_admin'],
    note: 'Requires the business-day close workflow.',
  },
] as const;
export const canPerformStaffAction = (
  user: StaffAccessIdentity,
  action: (typeof STAFF_ACTION_ACCESS)[number],
) => hasStaffAccessRole(user, ...action.roles);

// Normalise stored identities only. Task-scoped service roles are request-local.
export function staffAssignment<T extends { role: string }>(assignment: T) {
  return assignment.role === 'manager' ? { ...assignment, role: 'hotel_manager' } : assignment;
}
