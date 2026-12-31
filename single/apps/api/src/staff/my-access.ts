import { policy as correctionPolicy } from '../manager/shift-correction.js';
import { greetingRights } from '@hotelqr/contracts';
import { takesOrders } from '@hotelqr/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { hotelManagerTasks, STAFF_TASKS } from '@hotelqr/contracts';
import type { StaffUserData as Actor } from '../common/decorators/request.decorators.js';
import { directorScope } from '../manager/director-policy.js';
import { areas, permits, reportingRoles } from '../manager/oversight-access.js';
import { rights } from '../manager/transaction-policy.js';
import { breakfastAccess, capabilities } from '../order/breakfast-access.js';
import { finance, policy, role, supervisor, transferRoles } from '../order/executive-access.js';
import { myTasks } from './tasks.js';

type DB = Prisma.TransactionClient;
type Entry = { area: string; label: string; additional: boolean; note?: string; outletId?: string };
const reports = {
  transactions: 'Transaction Centre',
  god: 'God View',
  tax: 'Tax reports',
  prepare: 'Prepare the tax register',
  file: 'Record tax filing and payment',
  nrs: 'NRS operations',
  export: 'Print and export authorised reports',
};
const decisions = {
  cancel: 'Cancel an order',
  void: 'Void a full order',
  partial_void: 'Void selected items',
  refund: 'Issue a refund',
  comp: 'Apply a complimentary adjustment',
  correction: 'Correct a recorded payment method',
  discount: 'Apply or change an order discount',
};
const breakfast = {
  view: 'Open the breakfast register',
  occupancy: 'Manage room occupancy',
  guests: 'Register breakfast guests',
  approve: 'Approve extra breakfasts',
  requests: 'Record breakfast requests',
  prepare: 'Manage kitchen preparation',
  delivery: 'Manage room deliveries',
  payment: 'Record delivery payments',
  correct: 'Correct breakfast records',
  reports: 'View breakfast reports',
  identity: 'View guest references',
  financial: 'View breakfast charges',
  close: 'Close breakfast service',
  audit: 'View the breakfast audit history',
  afterHours: 'Work outside service hours',
};
const director = {
  finance: 'Financial performance',
  ranking: 'Performance rankings',
  rooms: 'Room performance',
  inventory: 'Inventory insights',
  exceptions: 'View exceptions',
  statement: 'Personal executive statement',
  customise: 'Customise God View',
  approve: 'Executive decisions',
  register: 'Executive register',
  review: 'Review exceptions',
  ai: 'AI analysis',
  email: 'Scheduled email reports',
};

// Never serialize policy objects, other assignees, or the executive directory.
export async function personalAccess(db: DB, actor: Actor) {
  if (actor.lockedStation || actor.id.startsWith('assist_')) throw new ForbiddenException();
  const reporting = actor.roles.some((r) => r.role === 'director');
  if (reporting && actor.roles.some((r) => r.role !== 'director')) throw new ForbiddenException();
  const grants = reporting ? [] : await myTasks(db, actor);
  const properties = [];
  for (const p of new Set(actor.roles.map((r) => r.propertyId))) {
    const assigned = actor.roles.filter((r) => r.propertyId === p);
    const ids = assigned.flatMap((r) => r.outletId ?? []);
    const hotel = await db.property.findUniqueOrThrow({
      where: { id: p },
      select: { name: true, baseCurrency: true },
    });
    const outlets = (
      await db.outlet.findMany({
        where: {
          propertyId: p,
          status: 'active',
          ...(assigned.every((r) => r.outletId) ? { id: { in: ids } } : {}),
        },
        select: { id: true, nameI18n: true },
      })
    )
      .map((o) => {
        const names = o.nameI18n as Record<string, string>;
        return { id: o.id, name: names.en ?? Object.values(names)[0] ?? 'Outlet' };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const roles = assigned
      .filter((r) => !r.outletId || outlets.some((o) => o.id === r.outletId))
      .map(({ role, propertyId, outletId }) => ({ role, propertyId, outletId }));
    if (!roles.length) continue;
    const entries: Entry[] = [];
    properties.push({ id: p, name: hotel.name, outlets, roles, entries });
    // Even hotel-configured features must never imply an outlet-only employee
    // has an assignment across the property.
    const scopes = roles.some((r) => !r.outletId) ? [undefined] : outlets.map((o) => o.id);
    const add = (
      area: string,
      label: string,
      additional = false,
      note?: string,
      outletId?: string,
    ) => {
      for (const site of outletId ? [outletId] : scopes)
        entries.push({ area, label, additional, note, outletId: site });
    };
    for (const task of greetingRights({ roles }, p))
      add('Greetings & Celebrations', STAFF_TASKS[task][1]);
    for (const r of roles)
      if (
        ['supervisor', 'hotel_manager', 'manager', 'group_admin', 'property_admin'].includes(r.role)
      )
        add(
          'Staff shifts',
          STAFF_TASKS[r.role === 'supervisor' ? 'shifts.review' : 'shifts.manage'][1],
          false,
          undefined,
          r.outletId ?? undefined,
        );
    const defaults = await correctionPolicy(db, p);
    for (const r of roles) {
      if (r.role === 'accountant' || r.role === 'director')
        add(
          'Staff shifts',
          STAFF_TASKS['shifts.review'][1],
          false,
          undefined,
          r.outletId ?? undefined,
        );
      for (const [key, task] of [
        ['backdate', 'shifts.backdate'],
        ['missing', 'shifts.create_missing'],
      ] as const) {
        if (r.role === 'group_admin' || defaults[key].some((x) => x === r.role))
          add('Staff shifts', STAFF_TASKS[task][1], false, undefined, r.outletId ?? undefined);
      }
    }
    const { roles: reportRoles, config } = await reportingRoles(db, actor, p);
    const fullTax = reportRoles.some((r) => !r.outletId && permits(r.role, config, 'tax'));
    for (const r of reportRoles) {
      if (r.outletId && !outlets.some((o) => o.id === r.outletId)) continue;
      if (r.role === 'hotel_manager' && !r.outletId) {
        add('Shifts & team', 'Manage operational staff and shift supervisors with MFA');
        add(
          'Guest service',
          'Track guest complaints, assign follow-up and resolve or reopen cases',
        );
      }
      if (['director', 'accountant', 'property_admin', 'group_admin', 'manager'].includes(r.role)) {
        const read = r.role === 'director' || r.role === 'accountant';
        add(
          'Shifts & team',
          read ? 'View staff directory' : 'Manage staff within assigned outlets',
          false,
          undefined,
          r.outletId,
        );
      }
      for (const area of areas) {
        if (!permits(r.role, config, area)) continue;
        if (['prepare', 'file', 'nrs'].includes(area) && (r.outletId || !fullTax)) continue;
        const inherited = permits(r.role, { profile: 'default', grants: [], revision: 0 }, area);
        add('Reports & oversight', reports[area], !inherited, undefined, r.outletId);
      }
    }
    const account = await policy(db, p);
    const blocked = account.disabled.includes(actor.id) || account.removed.includes(actor.id);
    const manual = account.directors.includes(actor.id);
    const executive = 'Executive orders';
    if (reporting) {
      const { config: settings, full } = await directorScope(db, p, actor.id);
      for (const key of settings.grants) {
        if (key === 'approve' && blocked) continue;
        if (key === 'rooms' && !full) continue;
        for (const r of roles)
          add(
            'Director workspace',
            director[key],
            false,
            key === 'approve' ? 'God View → My Executive orders' : undefined,
            r.outletId,
          );
      }
      for (const r of roles)
        add(
          executive,
          'Move orders between other beneficiaries',
          false,
          'Requires MFA',
          r.outletId,
        );
      if (!blocked && (manual || settings.grants.includes('approve')))
        for (const r of roles)
          add(executive, 'Receive executive orders as a beneficiary', false, undefined, r.outletId);
      continue;
    }
    const memberships = await db.$queryRaw<
      { name: string; outlet: string | null }[]
    >`SELECT g.name,m.outlet_id AS outlet FROM staff_group_members m
       JOIN staff_access_groups g ON g.id=m.group_id JOIN staff_group_tree t ON t.id=m.group_id AND t.enabled
       JOIN role_assignments a ON a.id=m.assignment_id AND a."propertyId"=g.property_id AND a."userId"=m.user_id
          AND a.role=m.role AND a."outletId" IS NOT DISTINCT FROM m.outlet_id
       WHERE m.user_id=${actor.id} AND g.property_id=${p}`;
    for (const g of memberships)
      add('Custom access groups', g.name, true, undefined, g.outlet ?? undefined);
    const gm = roles.some((r) => r.role === 'hotel_manager' && !r.outletId);
    for (const g of grants.filter((g) => g.propertyId === p))
      for (const task of g.tasks.filter(
        (k) => k !== 'orders.take' || takesOrders({ ...actor, grants }, p),
      ))
        if (gm && !g.outletId && hotelManagerTasks.includes(task))
          add('General Manager', STAFF_TASKS[task][1]);
        else add('Assigned tasks', STAFF_TASKS[task][1], true, undefined, g.outletId ?? undefined);
    const owner = role(actor, p, ['group_admin']);
    if (owner) {
      add(
        executive,
        'Accept pending requests on behalf of eligible beneficiaries',
        false,
        'Executive orders → Accept on behalf',
      );
      add(
        executive,
        'Manage executive beneficiaries',
        false,
        'Executive orders → Executive accounts',
      );
      add('Promotion & discount', 'Manage promotions and codes');
    }
    if (!blocked && (owner || manual))
      add(executive, 'Receive executive orders as a beneficiary', !owner);
    const movers = await transferRoles(db, p, actor);
    const canRelease = account.daily > 0 && account.perOrder > 0;
    for (const { id } of outlets) {
      if (takesOrders({ ...actor, grants }, p, id)) {
        add(
          executive,
          'Request an executive order',
          false,
          'Choose an eligible beneficiary during order review.',
          id,
        );
        add('Promotion & discount', 'View active promotions and codes', false, undefined, id);
      }
      if (role(actor, p, [...supervisor, ...finance], id))
        add(executive, 'View the executive register', false, undefined, id);
      if (role(actor, p, movers, id))
        add(executive, 'Move orders between beneficiaries', false, undefined, id);
      if (owner || (canRelease && role(actor, p, supervisor, id)))
        add(
          executive,
          'Convert eligible orders to executive orders',
          false,
          owner ? undefined : 'Subject to per-order and daily release limits.',
          id,
        );
      for (const right of await rights(db, actor, p, id, true)) {
        if (!right.allowed && !right.delivery) continue;
        const notes = [];
        if (!right.allowed) notes.push('Your claimed deliveries only');
        if (right.action === 'correction' && !right.direct)
          notes.push('Your own recorded payments only');
        if (right.review) notes.push('Requires approval');
        if (right.limit !== null)
          notes.push(
            'Limit ' +
              hotel.baseCurrency +
              ' ' +
              (right.limit / 100).toLocaleString('en', { minimumFractionDigits: 2 }),
          );
        add('Order actions', decisions[right.action], right.personal, notes.join(' · '), id);
      }
    }
    const bp = await breakfastAccess(db, p, actor.id, roles);
    for (const key of capabilities)
      if (bp.rights[key]) {
        const limited = key === 'approve' && bp.approveLimit < 11;
        add(
          'Breakfast service',
          breakfast[key],
          limited || !!bp.overrides[key] || !bp.defaults[key],
          limited ? 'Delegated limit of ' + bp.approveLimit : undefined,
        );
      }
    const [sku] = await db.$queryRaw<
      { grant: string }[]
    >`SELECT settings->'grants'->>${actor.id} AS "grant" FROM sku_options WHERE property_id=${p}`;
    const tasks = grants.filter((g) => g.propertyId === p && !g.outletId).flatMap((g) => g.tasks);
    for (const r of roles.filter((r) => r.role === 'stock_keeper'))
      add(
        'Storekeeping',
        'Receive goods, record stock, request transfers and complete handovers',
        false,
        'Location duties and independent approval limits apply.',
        r.outletId ?? undefined,
      );
    for (const g of grants.filter(
      (g) => g.propertyId === p && g.tasks.includes('stock.view') && (!gm || g.outletId),
    ))
      add('Storekeeping', 'View inventory', true, 'Read only', g.outletId ?? undefined);
    const stock = sku?.grant === 'inventory' || tasks.includes('stock.manage');
    const manager = role(actor, p, supervisor);
    const admin = role(actor, p, ['group_admin', 'property_admin']);
    if (manager || stock || sku?.grant === 'registrar' || tasks.includes('sku.register'))
      add('Stock & barcodes', 'Register products and barcodes', !manager);
    if (manager || stock || role(actor, p, ['accountant']))
      add('Stock & barcodes', 'View inventory', !manager && !role(actor, p, ['accountant']));
    if (admin || stock) add('Stock & barcodes', 'Manage stock', !admin);
    const [support] = await db.$queryRaw<
      { settings: Record<string, boolean> }[]
    >`SELECT settings FROM staff_support_settings WHERE property_id=${p}`;
    for (const [key, label] of Object.entries({
      chat: 'Use help chat',
      voidRequests: 'Request a full void',
      executiveRequests: 'Request executive conversion',
      reminders: 'See outstanding balance reminders',
    })) {
      if (support?.settings[key] !== false)
        add('Staff support', label, false, 'For eligible orders within your assignments.');
    }
  }
  return { id: actor.id, name: actor.name, properties };
}
