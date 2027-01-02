import { hotelManagerTasks, greetingRights, STAFF_TASKS } from '@hotelqr/contracts';
import { takesOrders } from '@hotelqr/contracts';
import { cashierAccess } from '@hotelqr/contracts';
import { splitPages } from './split-pages.js';
import { teamPage, teamPages } from './team-pages.js';
import { deskRole, frontDeskAccount } from '@hotelqr/contracts';
import { storePages, storePage } from './store-pages.js';
import {
  STAFF_ACCESS_GROUPS,
  STAFF_PORTAL_PAGES,
  STAFF_ACTION_ACCESS,
  canPerformStaffAction,
  canOpenStaffPage,
  ASSISTED_ORDER_ROLES,
  grantCovers,
  grantedPage,
  type StaffAccessRole,
  type StaffTask,
} from '@hotelqr/contracts';
import type { StaffIdentity } from './auth.js';

export const handoffs: Record<string, string> = {
  '/audit': 'Audit log',
  '/privacy': 'Privacy requests',
  '/management/brand': 'Hotel branding',
  '/payments/firs': 'FIRS invoicing',
  '/payments/providers': 'Payment providers',
  '/payments/room-charges': 'Room charges',
  '/settings/allergens': 'Allergen policy',
  '/settings/appearance': 'Appearance',
  '/settings/currencies': 'Currencies',
  '/settings/general': 'Hotel settings',
  '/settings/printers': 'Printers',
  '/settings/retention': 'Data retention',
};
export const secondary: Record<string, string> = {
  '/accounts': 'Accounts dashboard',
  '/stores': 'Stores dashboard',
  '/duty-stock': 'Shift counts & balances',
  '/credentials': 'Credential vault',
  '/team': 'Staff management',
  '/my-access': 'My access',
  '/hotel-operations': 'Hotel operations and follow-ups',
  '/executive-orders': 'Executive Orders',
  '/executive-analytics': 'Executive analytics',
  '/staff-shifts': 'Staff shifts',
  '/my-balances': 'My outstanding balances',
  '/payment-verification': 'Verify late payments',
  '/balance-ranking': 'Staff balances due',
  '/sales-ranking': 'Staff sales ranking',
  '/shift-reports': 'Shift reports',
  '/god-view': 'God View',
  '/outlet-comparison': 'Outlet comparison',
  '/performance-targets': 'Performance targets',
  '/tax-compliance': 'Tax workspace',
  '/transactions': 'Transaction Centre',
  '/reception': 'Reception',
  '/reception-folios': 'Reception folios',
  '/management/hotel-controls': 'Hotel controls',
  '/business-approvals': 'Business approvals',
  '/guides': 'Guide library',
  '/people': 'People & Payroll',
  '/my-orders': 'My orders',
  '/summary': 'Sales summaries',
  '/support': 'Help chat',
  '/support-requests': 'Support requests',
  '/support-reminders': 'Balance follow-up',
  '/promotions': 'Promotions & codes',
  '/order-discounts': 'Order discounts',
  '/sales-archive': 'Sales archive',
  ...Object.fromEntries(splitPages.map((page) => [page.to, page.label])),
  '/breakfast': 'Breakfast register',
  '/breakfast-receipts': 'Breakfast receipts',
  ...Object.fromEntries(teamPages.map((p) => [p.to, p.label])),
  ...Object.fromEntries(storePages.map((p) => [p.to, p.label])),
  '/management/catalogue/sku': 'SKU & Barcodes',
};
export const stocktakingRoles = [
  'stock_keeper',
  'accountant',
  'hotel_manager',
  'property_admin',
  'director',
  'group_admin',
];
export const accessPages: Record<string, string> = {
  '/stocktaking': 'Stocktaking',
  ...handoffs,
  ...secondary,
  ...Object.fromEntries(STAFF_PORTAL_PAGES.map((p) => [p.to, p.label])),
};
export const splitAccess = (u: StaffIdentity, p: string, path: string) => canSee(u, path, p);
export const ownerAt = (user: StaffIdentity, propertyId: string) =>
  !!propertyId &&
  user.roles.some((r) => r.propertyId === propertyId && !r.outletId && r.role === 'group_admin');
export const groupName = (role: string) =>
  role === 'group_admin'
    ? 'Super Admin'
    : (STAFF_ACCESS_GROUPS.find((g) => g.role === role)?.name ?? 'Staff');
export const policyPath = (path: string) =>
  path === '/accounts'
    ? '/finance'
    : path === '/stores' || storePage(path)
      ? '/management/inventory'
      : path;
export const viewFor = (path: string) =>
  ({
    '/breakfast': 'breakfast',
    '/breakfast-receipts': 'receipts',
    '/management/inventory': 'inventory',
    '/management/catalogue/sku': 'sku',
  })[policyPath(path)] ?? 'standard';
// Cashiers have their own shift gate. Reception has no service outlet.
export function showPosShiftPrompt(user: Pick<StaffIdentity, 'roles'>) {
  return !frontDeskAccount(user) && !user.roles.some((r) => r.role === 'cashier');
}

export function canSee(
  user: Pick<StaffIdentity, 'roles' | 'grants'>,
  path: string,
  property?: string,
  outlet?: string,
) {
  if (frontDeskAccount(user, property)) {
    if (property && !user.roles.some((r) => r.propertyId === property)) return false;
    if (path === '/security') return true;
    if (
      !user.roles.some(
        (r) => r.role === 'front_desk' && !r.outletId && (!property || property === r.propertyId),
      )
    )
      return false;
    if (
      ![
        '/reception',
        '/reception-folios',
        '/management/hotel-controls',
        '/security',
        '/my-access',
        '/my-shifts',
        '/shift-handover',
        '/guides',
        '/notifications',
        '/people',
        '/support',
        '/service-dispatch',
        '/greetings',
        '/stock-requests',
        '/business-approvals',
      ].includes(path)
    )
      return false;
    if (path === '/reception-folios') return true;
  } else if (path === '/reception-folios') return false;
  if (path === '/stocktaking')
    return user.roles.some(
      (r) =>
        !r.outletId &&
        (!property || r.propertyId === property) &&
        stocktakingRoles.includes(r.role),
    );
  if (path === '/greetings')
    return user.roles.some(
      (r) =>
        (!property || property === r.propertyId) &&
        (!outlet || !r.outletId || r.outletId === outlet) &&
        greetingRights(
          {
            ...user,
            roles: user.roles.filter((x) => !outlet || !x.outletId || x.outletId === outlet),
          },
          r.propertyId,
        ).length > 0,
    );
  if (path === '/business-approvals')
    return user.roles.some((r) => !property || r.propertyId === property);
  if (path === '/my-balances' || path === '/assisted-orders')
    return takesOrders(user, property, outlet);
  if (user.roles.some((r) => r.role === 'director')) {
    if (
      [
        '/finance',
        '/reports',
        '/reception',
        '/people',
        '/all-orders',
        '/hotel-operations',
        '/approvals',
        '/management/hotel-controls',
        '/promotions',
        '/service-dispatch',
        '/sales-archive',
        '/order-discounts',
        '/my-shifts',
        '/duty-stock',
        '/management/outlet-menu',
        '/management/qr-cards',
        '/management/outlets',
        '/management/dishes',
        '/management/destinations',
        '/management/guest-information',
      ].includes(path) ||
      storePage(path) ||
      path === '/breakfast' ||
      path === '/breakfast-receipts'
    )
      return user.roles.some(
        (r) => r.role === 'director' && !r.outletId && (!property || r.propertyId === property),
      );
    return (
      [
        '/payment-verification',
        '/balance-ranking',
        '/sales-ranking',
        '/shift-reports',
        '/staff-shifts',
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
      ].includes(path) &&
      user.roles.some(
        (r) =>
          r.role === 'director' &&
          (!property || r.propertyId === property) &&
          (!outlet || !r.outletId || r.outletId === outlet),
      )
    );
  }
  const roles = user.roles.filter(
    (r) =>
      (!property || r.propertyId === property) && (!outlet || !r.outletId || r.outletId === outlet),
  );
  if (path === '/reception')
    return roles.some(
      (r) =>
        !r.outletId &&
        (['front_desk', 'property_admin', 'group_admin'].includes(r.role) ||
          user.grants?.some(
            (g) =>
              !g.outletId && g.propertyId === r.propertyId && g.tasks.includes('reception.view'),
          )),
    );
  if (path === '/hotel-operations') return roles.length > 0;
  if (
    path === '/executive-orders' &&
    roles.some((r) => ['group_admin', 'property_admin', 'manager', 'accountant'].includes(r.role))
  )
    return true;
  if (
    roles.some((r) => r.role === 'hotel_manager' && !r.outletId) &&
    ['/team', '/transactions', '/god-view', '/outlet-comparison', '/performance-targets'].includes(
      path,
    )
  )
    return true;
  if (path === '/credentials') return roles.some((r) => r.role === 'group_admin' && !r.outletId);
  if (path === '/duty-stock')
    return (
      roles.some((r) =>
        [
          'group_admin',
          'supervisor',
          'property_admin',
          'accountant',
          'manager',
          'cashier',
          'stock_keeper',
        ].includes(r.role),
      ) ||
      !!user.grants?.some(
        (g) =>
          (!property || property === g.propertyId) &&
          (!outlet || !g.outletId || g.outletId === outlet) &&
          g.tasks.some((k) =>
            ['stock.count', 'stock.adjust', 'stock.manage', 'stock.view'].includes(k),
          ),
      )
    );
  if (path === '/accounts' || path === '/stores') {
    const finance = path === '/accounts';
    if (
      !finance &&
      (roles.some(
        (r) => r.role === 'stock_keeper' && (!outlet || !r.outletId || r.outletId === outlet),
      ) ||
        user.grants?.some(
          (g) =>
            (!property || g.propertyId === property) &&
            (!outlet || !g.outletId || g.outletId === outlet) &&
            g.tasks.includes('stock.view'),
        ))
    )
      return true;
    return (
      roles.some(
        (r) =>
          (finance || !r.outletId) &&
          ['group_admin', 'property_admin', 'manager', 'accountant'].includes(r.role),
      ) ||
      !!user.grants?.some(
        (g) =>
          (!property || g.propertyId === property) &&
          (!g.outletId || (finance && (!outlet || outlet === g.outletId))) &&
          g.tasks.includes(finance ? 'finance.read' : 'stock.manage'),
      )
    );
  }
  if (
    path === '/staff-shifts' &&
    roles.some((r) =>
      [
        'accountant',
        'supervisor',
        'hotel_manager',
        'manager',
        'property_admin',
        'group_admin',
      ].includes(r.role),
    )
  )
    return true;

  if (['/sales-ranking', '/balance-ranking', '/payment-verification'].includes(path))
    return roles.some((r) =>
      ['manager', 'accountant', 'group_admin', 'property_admin'].includes(r.role),
    );
  if (path === '/shift-reports') return roles.length > 0;
  if (path === '/sales-archive')
    return roles.some((r) => !r.outletId && ['group_admin', 'property_admin'].includes(r.role));
  if (path !== '/split-orders' && splitPages.some((page) => page.to === path)) {
    if (!canSee(user, '/split-orders', property, outlet)) return false;
    const lead = roles.some((r) => ['manager', 'property_admin', 'group_admin'].includes(r.role));
    const cashier = roles.some((r) => cashierAccess(r));
    if (path === '/split-reconciliation' || path === '/split-reports') return lead;
    if (path === '/split-collections')
      return (
        cashier ||
        lead ||
        !!user.grants?.some(
          (g) =>
            (!property || property === g.propertyId) &&
            (!outlet || !g.outletId || outlet === g.outletId) &&
            g.tasks.includes('split.collect'),
        )
      );
    if (path === '/split-actions' || path === '/split-sales' || path === '/split-unassigned')
      return (
        lead ||
        cashier ||
        roles.some((r) => r.role === 'waiter') ||
        !!user.grants?.some(
          (g) =>
            (!property || property === g.propertyId) &&
            (!outlet || !g.outletId || outlet === g.outletId) &&
            (g.tasks.includes('orders.take') || g.tasks.includes('split.collect')),
        )
      );
    return true;
  }
  if (path === '/promotions')
    return roles.some(
      (r) =>
        ASSISTED_ORDER_ROLES.some((allowed) => allowed === r.role) ||
        (r.role === 'group_admin' && !r.outletId),
    );
  if (
    path === '/team' &&
    roles.some((r) => ['group_admin', 'property_admin', 'manager', 'accountant'].includes(r.role))
  )
    return true;
  if (path === '/order-discounts')
    return roles.some((r) => ['group_admin', 'property_admin', 'manager'].includes(r.role));
  if (path === '/people') return roles.some((r) => r.role !== 'director');
  if (['/guides', '/support', '/support-requests', '/support-reminders'].includes(path))
    return roles.length > 0;
  if (
    user.grants?.some(
      (g) =>
        path !== '/management/hotel-controls' &&
        grantedPage(g, policyPath(path)) &&
        (!property || g.propertyId === property) &&
        (!outlet || !g.outletId || g.outletId === outlet),
    )
  )
    return true;
  return roles.some((r) => {
    if (path === '/management/hotel-controls')
      return (
        !r.outletId &&
        (['group_admin', 'property_admin', 'front_desk', 'accountant'].includes(r.role) ||
          !!user.grants?.some(
            (g) =>
              g.propertyId === r.propertyId &&
              !g.outletId &&
              g.tasks.some((t) => t.startsWith('repair.') || t.startsWith('drawer.')),
          ))
      );
    if (r.role === 'group_admin' && r.outletId) return path === '/' || path === '/security';
    const desk = teamPage(path);
    if (desk)
      return (
        STAFF_ACCESS_GROUPS.some((g) => g.role === r.role) &&
        deskRole(desk.id, r.role, !!r.outletId)
      );
    const base = STAFF_PORTAL_PAGES.find((p) => p.to === path);
    if (base)
      return (
        canOpenStaffPage({ roles: [r] }, base) || (path === '/restaurant' && r.role === 'manager')
      );
    if (path === '/my-orders' || path === '/summary')
      return (
        r.role === 'group_admin' ||
        ASSISTED_ORDER_ROLES.some((x) => r.role === x) ||
        (path === '/summary' && r.role === 'accountant')
      );
    if (path === '/split-orders')
      return STAFF_ACCESS_GROUPS.some((g) => g.role === r.role && g.role !== 'accountant');
    return false;
  });
}
export function task(
  user: StaffIdentity | null,
  propertyId: string | undefined,
  outletId: string | undefined,
  ...tasks: StaffTask[]
) {
  return (
    !!propertyId &&
    !!user?.grants?.some(
      (g) => grantCovers(g, propertyId, outletId) && tasks.some((k) => g.tasks.includes(k)),
    )
  );
}
export type AccessGroup = {
  role: string;
  members: number;
  propertyWide: number;
  exceptions: number;
  rights?: Record<string, boolean>;
};
export type AccessAssignment = {
  id: string;
  userId: string;
  name: string;
  role: string;
  outletId: string | null;
  outlet: string | null;
  revision: number;
  tasks: StaffTask[];
};
export type PageAccess = {
  propertyId: string;
  view: string;
  groups: AccessGroup[];
  assignments: AccessAssignment[];
};
const breakfastRights: Record<string, string> = {
  view: 'View register',
  occupancy: 'Confirm rooms',
  guests: 'Manage guests',
  approve: 'Approve extras',
  requests: 'Record meals',
  prepare: 'Prepare meals',
  delivery: 'Room delivery',
  payment: 'Payment workflow',
  correct: 'Correct service',
  reports: 'Reports',
  identity: 'Guest references',
  financial: 'Delivery bills',
  close: 'Close service',
  audit: 'Print exceptions',
  afterHours: 'After-hours service',
};
export const notes: Record<string, string> = {
  '/management/hotel-controls':
    'These are property-wide defaults. The owner assigns specialist duties in Hotel controls under Governance. An outlet or page task alone cannot grant these rights.',
  '/': 'Live property data needs a property-wide management assignment.',
  '/assisted-orders': 'Menu availability, outlet rules and cashier restrictions apply.',
  '/assisted-orders/cashier': 'Cashiers and hotel-wide super admins with MFA can collect payments.',
  '/assisted-orders/table-checks':
    'An assigned cashier or hotel-wide super admin with MFA can confirm payment. A check must be settled before closing.',
  '/kds': 'Station filters and order status determine which tickets can change.',
  '/runner': 'Delivery ownership, proof and approval checks still apply.',
  '/manager':
    'Adjustment limits, independent approval and MFA still apply. Property-wide reports require property scope.',
  '/all-orders':
    'Transaction policy and separate confirmations protect adjustments and permanent deletion.',
  '/reports':
    'Only explicitly shared reports within the permitted pack and outlet scope can be opened.',
  '/finance':
    'Reporting and cash scope are separate. Expense approvals require a different authorised person.',
  '/staff-shifts':
    'Changes require verification and a reason. Staff cannot extend their own shifts.',
  '/summary': 'The selected period and assignment limit the available reports.',
  '/management/inventory':
    'Inventory access covers the whole Store & Inventory group. Store duties and independent approvals still apply.',
  '/management/catalogue/sku':
    'Property-wide defaults. Separate registrar and inventory assignments can extend access.',
  '/restaurant': 'Category changes need property-wide administrative access.',
  '/breakfast':
    'Property-wide defaults. Outlet coverage, individual overrides and temporary approvals can change these rights. Management can review service and receipts. Only operational staff can enter orders.',
  '/breakfast-receipts':
    'Financial or payment access is required. Printing also needs ordering access at the billing outlet.',
  '/split-orders': 'Routing must be enabled. Receiving outlet and station rules apply.',
  '/security': 'These controls only affect the signed-in account.',
};
export function groupActions(
  path: string,
  role: StaffAccessRole | 'manager',
  live?: AccessGroup,
): string[] {
  const who = { roles: [{ role, propertyId: 'reference-property' }] };
  const owner = role === 'group_admin',
    admin = owner || role === 'property_admin',
    lead = admin || role === 'manager';
  if (role === 'hotel_manager') {
    const tasks = hotelManagerTasks.filter((k) => STAFF_TASKS[k][0] === policyPath(path));
    if (tasks.length) return tasks.map((k) => STAFF_TASKS[k][1]);
    if (path === '/team') return ['Manage operational staff and shift supervisors with MFA'];
    if (path === '/duty-stock') return ['Review stock balances and movements'];
    if (['/transactions', '/god-view', '/outlet-comparison', '/performance-targets'].includes(path))
      return ['Review transactions and performance within reporting access'];
  }
  if (path === '/greetings')
    return greetingRights(who, 'reference-property').map((t) => STAFF_TASKS[t][1]);
  if (path === '/staff-shifts')
    return lead ||
      role === 'hotel_manager' ||
      role === 'supervisor' ||
      role === 'accountant' ||
      role === 'director'
      ? [
          'Review shifts and transactions',
          role === 'supervisor'
            ? 'Print own summaries. Team printing and spreadsheets require separate permissions.'
            : 'Print staff summaries',
          ...(role === 'supervisor' || role === 'accountant' || role === 'director'
            ? []
            : ['Extend shifts and decide requests']),
        ]
      : [];
  if (path === '/shift-reports')
    return [
      lead || role === 'director' ? 'Review shifts within permitted outlets' : 'Review own shifts',
    ];
  if (path === '/my-access') return ['View your own roles and additional permissions'];
  if (path === '/executive-analytics')
    return role === 'director' || owner
      ? ['Review executive statistics within assigned outlets']
      : [];
  if (path === '/tax-compliance')
    return owner || role === 'director' || role === 'accountant'
      ? ['Review tax records within reporting access']
      : [];
  if (path === '/transactions')
    return lead || role === 'director' || role === 'accountant'
      ? ['Review orders and payments within reporting access']
      : [];
  if (['/god-view', '/outlet-comparison', '/performance-targets'].includes(path))
    return owner || role === 'manager' || role === 'accountant' || role === 'director'
      ? ['View performance within reporting access']
      : [];
  if (path === '/team')
    return lead
      ? ['Manage staff within assigned outlets (managers and administrators)']
      : ['director', 'accountant'].includes(role)
        ? ['Read staff records within assigned outlets']
        : [];
  const desk = teamPage(path);
  if (desk) {
    if (!deskRole(desk.id, role, false)) return [];
    switch (desk.id) {
      case 'service-dispatch':
        return [
          'Monitor and escalate assigned queues',
          ...(lead || role === 'front_desk' ? ['Route and assign requests'] : []),
        ];
      case 'my-shifts':
        return [
          'View rota and submit availability or swaps',
          ...(lead ? ['Review team requests'] : []),
        ];
      case 'shift-handover':
        return [
          'Log, acknowledge and follow up issues',
          ...(lead ? ['Resolve and reopen team issues'] : []),
        ];
      case 'stock-requests':
        return [
          'Request stock and track own transfers',
          ...(lead ? ['Review team transfers'] : []),
        ];
      case 'approvals':
        return ['Review outstanding items within assigned permissions'];
      case 'notifications':
        return ['Search personal alerts and mark them read'];
    }
  }
  const actions = (...ids: string[]) =>
    STAFF_ACTION_ACCESS.filter((a) => ids.includes(a.id) && canPerformStaffAction(who, a)).map(
      (a) => a.label,
    );
  if (path === '/management/hotel-controls')
    return [
      ...(owner ? ['Set policies and duties', 'Review personnel and audit evidence'] : []),
      ...(admin ? ['Manage centres, room types and inspections'] : []),
      ...(admin || role === 'accountant'
        ? ['Reconcile accounts and review financial requests']
        : []),
      ...(admin || role === 'front_desk' ? ['Manage local room bookings'] : []),
    ];
  if (path in handoffs)
    return owner ? ['Open ' + handoffs[path] + ' in QR Admin with a separate sign-in'] : [];
  if (path === '/breakfast' || path === '/breakfast-receipts') {
    if (!live?.rights?.view) return [];
    if (path === '/breakfast-receipts')
      return [
        'Review bills',
        'Print eligible checks and receipts',
        ...(lead ? ['Create room delivery orders for any service date'] : []),
      ];
    return [
      ...Object.entries(breakfastRights).flatMap(([k, label]) => (live.rights?.[k] ? [label] : [])),
      ...(admin ||
      role === 'manager' ||
      (live.rights?.approve &&
        live.rights?.correct &&
        live.rights?.requests &&
        live.rights?.occupancy)
        ? ['Record service and bill room delivery on any date']
        : []),
    ];
  }
  if (path === '/management/catalogue/sku')
    return lead
      ? [
          'Search, register and print codes',
          'Review submissions',
          ...(admin ? ['Manage barcode policy'] : []),
        ]
      : role === 'accountant'
        ? ['Look up products and codes']
        : [];
  if (path === '/credentials')
    return owner ? ['Manage encrypted credentials with additional verification'] : [];
  if (path === '/duty-stock')
    return lead || role === 'supervisor' || role === 'accountant' || role === 'director'
      ? ['Review outlet stock and authorised changes']
      : role === 'cashier' || role === 'stock_keeper'
        ? ['Count stock at the start and end of your shift']
        : [];
  if (path === '/accounts')
    return lead || role === 'accountant' ? ['Review scoped sales, receipts and closing tasks'] : [];
  if (path === '/stocktaking')
    return stocktakingRoles.includes(role)
      ? ['Open stocktaking within the authorised property']
      : [];
  if (path === '/stores' || storePage(path))
    return admin
      ? ['Manage stores, stock and purchases', 'Review transfers, counts and production']
      : role === 'stock_keeper'
        ? [
            'Record stock within assigned locations',
            'Receive goods, count stock and request transfers',
          ]
        : role === 'accountant'
          ? ['Review inventory and accounts']
          : role === 'manager'
            ? ['Review stock and store documents']
            : [];
  if (!canSee(who, path)) return [];
  switch (path) {
    case '/':
      return ['Open assigned workspaces', ...(lead ? ['Monitor live service'] : [])];
    case '/business-approvals':
      return ['Review your requests and authorised decisions'];
    case '/security':
      return ['Change password and PIN', 'Manage passkeys, cards and sessions'];
    case '/assisted-orders':
      return [
        'Build and submit orders',
        'Place service requests',
        'Print bills',
        ...(lead || role === 'front_desk' ? ['Review eligible folios'] : []),
      ];
    case '/assisted-orders/cashier':
      return [
        'Operate till',
        'Collect cash and print receipts',
        ...actions('confirm', 'correctMethod', 'changeRecorded'),
      ];
    case '/assisted-orders/table-checks':
      return [
        'Open checks and review rounds',
        'Print bills and close settled checks',
        ...(cashierAccess({ role }) ? ['Settle rounds and split payments'] : []),
      ];
    case '/kds':
      return [
        'Review tickets',
        ...actions(
          'acceptOrder',
          'rejectOrder',
          'advanceStatus',
          'updateItemStatus',
          'mark86',
          'pauseOutlet',
        ),
      ];
    case '/runner':
      return [
        'View ready orders and service requests',
        ...actions(
          'claimOrder',
          'createDeliveryProofUpload',
          'markDeliveryException',
          'partialVoid',
        ),
      ];
    case '/manager':
      return [
        'Review live orders and performance',
        'Plan shifts and run reports',
        ...actions('requestAction', 'approve', 'reject'),
      ];
    case '/finance':
      return [
        'Review reports and spending',
        ...actions('createExpense', 'decideExpense', 'createBudget', 'openDay', 'closeDay'),
        ...(admin ? ['Maintain suppliers and categories'] : []),
      ];
    case '/all-orders':
      return [
        'Search orders and review bills',
        'Reassign staff sales credit within the outlet',
        'Move eligible orders between outlets and preserve staff credit',
        'Request eligible adjustments',
        ...actions('changeRecorded'),
        ...(owner ? ['Permanently delete with confirmation and audit'] : []),
      ];
    case '/reports':
      return [
        'Search, preview and download shared reports',
        'Save views and set notifications',
        owner
          ? 'All shared packs'
          : admin
            ? 'Operations, finance, payments and products'
            : 'Operations and products',
      ];
    case '/restaurant':
      return [
        'Review tables, groups and categories',
        ...(admin ? ['Edit categories, tables and groups'] : []),
      ];
    case '/management/outlets':
      return ['Manage outlet details, hours and ordering status'];
    case '/management/destinations':
      return ['Manage rooms, tables and directions'];
    case '/promotions':
      return [
        'View eligible campaigns and promo-code requirements',
        ...(owner ? ['Manage campaigns in QR Admin'] : []),
      ];
    case '/order-discounts':
      return ['Apply an eligible discount within the assigned outlet and limit'];
    case '/management/outlet-menu':
      return ['Assign products, prices, availability and promotions'];
    case '/management/qr-cards':
      return ['Prepare, preview and export approved QR cards'];
    case '/management/guest-information':
      return ['Preview and download the published guest card'];
    case '/sales-archive':
      return ['View archived sales when enabled by the Super Admin'];
    case '/split-reports':
      return lead ? ['Review outlet response times and sales credit'] : [];
    case '/split-reconciliation':
      return lead ? ['Archive reviewed paid tickets and allocate historical sales'] : [];
    case '/split-collections':
      return cashierAccess({ role })
        ? ['Collect verified balances']
        : lead
          ? ['Monitor outstanding balances']
          : [];
    case '/split-unassigned':
    case '/split-actions':
      return ['Review split orders, confirm authorised payments and request changes'];
    case '/split-sales':
      return lead ? ['Assign or move sales credit'] : ['Review and take eligible sales'];
    case '/split-dashboard':
      return ['Monitor routed orders and alerts'];
    case '/split-incoming':
    case '/split-outgoing':
    case '/split-orders':
      return lead
        ? ['Monitor and prepare tickets', 'Resolve preparation issues']
        : role === 'kitchen'
          ? ['Prepare food and drink tickets']
          : role === 'bar'
            ? ['Prepare drink tickets']
            : ['Monitor routed orders'];
    case '/my-orders':
      return ['Review personal order history and eligible documents'];
    case '/summary':
      return [
        'Review and print own summaries',
        ...(lead || role === 'accountant' ? ['View authorised outlet and hotel totals'] : []),
      ];
    default:
      return ['Manage products, photos, prices and stock', 'Export product lists and details'];
  }
}
