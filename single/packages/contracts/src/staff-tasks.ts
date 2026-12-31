import { GREETING_TASKS, greetingOutletTask } from './greeting-access.js';
/** Additive tasks. Each server handler must explicitly opt in. */
export const STAFF_TASKS = {
  ...GREETING_TASKS,
  'report.view': ['/management/hotel-controls', 'View masked lodging performance and exceptions'],
  'report.export': ['/management/hotel-controls', 'Download audited lodging summaries'],
  'report.prepare': ['/management/hotel-controls', 'Prepare masked guest register reports'],
  'night.prepare': ['/management/hotel-controls', 'Prepare the lodging audit as finance staff'],
  'night.approve': [
    '/management/hotel-controls',
    'Approve lodging date advancement as finance staff',
  ],
  'drawer.open': ['/management/hotel-controls', 'Receive a counted reception till'],
  'drawer.move': ['/management/hotel-controls', 'Request safe drops and payouts'],
  'drawer.close': ['/management/hotel-controls', 'Declare blind counts and hand over'],
  'drawer.accept': ['/management/hotel-controls', 'Acknowledge incoming reception custody'],
  'drawer.review': [
    '/management/hotel-controls',
    'Review reception movements and resolve variances',
  ],
  'repair.block': ['/management/hotel-controls', 'Report faults and block rooms'],
  'repair.manage': ['/management/hotel-controls', 'Manage repair closures and affected bookings'],
  'repair.complete': ['/management/hotel-controls', 'Complete assigned repairs'],
  'repair.verify': ['/management/hotel-controls', 'Independently verify repairs'],
  'repair.clear': ['/management/hotel-controls', 'Clear verified maintenance blocks'],

  'reception.cleaning.release': [
    '/management/hotel-controls',
    'Approve inspected rooms for release',
  ],
  'reception.cleaning.queue': ['/management/hotel-controls', 'View the floor queue'],
  'reception.cleaning.assign': ['/management/hotel-controls', 'Assign or reassign cleaning'],
  'reception.cleaning.clean': ['/management/hotel-controls', 'Complete assigned cleaning'],
  'reception.cleaning.inspect': ['/management/hotel-controls', 'Inspect vacant rooms'],
  'reception.cleaning.prepare': ['/management/hotel-controls', 'Record room preparation needs'],
  'reception.ledger.checkout': ['/reception', 'Request or complete checkout'],
  'reception.ledger.release': ['/reception', 'Review a checkout request'],
  'reception.ledger.documents': ['/reception', 'Issue guest folio and receipt PDFs'],
  'reception.ledger.invoice': ['/reception', 'Issue permitted guest invoices'],
  'reception.ledger.copy': ['/reception', 'Reprint checkout documents'],
  'reception.ledger.view': ['/reception', 'Read guest folio statements'],
  'reception.ledger.match': ['/reception', 'Propose receipt matches'],
  'reception.ledger.review': ['/reception', 'Review imported advances'],
  'reception.ledger.claim': ['/reception', 'Submit payment claims'],
  'reception.ledger.supervise': ['/reception', 'Approve cash requests'],
  'reception.ledger.collect': ['/reception', 'Confirm approved cash collection'],
  'reception.ledger.verify': ['/reception', 'Reconcile electronic receipts'],
  'reception.ledger.reserve': ['/reception', 'Request company credit'],
  'reception.ledger.underwrite': ['/reception', 'Approve company billing'],
  'reception.ledger.exception': ['/reception', 'Approve capped credit exceptions'],
  'reception.ledger.post': ['/reception', 'Post eligible lodging nights'],
  'reception.ledger.split': ['/reception', 'Split guest folios'],
  'reception.stay.change': ['/reception', 'Request stay changes'],
  'reception.stay.move': ['/reception', 'Transfer checked-in guests'],
  'reception.stay.occupants': ['/reception', 'Change party size and release companions'],
  'reception.stay.approve': ['/reception', 'Review stay changes independently'],
  'reception.stay.card': ['/reception', 'Issue registration cards'],
  'reception.stay.key': ['/reception', 'Issue key instructions'],
  'reception.stay.reprint': ['/reception', 'Reprint stay documents'],
  'reception.admission.checkin': ['/reception', 'Check in confirmed guests'],
  'reception.admission.credit': ['/reception', 'Approve admission credit'],
  'reception.admission.early': ['/reception', 'Approve early arrival'],
  'reception.admission.move': ['/reception', 'Approve equivalent room at admission'],
  'reception.register.view': ['/reception', 'View masked occupants'],
  'reception.register.write': ['/reception', 'Record verified occupants'],
  'reception.register.visitor': ['/reception', 'Register and check out visitors'],
  'reception.register.overnight': ['/reception', 'Approve overnight conversion'],
  'reception.register.search': ['/reception', 'Search protected guest matches'],
  'reception.register.resolve': ['/reception', 'Review uncertain matches'],
  'reception.register.inspect': ['/reception', 'Inspect register details'],
  'reception.register.correct': ['/reception', 'Record supervised corrections'],
  'reception.register.upload': ['/reception', 'Upload handwritten registration'],
  'reception.register.read': ['/reception', 'Read restricted form versions'],
  'reception.register.review': ['/reception', 'Review guest forms'],
  'reception.register.release': ['/reception', 'Release reviewed form copies'],
  'reception.register.export': ['/reception', 'Export approved register extracts'],
  'reception.register.hold': ['/reception', 'Manage legal holds'],
  'reception.register.erase': ['/reception', 'Dispose of expired records'],
  'reception.view': ['/reception', 'Open the reception diary (read only)'],
  'reception.message': ['/reception', 'Record manual service messages'],
  'reception.consent': ['/reception', 'Manage channel and marketing permissions'],
  'reception.offline': ['/reception', 'Prepare protected offline availability'],
  'reception.draft': ['/reception', 'Record provisional offline enquiries'],
  'reception.admit': ['/reception', 'Use exclusive emergency allocations'],
  'reception.resolve': [
    '/settings/booking-room-management/offline',
    'Reconcile exclusive allocations',
  ],
  'reception.guests': ['/reception', 'See and search masked guest references'],
  'pilot.enable': [
    '/management/hotel-controls',
    'Manage property lodging writer cutover and recovery',
  ],
  'pilot.export': [
    '/management/hotel-controls',
    'Export restricted lodging cutover references and deltas',
  ],
  'workspace.configure': [
    '/settings/booking-room-management/workspace',
    'Configure reception layout',
  ],
  'pricing.view': ['/settings/booking-room-management/rates', 'Review rates and quotations'],
  'pricing.publish': [
    '/settings/booking-room-management/rates',
    'Publish versioned plans and fees',
  ],
  'pricing.request': [
    '/settings/booking-room-management/discounts',
    'Request a concession or verify eligibility',
  ],
  'pricing.approve': [
    '/settings/booking-room-management/discounts',
    'Independently review price requests',
  ],
  'pricing.exception': [
    '/settings/booking-room-management/discounts',
    'Approve above the discount limit',
  ],
  'booking.view': ['/settings/booking-room-management/rooms', 'View room inventory and readiness'],
  'booking.edit': ['/settings/booking-room-management/rooms', 'Import and classify rooms'],
  'booking.verify': ['/settings/booking-room-management/rooms', 'Verify physical room records'],
  'booking.activate': [
    '/settings/booking-room-management/rooms',
    'Approve activation and retirement',
  ],
  'booking.departure': [
    '/settings/booking-room-management/availability',
    'Set or revise the expected departure of a local folio',
  ],
  'booking.block': [
    '/settings/booking-room-management/availability',
    'Manage dated maintenance restrictions',
  ],
  'roomstock.issue': ['/stores', 'Request room supply issues, returns and damage records'],
  'roomstock.void': ['/stores', 'Request a linked minibar reversal'],
  'roomstock.review': ['/stores', 'Independently review room supplies and minibar reversals'],
  'correction.request': ['/stores', 'Request an evidenced stock correction as a keeper'],
  'correction.review': ['/stores', 'Independently review stock corrections with MFA'],
  'correction.post': ['/stores', 'Post independently approved stock corrections with MFA'],
  'duty.splits': [
    '/hotel-operations',
    'Inspect linked split tickets without preparing or collecting',
  ],
  'shifts.history': ['/shift-reports', 'Read team shift history in assigned locations'],
  'shifts.print': [
    '/staff-shifts',
    'Print and save team reports within the authorised review scope',
  ],
  'shifts.spreadsheet': [
    '/staff-shifts',
    'Download team spreadsheets when shift review is allowed',
  ],
  'duty.service': ['/hotel-operations', 'Review duty coverage, service and preparation delays'],
  'duty.bills': ['/hotel-operations', 'Review unsettled orders and payment exceptions'],
  'duty.stock': ['/hotel-operations', 'Review availability and replenishment needs'],
  'duty.lots': ['/hotel-operations', 'Review expiring lots and loss history'],
  'duty.counts': ['/hotel-operations', 'Review shift counts and accuracy'],
  'duty.transfers': ['/hotel-operations', 'Review deliveries and transfer discrepancies'],
  'ops.rooms': ['/hotel-operations', 'Review room readiness, arrivals and maintenance'],
  'ops.breakfast': ['/hotel-operations', 'Review and reprint daily breakfast counts'],
  'ops.sales': [
    '/hotel-operations',
    'Review split bills, outlet credit, collections and till differences',
  ],
  'ops.stock': ['/hotel-operations', 'Review replenishment warnings and terminals'],
  'ops.service': ['/hotel-operations', 'Review guest requests, staffing and preparation queues'],
  'ops.coordinate': ['/hotel-operations', 'Assign, escalate and verify hotel follow-up'],
  'ops.decide': ['/hotel-operations', 'Decide independent routine requests within owner limits'],

  'breakfast.supervise': [
    '/breakfast',
    'Supervise breakfast and correct guest records on any service date',
  ],
  'breakfast.record': ['/breakfast', 'Enter breakfast and in-room charges on any service date'],
  'dispatch.manage': ['/service-dispatch', 'Assign and escalate service requests'],
  'rota.review': ['/my-shifts', 'Review team availability and decide shift swaps'],
  'handover.manage': ['/shift-handover', 'Resolve and reopen team handovers'],
  'approvals.review': [
    '/approvals',
    'Review the hotel approvals queue without granting decision rights',
  ],
  'supplies.review': ['/stock-requests', 'Review team stock requests and transfer status'],
  'orders.take': [
    '/assisted-orders',
    'Take and review guest orders, place service requests and see own history',
  ],
  'orders.executive_report': [
    '/executive-orders',
    'Read Executive Order reports in the assigned outlets',
  ],
  'split.collect': ['/split-orders', 'Confirm verified split payments at assigned outlets'],
  'orders.history': ['/my-orders', 'Review own order history in scope'],
  'reports.operations': ['/reports', 'Open shared operations and product reports'],
  'reports.finance': ['/reports', 'Open shared finance and payment reports'],
  'qr.print': [
    '/management/qr-cards',
    'Generate and download cards with the approved hotel design',
  ],
  'tables.manage': ['/assisted-orders/table-checks', 'View, open, print and close settled checks'],
  'orders.move_outlet': ['/all-orders', 'Move eligible orders between outlets in scope'],
  'orders.reverse_request': [
    '/all-orders',
    'Request a paid order reversal with settlement evidence',
  ],
  'orders.reverse_approve': [
    '/all-orders',
    'Review and decide paid order reversals requested by other staff',
  ],
  'orders.move_shift': [
    '/all-orders',
    'Move orders to another staff shift and reconcile sales and stock',
  ],
  'orders.read': ['/all-orders', 'Review all orders and bills in scope'],
  'kitchen.read': ['/kds', 'View kitchen tickets'],
  'kitchen.items': ['/kds', 'View tickets and update preparation items'],
  'kitchen.advance': ['/kds', 'View, accept and advance whole tickets'],
  'kitchen.availability': ['/kds', 'View tickets and change item availability'],
  'runner.read': ['/runner', 'View the delivery queue'],
  'runner.deliver': ['/runner', 'View, claim and deliver orders'],
  'split.food': ['/split-orders', 'Prepare routed food tickets'],
  'split.drinks': ['/split-orders', 'Prepare routed drinks tickets'],
  'manager.review': ['/manager', 'Review live service, schedules, adjustments and performance'],
  'finance.read': [
    '/finance',
    'Read financial reports, expenses, suppliers, budgets and business days',
  ],
  'finance.expenses': ['/finance', 'Read finance, record and submit expenses'],
  'team.export': [
    '/team',
    'Export directory and employee reports within existing staff visibility',
  ],
  'team.read': ['/team', 'View staff names, roles, status and shifts in assigned outlets'],
  'shifts.review': [
    '/staff-shifts',
    'Review staff shifts, transactions and print Daily Summary reports',
  ],
  'shifts.backdate': ['/staff-shifts', 'Backdate Shift · correct recorded shift hours'],
  'shifts.create_missing': ['/staff-shifts', 'Create Missing Shift · record omitted duty'],
  'shifts.end': ['/staff-shifts', 'Review and end active staff shifts now'],
  'shifts.manage': ['/staff-shifts', 'Review shift reports, extend shifts and decide requests'],
  'summary.read': ['/summary', 'Review and print personal summaries'],
  'restaurant.read': ['/restaurant', 'Review menu categories, tables and table groups'],
  'catalogue.read': [
    '/management/dishes',
    'Review all catalogue groups, prices and stock and export PDFs',
  ],
  'catalogue.edit': [
    '/management/dishes',
    'Review all catalogue groups and create or edit products',
  ],
  'outlets.read': ['/management/outlets', 'Review outlets and service hours'],
  'destinations.read': ['/management/destinations', 'Review rooms, tables and directions'],
  'menus.read': ['/management/outlet-menu', 'Review the catalogue and outlet price lists'],
  'information.print': [
    '/management/guest-information',
    'Preview and print the published guest card',
  ],
  'sku.register': ['/management/catalogue/sku', 'Look up and register product codes for review'],
  'stock.count': ['/management/inventory', 'Record opening and closing stock counts on own shifts'],
  'stock.adjust': [
    '/management/inventory',
    'Add, reduce and correct outlet balances with a reason',
  ],
  'stock.view': [
    '/management/inventory',
    'View stock balances and movements within the assigned scope',
  ],
  'stock.manage': ['/management/inventory', 'Manage stock with inventory operator permissions'],
} as const;
export type StaffTask = keyof typeof STAFF_TASKS;
export type StaffGrant = { propertyId: string; outletId?: string | null; tasks: StaffTask[] };
// Property-wide operational oversight. These tasks are scoped by the same
// handlers as individual grants and never imply an administrator role.
export const hotelManagerTasks: readonly StaffTask[] = [
  'ops.rooms',
  'ops.breakfast',
  'ops.sales',
  'ops.stock',
  'ops.service',
  'ops.coordinate',
  'manager.review',
  'orders.read',
  'kitchen.read',
  'runner.read',
  'dispatch.manage',
  'finance.read',
  'reports.finance',
  'reports.operations',
  'stock.view',
  'supplies.review',
  'approvals.review',
  'rota.review',
  'handover.manage',
];
export const staffTaskKeys = Object.keys(STAFF_TASKS) as StaffTask[];
export const propertyTask = (id: StaffTask) =>
  id.startsWith('greetings.')
    ? !greetingOutletTask(id)
    : !['stock.view', 'stock.count', 'stock.adjust'].includes(id) &&
      /^(workspace|reception|pricing|booking|ops|breakfast|rota|approvals|supplies|manager|finance|qr|reports|restaurant|catalogue|outlets|destinations|menus|information|sku|stock)\./.test(
        id,
      );
export function tasksForPath(path: string) {
  const target = /^\/management\/catalogue\/(red|blue|other|services)$/.test(path)
    ? '/management/dishes'
    : path;
  return staffTaskKeys.filter((k) => STAFF_TASKS[k][0] === target);
}
export function grantCovers(grant: StaffGrant, propertyId: string, outletId?: string | null) {
  return grant.propertyId === propertyId && (!grant.outletId || grant.outletId === outletId);
}
export function grantedPage(grant: StaffGrant, path: string) {
  return (
    tasksForPath(path).some((k) => grant.tasks.includes(k)) ||
    (path === '/my-orders' && grant.tasks.includes('orders.take'))
  );
}
export * from './team-desks.js';
