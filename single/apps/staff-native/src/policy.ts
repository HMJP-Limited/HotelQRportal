import {
  STAFF_PORTAL_PAGES,
  canOpenStaffPage,
  hasStaffAccessRole,
  isStaffHotelOwner,
  takesOrders,
  frontDeskAccount,
  receptionProperty,
  type StaffRoleAssignment,
} from '../../../packages/contracts/src/staff-permissions';
export { orderTotals } from '../../../packages/contracts/src/pricing';
import {
  grantCovers,
  grantedPage,
  propertyTask,
  staffTaskKeys,
  type StaffTask,
  type StaffGrant,
} from '../../../packages/contracts/src/staff-tasks';
export type User = {
  supervisor?: boolean;
  grants?: StaffGrant[];
  id: string;
  name: string;
  email: string;
  roles: StaffRoleAssignment[];
};
export type Outlet = {
  id: string;
  propertyId: string;
  nameI18n: { en: string };
  isAcceptingOrders: boolean;
};
export function frontDeskHome(user: User, locked = false) {
  if (!frontDeskAccount(user)) return undefined;
  const property = receptionProperty(user);
  if (locked || !property)
    throw Error('Reception needs a property-wide Front Desk account on an unlocked staff device.');
  return property;
}
export function scope(user: User, outlet: Outlet) {
  const roles = user.roles.filter(
    (r) =>
      (r.role === 'group_admin' && !r.outletId) ||
      (r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outlet.id)),
  );
  const has = (...keys: string[]) => hasStaffAccessRole({ roles }, ...keys);
  const propertyWide =
    isStaffHotelOwner({ roles }) || roles.some((r) => !r.outletId && r.role === 'property_admin');
  const grants = (user.grants ?? [])
    .filter(
      (g) =>
        grantCovers(g, outlet.propertyId, outlet.id) &&
        Array.isArray(g.tasks) &&
        roles.some(
          (r) => r.propertyId === g.propertyId && (r.outletId || null) === (g.outletId || null),
        ),
    )
    .map((g) => ({
      ...g,
      tasks: g.tasks.filter((t) => staffTaskKeys.includes(t) && (!propertyTask(t) || !g.outletId)),
    }));
  const task = (...keys: StaffTask[]) => grants.some((g) => keys.some((k) => g.tasks.includes(k)));
  // Check the whole hotel before a scoped grant or an offline replay can expose order entry.
  const canOrder = takesOrders({ ...user, grants }, outlet.propertyId, outlet.id);
  const basic = (path: string) =>
    (!['/assisted-orders', '/my-balances'].includes(path) || canOrder) &&
    STAFF_PORTAL_PAGES.some(
      (p) => p.to === path && !!roles.length && canOpenStaffPage({ roles }, p),
    );
  const pages = STAFF_PORTAL_PAGES.filter(
    (p) =>
      (!frontDeskAccount(user) || p.to === '/security' || p.to === '/greetings') &&
      (!['/assisted-orders', '/my-balances'].includes(p.to) || canOrder) &&
      (basic(p.to) ||
        (p.to === '/restaurant' && has('manager')) ||
        grants.some((g) => grantedPage(g, p.to))),
  );
  return {
    roles,
    has,
    pages,
    propertyWide,
    task,
    basic,
    tasks: [...new Set(grants.flatMap((g) => g.tasks))].sort(),
  };
}
import { localMethod } from './pilot32';
export const cash = 'cash_on_delivery';
export function replayable(row: any, user: User, outlet: Outlet) {
  return (
    row.user === user.id &&
    row.outlet === outlet.id &&
    row.body.outletId === outlet.id &&
    row.body.requestId === row.id &&
    localMethod(row.body.payment?.method) &&
    !row.body.waiverReason &&
    Object.keys(row.body.payment).length === 1 &&
    scope(user, outlet).pages.some((p) => p.to === '/assisted-orders')
  );
}
export function buildLine(
  item: any,
  counts: Record<string, number>,
  quantity: number,
  notes: string,
) {
  let unitPriceMinor = Number(item.priceMinor);
  const selectedModifiers = [],
    options = [];
  for (const g of item.modifierGroups ?? []) {
    let count = 0;
    for (const o of g.options) {
      const qty = counts[o.id] ?? 0;
      if (qty) {
        count += qty;
        unitPriceMinor += qty * Number(o.priceDeltaMinor);
        selectedModifiers.push({ groupId: g.id, optionId: o.id, qty });
        options.push(qty + ' × ' + o.name);
      }
    }
    if (count < g.min || (g.max != null && count > g.max) || (g.type === 'single' && count > 1))
      throw Error('Check selection for ' + g.name);
  }
  if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0 || quantity < 1 || quantity > 99)
    throw Error('Check price and quantity');
  return {
    name: item.name,
    options: options.join(', '),
    entry: {
      outletMenuItemId: item.id,
      ...(item.scanLinkId ? { scanLinkId: String(item.scanLinkId) } : {}),
      quantity,
      selectedModifiers,
      unitPriceMinor,
      notes: notes.trim() || null,
    },
  };
}
export function freshIds(previous: Set<string> | undefined, rows: { id: string }[]) {
  return previous ? rows.filter((r) => !previous.has(r.id)) : [];
}
const shortcuts: Record<string, string> = {
  '/': 'Home',
  '/assisted-orders': 'Order',
  '/assisted-orders/cashier': 'Till',
  '/assisted-orders/table-checks': 'Tables',
  '/runner': 'Delivery',
  '/kds': 'Kitchen',
  '/manager': 'Manager',
  '/finance': 'Finance',
  '/reports': 'Reports',
};
export function navigation(access: ReturnType<typeof scope>, saved?: string | null) {
  const stations = access.pages
    .filter((p) => shortcuts[p.to])
    .map((p) => ({
      ...p,
      short:
        p.to === '/kds' &&
        access.roles.some((r) => r.role === 'bar') &&
        !access.roles.some((r) => r.role === 'kitchen')
          ? 'Bar'
          : shortcuts[p.to]!,
    }));
  const defaults: Record<string, string> = {
    group_admin: '/',
    property_admin: '/',
    manager: '/manager',
    cashier: '/assisted-orders/cashier',
    accountant: '/finance',
    waiter: '/assisted-orders',
    front_desk: '/reception',
    kitchen: '/kds',
    bar: '/kds',
    runner: '/runner',
  };
  const first =
    Object.entries(defaults).find(
      ([key, path]) =>
        access.roles.some((r) => r.role === key) && stations.some((p) => p.to === path),
    )?.[1] ?? '/';
  const selected = new Set(['/', first]);
  for (const key of ['/assisted-orders', '/assisted-orders/cashier', ...stations.map((p) => p.to)])
    if (selected.size < 4 && stations.some((p) => p.to === key)) selected.add(key);
  return {
    stations,
    initial: receptionProperty(access)
      ? '/reception'
      : (stations.find((p) => p.to === saved)?.to ?? first),
    tabs: stations.filter((p) => selected.has(p.to)),
  };
}
