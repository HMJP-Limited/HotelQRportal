import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import {
  DaypartOverrideInputSchema,
  SyncRoomStaySchema,
  CreateCashMovementSchema,
  OpenBusinessDaySchema,
  CreateExpenseSchema,
  DecideExpenseSchema,
  UpdateExpenseSchema,
  CreateBudgetSchema,
  UpdateBudgetSchema,
  CreateSupplierSchema,
  UpdateSupplierSchema,
  CreateRecurringExpenseSchema,
  UpdateRecurringExpenseSchema,
} from '@hotelqr/contracts';
import { stockOperationSchema } from '../catalog/store.controller.js';
import { assistedServiceSchema } from '../order/assisted.controller.js';
import { serviceAssignmentSchema } from '../service/service.controller.js';
import type { RegisterWrite, ToolContext } from './tools.js';

const owner = ['group_admin'];
const id = z.uuid();
const outlet = z.object({ outletId: id }).strict();
const finance = 'admin/finance/';
async function outletState(c: ToolContext, outletId: string) {
  return c.db.outlet.findFirstOrThrow({
    where: { id: outletId, propertyId: c.property, status: 'active' },
    select: {
      nameI18n: true,
      isAcceptingOrders: true,
      daypartOverride: true,
      daypartOverrideUntil: true,
      updatedAt: true,
    },
  });
}
async function room(c: ToolContext, roomId: string) {
  return c.db.room.findFirstOrThrow({
    where: { id: roomId, propertyId: c.property },
    select: { number: true },
  });
}
export function registerOperations(write: RegisterWrite) {
  write(
    'prepare_stock_movement',
    'catalogue',
    owner,
    'Preview stock received, counted, wasted or transferred. Use the current source revision and a unique request ID.',
    z.object({ menuItemId: id, movement: stockOperationSchema }).strict(),
    async (c, { menuItemId, movement }) => {
      const product = await c.db.menuItem.findFirstOrThrow({
        where: { id: menuItemId, propertyId: c.property },
        select: { sku: true, baseNameI18n: true },
      });
      const units = movement.quantity * movement.unitsPerPack;
      const balances = [];
      for (const locationKey of [movement.source, movement.destination]) {
        if (!locationKey) continue;
        if (locationKey !== 'shared') {
          await c.outlet(locationKey);
          await c.db.outletMenuItem.findFirstOrThrow({
            where: { menuItemId, outletId: locationKey, stockMode: 'outlet' },
            select: { id: true },
          });
        }
        const { onHand, reserved, revision } = (await c.db.stockBalance.findFirst({
          where: { propertyId: c.property, menuItemId, locationKey },
          select: { onHand: true, reserved: true, revision: true },
        })) ?? { onHand: 0, reserved: 0, revision: 0 };
        const after =
          movement.kind === 'count'
            ? units
            : onHand +
              (movement.kind === 'receive' || locationKey === movement.destination
                ? units
                : -units);
        if (
          after < reserved ||
          after > 1e9 ||
          units > 1e9 ||
          (locationKey === movement.source && revision !== movement.revision)
        )
          throw new ConflictException('Check the stock revision and available units.');
        balances.push({ locationKey, onHand, reserved, after, revision });
      }
      return {
        method: 'POST',
        path: 'admin/menu-items/' + menuItemId + '/store-operations',
        body: movement,
        preview: { menuItemId, product, movement, balances },
      };
    },
    true,
  );

  write(
    'prepare_outlet_pause',
    'management',
    owner,
    'Pause an outlet with a reason or resume order intake. Pauses last until resumed.',
    outlet.extend({ paused: z.boolean(), reason: z.string().trim().min(3).max(300) }),
    async (c, i) => ({
      method: i.paused ? 'POST' : 'DELETE',
      path: 'staff/outlet/' + i.outletId + '/pause',
      body: i.paused ? { reason: i.reason } : undefined,
      preview: { ...i, current: await outletState(c, i.outletId) },
    }),
    true,
  );
  write(
    'prepare_daypart_override',
    'management',
    owner,
    'Set a time-limited meal period or pass null to clear it.',
    outlet.extend({ override: DaypartOverrideInputSchema.nullable() }),
    async (c, i) => {
      if (i.override && Date.parse(i.override.expiresAt) <= Date.now())
        throw new BadRequestException('Choose a future expiry.');
      return {
        method: i.override ? 'PATCH' : 'DELETE',
        path: 'staff/outlet/' + i.outletId + '/daypart-override',
        body: i.override ?? undefined,
        preview: { ...i, current: await outletState(c, i.outletId) },
      };
    },
    true,
  );

  write(
    'prepare_service_request',
    'delivery',
    owner,
    'Request a free service at a room or table. For paid services use an assisted order.',
    outlet.extend({ service: assistedServiceSchema }),
    async (c, { outletId, service }) => {
      const destination =
        service.kind === 'room'
          ? await room(c, service.location)
          : await c.db.table.findFirstOrThrow({
              where: { outletId, id: service.location },
              select: { label: true },
            });
      if (service.itemId)
        await c.db.outletMenuItem.findFirstOrThrow({
          where: { id: service.itemId, outletId },
          select: { id: true },
        });
      return {
        path: 'staff/assisted-orders/outlets/' + outletId + '/service-requests',
        method: 'POST',
        body: service,
        preview: { outletId, destination, service },
      };
    },
    true,
  );
  write(
    'prepare_service_assignment',
    'delivery',
    owner,
    'Propose assigning or reassigning a department request. Supply the previous assignee or null.',
    outlet.extend({ assignment: serviceAssignmentSchema }),
    async (c, { outletId, assignment }) => {
      const task = await c.db.serviceRequest.findFirstOrThrow({
        where: {
          propertyId: c.property,
          id: assignment.id,
          outletId,
          assignedStaffId: assignment.previous,
        },
        select: { type: true, status: true, locationLabel: true, updatedAt: true },
      });
      const assignee = assignment.staff
        ? await c.db.user.findFirstOrThrow({
            where: {
              id: assignment.staff,
              status: 'active',
              roleAssignments: {
                some: { propertyId: c.property, OR: [{ outletId: null }, { outletId }] },
              },
            },
            select: { name: true },
          })
        : null;
      return {
        path: 'staff/outlets/' + outletId + '/departments/assign',
        method: 'POST',
        body: assignment,
        preview: { outletId, task, assignment, assignee },
      };
    },
    true,
  );
  write(
    'prepare_room_stay_change',
    'reception',
    owner,
    'Register or synchronise a room stay. Review the room and folio in the staff portal.',
    SyncRoomStaySchema,
    async (c, i) => {
      const current = await c.db.roomStay.findFirst({
        where: { roomId: i.roomId, room: { propertyId: c.property }, checkedOutAt: null },
        select: { id: true, updatedAt: true },
      });
      return {
        method: 'POST',
        path: 'admin/room-stays',
        body: i,
        preview: { room: await room(c, i.roomId), current, stay: i },
      };
    },
    true,
  );

  write(
    'prepare_business_day_open',
    'finance',
    owner,
    'Propose opening an outlet business day with its currency and opening float in minor units.',
    OpenBusinessDaySchema.omit({ propertyId: true }),
    async (c, i) => {
      const open = await c.db.businessDay.findFirst({
        where: { propertyId: c.property, outletId: i.outletId, status: 'open' },
        select: { id: true },
      });
      if (open) throw new ConflictException('A business day is already open.');
      return {
        method: 'POST',
        path: finance + 'business-days/open',
        body: { ...i, propertyId: c.property },
        preview: { ...i, outlet: await outletState(c, i.outletId) },
      };
    },
    true,
  );
  write(
    'prepare_cash_movement',
    'finance',
    owner,
    'Prepare a paid-in, paid-out or adjustment record against an open day. No physical drawer action.',
    z.object({ businessDayId: id, movement: CreateCashMovementSchema }).strict(),
    async (c, i) => {
      const day = await c.db.businessDay.findFirstOrThrow({
        where: { id: i.businessDayId, propertyId: c.property, status: 'open' },
        select: { outletId: true, businessDate: true, currency: true },
      });
      return {
        method: 'POST',
        path: finance + 'business-days/' + i.businessDayId + '/movements',
        body: i.movement,
        preview: { ...i, day },
      };
    },
    true,
  );
  const createExpense = z.object({
    action: z.literal('create'),
    data: CreateExpenseSchema.omit({ propertyId: true }),
  });
  const editExpense = z.object({ action: z.literal('edit'), id, data: UpdateExpenseSchema });
  write(
    'prepare_expense',
    'finance',
    ['accountant', 'manager', 'property_admin', 'group_admin'],
    'Draft or correct an expense. Submission and approval are separate.',
    z.discriminatedUnion('action', [createExpense, editExpense]),
    async (c, i) => {
      if (i.data.outletId) await c.outlet(i.data.outletId);
      if (i.action === 'create')
        return {
          method: 'POST',
          path: finance + 'expenses',
          body: { ...i.data, propertyId: c.property },
        };
      const current = await c.db.expense.findFirstOrThrow({
        where: { id: i.id, propertyId: c.property },
        select: { status: true, amountMinor: true, currency: true, updatedAt: true },
      });
      return {
        method: 'PUT',
        path: finance + 'expenses/' + i.id,
        body: i.data,
        preview: { current, change: i },
      };
    },
    true,
  );
  write(
    'review_expense',
    'finance',
    ['property_admin', 'group_admin'],
    'Approve, reject or void an expense. The creator cannot approve their own expense.',
    z.strictObject({ expenseId: id, review: DecideExpenseSchema }),
    async (c, i) => {
      const expense = await c.db.expense.findFirstOrThrow({
        where: { id: i.expenseId, propertyId: c.property },
        select: {
          status: true,
          createdBy: true,
          currency: true,
          amountMinor: true,
          updatedAt: true,
        },
      });
      if (i.review.decision === 'approve' && expense.createdBy === c.actor.id)
        throw new BadRequestException('Another reviewer must approve this expense.');
      return {
        method: 'POST',
        path: finance + 'expenses/' + i.expenseId + '/decision',
        body: i.review,
        preview: { expense, review: i.review },
      };
    },
    true,
  );
  write(
    'prepare_budget_change',
    'finance',
    owner,
    'Review a new budget or a change to an existing spending limit.',
    z.discriminatedUnion('action', [
      z.object({ action: z.literal('create'), data: CreateBudgetSchema }),
      z.object({ action: z.literal('edit'), id, data: UpdateBudgetSchema }),
    ]),
    async (c, i) => {
      if (i.data.outletId) await c.outlet(i.data.outletId);
      if (i.action === 'create') {
        if (i.data.propertyId !== c.property)
          throw new BadRequestException('Choose this property.');
        return { method: 'POST', path: finance + 'budgets', body: i.data };
      }
      const current = await c.db.budget.findFirstOrThrow({
        where: { id: i.id, propertyId: c.property },
        select: { name: true, amountMinor: true, currency: true, updatedAt: true },
      });
      return {
        method: 'PUT',
        path: finance + 'budgets/' + i.id,
        body: i.data,
        preview: { current, change: i },
      };
    },
    true,
  );
  write(
    'prepare_expense_settings',
    'finance',
    owner,
    'Prepare a supplier or recurring expense change. This does not generate expenses.',
    z.discriminatedUnion('action', [
      z.object({ action: z.literal('supplier'), data: CreateSupplierSchema }),
      z.object({ action: z.literal('recurrence'), data: CreateRecurringExpenseSchema }),
      z.object({ action: z.literal('edit_supplier'), id, data: UpdateSupplierSchema }),
      z.object({ action: z.literal('edit_recurrence'), id, data: UpdateRecurringExpenseSchema }),
    ]),
    async (c, i) => {
      const supplier = i.action.endsWith('supplier');
      const base = finance + (supplier ? 'suppliers' : 'recurring-expenses');
      if (!('id' in i)) {
        if (i.data.propertyId !== c.property)
          throw new BadRequestException('Choose this property.');
        return { method: 'POST', path: base, body: i.data };
      }
      const where = { id: i.id, propertyId: c.property };
      const select = { updatedAt: true };
      const current = supplier
        ? await c.db.supplier.findFirstOrThrow({ where, select })
        : await c.db.recurringExpense.findFirstOrThrow({ where, select });
      return {
        method: 'PUT',
        path: base + '/' + i.id,
        body: i.data,
        preview: { current, change: i },
      };
    },
    true,
  );
}
