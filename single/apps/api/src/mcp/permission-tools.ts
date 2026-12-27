import { settings as oversightSettings } from '../manager/oversight-access.js';
import { directorPolicy } from '../manager/director-policy.js';
import { input as control } from '../foundation/model.js';
import { closeCommand } from '../foundation/daily-review.js';
import { statementAction } from '../foundation/statements.js';
import { rolloutRequest } from '../foundation/rollout.js';
import { groupEdit } from '../staff/custom-groups.js';
import { taskEdit } from '../staff/tasks.js';
import { transactionEdit } from '../manager/transaction-policy.js';
import { permissionEdit } from '../order/breakfast-access.js';
import { AssignRoleSchema, ReportGenerateSchema } from '@hotelqr/contracts';
import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
import {
  CreateMenuItemSchema,
  UpdateMenuItemSchema,
  GenerateQrBatchSchema,
  GuestCardPrintQuery,
  ASSISTED_ORDER_ROLES,
} from '@hotelqr/contracts';
import { link } from '../catalog/barcodes.js';
import { storeCommand } from '../catalog/stores.js';
import { command } from '../catalog/duty-stock.js';
import { request } from '../order/owner-orders.js';
import { outletMoveInput } from '../order/outlet-transfer.js';
import { boardQuery, outputQuery } from '../manager/staff-shifts.js';
import { extendInput } from '../manager/shift-duty.controller.js';
import { updateTicket } from '../manager/pos-operations.js';
import { splitConfirmation } from '../finance/manual-payments.controller.js';
import { review } from '../manager/director.controller.js';
import type { RegisterRead, RegisterWrite, ToolContext } from './tools.js';
const id = z.uuid(),
  day = z.iso.date(),
  empty = z.strictObject({}),
  site = z.strictObject({ outletId: id });
const admin = ['property_admin'],
  lead = [...admin, 'manager'],
  finance = [...lead, 'accountant'],
  director = ['director'];
const stamp = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const range = z.strictObject({ from: stamp, to: stamp, outlet: id.optional() });
function query(data: Record<string, unknown>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) if (v !== undefined) q.set(k, String(v));
  return q.size ? '?' + q : '';
}
const oversight = (c: ToolContext) => 'staff/oversight/' + c.property;
const sku = (c: ToolContext) => 'staff/sku/' + c.property;
const checks = (o: string) => 'staff/outlets/' + o + '/checks';
const tickets = (c: ToolContext) => 'staff/pos-operations/' + c.property + '/tickets';
const executive = (c: ToolContext) => 'staff/owner-orders/' + c.property;
export function registerPermissions(read: RegisterRead, write: RegisterWrite) {
  read(
    'get_my_access',
    'identity',
    [
      'group_admin',
      'property_admin',
      'manager',
      'accountant',
      'cashier',
      'runner',
      'waiter',
      'front_desk',
      'kitchen',
      'bar',
      'stock_keeper',
      'director',
    ],
    'Review my assigned duties and additional rights at this hotel.',
    empty,
    (c) => c.native('staff/my-access'),
  );
  for (const [name, path, description] of [
    ['list_categories', 'menu-categories', 'List hotel menu categories.'],
    ['list_admin_outlets', 'outlets', 'Review outlets and service hours.'],
    ['list_rooms', 'rooms', 'Review rooms and destination labels.'],
    ['get_catalogue', 'menu-items', 'List products for the hotel catalogue.'],
  ] as const)
    read(
      name,
      'catalogue',
      lead,
      description,
      empty,
      (c) => c.native('admin/' + path + query({ propertyId: c.property })),
      true,
    );
  read('get_outlet_menu', 'catalogue', lead, 'Read outlet menu prices.', site, (c, i) =>
    c.native('admin/outlet-menu' + query(i)),
  );
  read('list_tables', 'catalogue', lead, 'Review tables for this outlet.', site, (c, i) =>
    c.native('admin/tables' + query(i)),
  );
  write(
    'create_product',
    'catalogue',
    admin,
    'Create a product at the connected hotel.',
    CreateMenuItemSchema.omit({ propertyId: true }),
    async (c, i) => ({
      method: 'POST',
      path: 'admin/menu-items',
      body: { ...i, propertyId: c.property },
    }),
    true,
  );
  write(
    'edit_product',
    'catalogue',
    admin,
    'Update an existing product at this hotel.',
    z.strictObject({ item: id, changes: UpdateMenuItemSchema }),
    async (c, i) => {
      await c.db.menuItem.findFirstOrThrow({
        where: { id: i.item, propertyId: c.property },
        select: { id: true },
      });
      return { method: 'PUT', path: 'admin/menu-items/' + i.item, body: i.changes };
    },
    true,
  );
  write(
    'generate_qr_cards',
    'printing',
    admin,
    'Generate cards for the selected hotel destinations.',
    GenerateQrBatchSchema,
    async (_c, i) => ({ method: 'POST', path: 'admin/qr/generate', body: i }),
  );
  read(
    'get_published_guest_information',
    'printing',
    admin,
    'Review the published guest card.',
    empty,
    (c) => c.native('admin/properties/' + c.property + '/guest-information'),
    true,
  );
  read(
    'print_guest_information',
    'printing',
    admin,
    'Download the published guest card.',
    GuestCardPrintQuery.extend({ format: z.enum(['pdf', 'jpeg', 'png']).default('pdf') }),
    (c, i) =>
      c.file(
        'admin/properties/' + c.property + '/guest-information/print' + query(i),
        'hotelqr://guest-card/' + i.page,
      ),
    true,
  );
  write(
    'open_table_check',
    'reception',
    ASSISTED_ORDER_ROLES,
    'Open a check at the selected table.',
    site.extend({ tableId: id }),
    async (c, i) => ({
      path: checks(i.outletId),
      method: 'POST',
      body: { tableId: i.tableId, requestId: c.key },
    }),
  );
  write(
    'close_table_check',
    'reception',
    ASSISTED_ORDER_ROLES,
    'Close a fully settled table check.',
    site.extend({ checkId: id }),
    async (_c, i) => ({
      path: checks(i.outletId) + '/' + i.checkId + '/close',
      method: 'POST',
      body: {},
    }),
  );
  read(
    'get_table_bill',
    'printing',
    ASSISTED_ORDER_ROLES,
    'Download the combined bill for an open check.',
    site.extend({ checkId: id }),
    (c, i) =>
      c.file(checks(i.outletId) + '/' + i.checkId + '/print.pdf', 'hotelqr://table/' + i.checkId),
  );
  read(
    'get_live_service',
    'management',
    lead,
    'Review live service in the assigned scope.',
    empty,
    (c) => c.native('staff/property/' + c.property + '/live'),
  );
  read(
    'get_finance_workspace',
    'finance',
    finance,
    'Review the authorized finance workspace.',
    empty,
    (c) => c.native('admin/finance/workspace'),
    true,
  );
  read(
    'get_team',
    'management',
    [...finance, ...director],
    'Review the staff directory in scope.',
    empty,
    (c) => c.native(oversight(c) + '/team'),
  );
  read(
    'export_team',
    'management',
    [...lead, ...director],
    'Get an authorized directory or individual employee report.',
    z.strictObject({
      kind: z.enum(['directory', 'biodata', 'shifts', 'full']),
      employee: id.optional(),
    }),
    (c, i) => c.native(oversight(c) + '/team/reports/' + i.kind + query({ employee: i.employee })),
  );
  read('get_staff_shifts', 'management', lead, 'Review staff shift activity.', boardQuery, (c, i) =>
    c.native(oversight(c) + '/staff-shifts' + query(i)),
  );
  read(
    'get_staff_shift_details',
    'management',
    lead,
    'Read a specific shift at its current revision.',
    z.strictObject({ shift: id, options: outputQuery }),
    (c, i) => c.native(oversight(c) + '/staff-shifts/' + i.shift + query(i.options)),
  );
  write(
    'manage_staff_shift',
    'management',
    lead,
    'Extend a shift or approve or decline a pending extension.',
    z.strictObject({ shift: id, change: extendInput }),
    async (c, i) => ({
      method: 'POST',
      path: oversight(c) + '/staff-shifts/' + i.shift,
      body: i.change,
    }),
  );
  read(
    'get_oversight_report',
    'reports',
    [...finance, ...director],
    'Read Transaction Centre, God View or tax reports for an authorized period.',
    range.extend({ area: z.enum(['transactions', 'god', 'tax']) }),
    (c, i) => c.native(oversight(c) + '/report' + query(i)),
  );
  for (const [name, path] of [
    ['get_director_dashboard', ''],
    ['get_director_trade', '/trade-control'],
    ['get_director_distributions', '/distributions'],
    ['get_director_executive', '/executive'],
  ] as const) {
    read(
      name,
      'reports',
      director,
      'Review director ' +
        (path.slice(1) || 'dashboard') +
        ' data for a local date and time range.',
      range,
      (c, i) => c.native(oversight(c) + '/director' + path + query(i)),
    );
  }
  write(
    'review_director_exception',
    'reports',
    director,
    'Record an exception review with a reason.',
    review,
    async (c, i) => ({ method: 'POST', path: oversight(c) + '/director/review', body: i }),
  );
  read(
    'get_executive_orders',
    'reports',
    [...finance, ...director],
    'Review the executive order register within your assignment.',
    z.strictObject({
      view: z.enum(['inbox', 'all', 'history', 'mine']).default('all'),
      from: day.optional(),
      to: day.optional(),
    }),
    (c, i) => c.native(executive(c) + query(i)),
  );
  write(
    'prepare_executive_decision',
    'management',
    [...lead, ...director],
    'Confirm, reject, correct or reassign an executive order subject to beneficiary and independent review rules.',
    request.options[4],
    async (c, i) => {
      if (
        c.actor.roles.some((r) => r.role === 'director') &&
        !['confirm', 'reject', 'correct', 'reassign'].includes(i.decision)
      )
        throw new ForbiddenException();
      return { method: 'POST', path: executive(c), body: i };
    },
  );
  write(
    'prepare_executive_conversion',
    'management',
    lead,
    'Convert an eligible guest order within release limits.',
    request.options[3],
    async (c, i) => ({ method: 'POST', path: executive(c), body: i }),
    true,
  );
  read(
    'preview_outlet_move',
    'orders',
    lead,
    'Review a proposed outlet transfer without applying changes.',
    outletMoveInput.omit({ change: true }),
    (c, i) => c.native('staff/assisted-orders/move-outlet/' + c.property, 'POST', i),
    true,
  );
  write(
    'prepare_outlet_move',
    'orders',
    lead,
    'Transfer an eligible order between authorized outlets using the reviewed revision.',
    outletMoveInput.required({ destination: true, change: true }),
    async (c, i) => ({
      method: 'POST',
      path: 'staff/assisted-orders/move-outlet/' + c.property,
      body: i,
    }),
    true,
  );
  read(
    'list_split_tickets',
    'kitchen',
    [...lead, 'kitchen', 'bar'],
    'Review assigned food and drink production tickets.',
    z.strictObject({ receiver: id.optional(), day: day.optional() }),
    (c, i) => c.native(tickets(c) + query(i)),
  );
  write(
    'prepare_split_ticket',
    'kitchen',
    [...lead, 'kitchen', 'bar'],
    'Progress a routed ticket at the current revision.',
    z.strictObject({ ticket: id, change: updateTicket }),
    async (c, i) => ({ method: 'POST', path: tickets(c) + '/' + i.ticket, body: i.change }),
  );
  write(
    'prepare_split_collection',
    'payments',
    ['cashier'],
    'Confirm a verified split collection.',
    site.extend({ orderId: id, payment: splitConfirmation }),
    async (_c, i) => ({
      method: 'POST',
      path: 'staff/outlets/' + i.outletId + '/manual-payments/' + i.orderId + '/split-confirm',
      body: i.payment,
    }),
  );
  read(
    'get_sku_catalogue',
    'catalogue',
    finance,
    'Review SKU links and products visible to your role.',
    empty,
    async (c) => {
      const { products, records, outlets } = await c.native(sku(c));
      return { products, records, outlets };
    },
    true,
  );
  write(
    'register_sku',
    'catalogue',
    lead,
    'Submit barcode links for product review.',
    z.strictObject({ entries: z.array(link).min(1).max(250) }),
    async (c, i) => ({ method: 'POST', path: sku(c), body: { action: 'register', ...i } }),
    true,
  );
  const stores = [...finance, 'stock_keeper'];
  read(
    'get_stores',
    'catalogue',
    stores,
    'Review inventory, location duties, forms and movement documents.',
    z.strictObject({ page: z.int().positive().optional(), search: z.string().max(80).optional() }),
    (c, i) => c.native(sku(c) + '/stores' + query(i)),
  );
  write(
    'prepare_store_operation',
    'catalogue',
    [...admin, 'stock_keeper'],
    'Record a receipt, count, transfer or store request using the native form fields and document revision.',
    storeCommand.pick({ id: true, revision: true, values: true }).extend({
      action: z.enum([
        'Issue',
        'Deposit',
        'Transfer',
        'Count',
        'Loss',
        'Return',
        'Production',
        'Purchase',
        'Opening',
        'Adjustment',
        'Quote',
        'Receive',
        'Accept',
        'Counted',
        'Recount',
        'Dispatch',
      ]),
    }),
    async (c, i) => ({ method: 'POST', path: sku(c) + '/stores', body: { ...i, request: c.key } }),
  );

  read(
    'get_duty_stock',
    'catalogue',
    [...stores, 'cashier'],
    'Review shift stock for one authorized outlet.',
    site,
    (c, i) => c.native(sku(c) + '/duty-stock?outlet=' + i.outletId),
  );
  write(
    'record_stock_count',
    'catalogue',
    [...stores, 'cashier'],
    'Record opening or closing stock on an eligible shift.',
    site.extend({ count: command.options[2] }),
    async (c, i) => ({ method: 'POST', path: sku(c) + '/duty-stock/' + i.outletId, body: i.count }),
  );
  write(
    'adjust_stock',
    'catalogue',
    finance,
    'Adjust stock with a reason and current routing revision.',
    site.extend({ change: command.options[3].omit({ request: true }) }),
    async (c, i) => ({
      method: 'POST',
      path: sku(c) + '/duty-stock/' + i.outletId,
      body: { ...i.change, request: c.key },
    }),
  );
  write(
    'prepare_director_analysis',
    'reports',
    director,
    'Request an analysis of the selected period using the hotel AI policy.',
    range,
    async (c, i) => ({ method: 'POST', path: oversight(c) + '/director/analysis', body: i }),
  );
  const owner = ['group_admin'];
  write(
    'generate_report',
    'reports',
    owner,
    'Generate a report for this property. Recipient delivery requires confirmation.',
    ReportGenerateSchema.omit({ propertyId: true }),
    async (c, i) => ({
      method: 'POST',
      path: 'reports/runs',
      body: { ...i, propertyId: c.property },
    }),
    true,
  );
  read(
    'get_reporting_permissions',
    'staff_access',
    owner,
    'Review oversight permissions or Director settings at this hotel.',
    z.strictObject({ userId: id, director: z.boolean().default(false) }),
    async (c, i) => {
      await c.db.roleAssignment.findFirstOrThrow({
        where: { propertyId: c.property, userId: i.userId },
        select: { id: true },
      });
      return c.native(
        oversight(c) + '/permissions/' + i.userId + (i.director ? '?view=director' : ''),
      );
    },
    true,
  );
  write(
    'prepare_reporting_permissions',
    'staff_access',
    owner,
    'Set oversight grants or individual Director permissions. Use the current revision and include all intended privileges.',
    z.strictObject({
      userId: id,
      settings: z.union([
        oversightSettings,
        directorPolicy.extend({
          granular: z.literal(true),
          grants: directorPolicy.shape.grants.removeDefault(),
        }),
      ]),
    }),
    async (c, i) => ({
      method: 'PUT',
      path: oversight(c) + '/permissions/' + i.userId,
      body: i.settings,
    }),
    true,
  );
  const access = (c: ToolContext) => 'admin/properties/' + c.property;
  read(
    'get_staff_access_review',
    'staff_access',
    owner,
    'Review effective permissions, access flags and recent changes for an employee.',
    z.strictObject({ userId: id }),
    (c, i) => c.native(access(c) + '/access-review/' + i.userId),
    true,
  );
  read(
    'list_access_groups',
    'staff_access',
    owner,
    'Read groups, task permissions and eligible assignments.',
    empty,
    (c) => c.native(access(c) + '/access-groups'),
    true,
  );
  write(
    'prepare_access_group',
    'staff_access',
    owner,
    'Create or revise a group, inherited and blocked tasks and membership.',
    groupEdit,
    async (c, i) => ({ method: 'PUT', path: access(c) + '/access-groups', body: i }),
    true,
  );
  write(
    'prepare_staff_tasks',
    'staff_access',
    owner,
    'Set the selected page tasks and expiry for a live assignment.',
    taskEdit,
    async (c, i) => ({ method: 'PUT', path: access(c) + '/page-access', body: i }),
    true,
  );
  read(
    'get_transaction_privileges',
    'staff_access',
    owner,
    'Review current transaction rights and per-assignment limits.',
    empty,
    (c) => c.native(access(c) + '/transaction-privileges'),
    true,
  );
  write(
    'prepare_transaction_privileges',
    'staff_access',
    owner,
    'Revise transaction limits, exceptions and approval requirements.',
    transactionEdit,
    async (c, i) => ({ method: 'PUT', path: access(c) + '/transaction-privileges', body: i }),
    true,
  );
  read(
    'get_breakfast_permissions',
    'staff_access',
    owner,
    'Review breakfast permissions for a staff member.',
    z.strictObject({ userId: id }),
    (c, i) => c.native('admin/users/' + i.userId + '/breakfast-permissions/' + c.property),
    true,
  );
  write(
    'prepare_breakfast_permissions',
    'staff_access',
    owner,
    'Change the selected breakfast rights at the current revision.',
    z.strictObject({ userId: id, edit: permissionEdit }),
    async (c, i) => ({
      method: 'PUT',
      path: 'admin/users/' + i.userId + '/breakfast-permissions/' + c.property,
      body: i.edit,
    }),
    true,
  );
  const role = AssignRoleSchema.pick({ role: true }).extend({ outletId: id.nullable() }).strict();
  write(
    'prepare_staff_role',
    'staff_access',
    owner,
    'Assign a role or update a specific assignment. Supply its current values when editing.',
    z.strictObject({
      userId: id,
      assignment: z.strictObject({ id, expected: role }).optional(),
      next: role,
    }),
    async (c, i) => {
      if (i.userId === c.actor.id) throw new ForbiddenException();
      if (i.next.outletId) await c.outlet(i.next.outletId);
      await c.db.user.findFirstOrThrow({
        where: {
          id: i.userId,
          OR: [
            { propertyId: c.property },
            { roleAssignments: { some: { propertyId: c.property } } },
          ],
        },
        select: { id: true },
      });
      const path = 'admin/users/' + i.userId + '/roles';
      if (i.assignment) {
        await c.db.roleAssignment.findFirstOrThrow({
          where: {
            propertyId: c.property,
            userId: i.userId,
            id: i.assignment.id,
            ...i.assignment.expected,
          },
          select: { id: true },
        });
        return {
          method: 'PATCH',
          path: path + '/' + i.assignment.id,
          body: { propertyId: c.property, ...i.next, expected: i.assignment.expected },
        };
      }
      return {
        method: 'POST',
        path,
        body: { propertyId: c.property, role: i.next.role, outletId: i.next.outletId ?? undefined },
      };
    },
    true,
  );
  const hotel = (c: ToolContext) => 'staff/hotel-controls/' + c.property;
  const hotelRoles = [...admin, 'accountant', 'front_desk'];
  const dates = z.strictObject({ from: day, through: day });
  read(
    'get_hotel_controls',
    'hotel_controls',
    hotelRoles,
    'Review available duty forms, approvals, accounts, people and room work within your assigned duties.',
    z.strictObject({ day: day.optional() }),
    (c, i) => c.native(hotel(c) + query(i)),
    true,
  );
  write(
    'prepare_hotel_control',
    'hotel_controls',
    hotelRoles,
    'Prepare a permitted hotel form or queue decision with the exact fields returned by get_hotel_controls. Exclude secrets.',
    control.omit({ id: true }),
    async (c, i) => ({ path: hotel(c), method: 'POST', body: { ...i, id: c.key } }),
    true,
  );
  read(
    'get_financial_statements',
    'hotel_controls',
    finance,
    'Review period statements and settlement exceptions.',
    dates,
    (c, i) => c.native(hotel(c) + '/statements' + query(i)),
    true,
  );
  write(
    'review_financial_statement',
    'hotel_controls',
    finance,
    'Submit, approve or return a financial statement at the reviewed version.',
    statementAction,
    async (c, i) => ({ path: hotel(c) + '/statements', method: 'POST', body: i }),
    true,
  );
  read(
    'get_daily_review',
    'hotel_controls',
    [...finance, ...director],
    'Review trading days and unresolved close items.',
    dates,
    (c, i) => c.native(hotel(c) + '/daily' + query(i)),
    true,
  );
  write(
    'prepare_daily_review',
    'hotel_controls',
    finance,
    'Prepare a daily close review decision at the indicated revision.',
    closeCommand,
    async (c, i) => ({ path: hotel(c) + '/daily', method: 'POST', body: i }),
    true,
  );
  read(
    'get_rollout',
    'hotel_controls',
    stores,
    'Review opening accounts, stock and sign-off requirements.',
    z.strictObject({ through: day }),
    (c, i) => c.native(hotel(c) + '/rollout' + query(i)),
    true,
  );
  write(
    'prepare_rollout',
    'hotel_controls',
    stores,
    'Prepare a versioned opening balance, stock, approval or activation step.',
    rolloutRequest,
    async (c, i) => ({ path: hotel(c) + '/rollout', method: 'POST', body: i }),
    true,
  );
}
