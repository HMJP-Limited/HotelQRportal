import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { grantCovers, type StaffTask } from '@hotelqr/contracts';
import { firstOperator, orderAttribution, transferInput } from '../order/order-attribution.js';
import { breakfastAccess, breakfastLead } from '../order/breakfast-access.js';
import { historyQuery } from '../order/assisted-history.js';
import { myTasks } from '../staff/tasks.js';
import type { McpAccess } from './access.js';
import type { RegisterRead, RegisterWrite, ToolContext } from './tools.js';
import { registerBreakfast } from './breakfast-tools.js';
import { registerDesks } from './desk-tools.js';

const leads = ['property_admin', 'manager'];
const transferTasks: StaffTask[] = ['orders.reassign', 'orders.assignTeam', 'breakfast.supervise'];
const recording: StaffTask[] = ['breakfast.supervise', 'breakfast.record'];
const tasks: Record<string, StaffTask[]> = {
  list_all_orders: ['orders.read', 'orders.assignTeam'],
  list_my_orders: ['orders.history', 'orders.take', 'orders.reassign'],
  get_my_activity: ['orders.history', 'orders.take', 'orders.reassign'],
  preview_order_reassignment: transferTasks,
  prepare_order_reassignment: transferTasks,
  list_breakfast_rooms: recording,
  list_breakfast_receipts: ['breakfast.supervise'],
  prepare_breakfast_rooms: recording,
  prepare_breakfast_delivery: recording,
  prepare_breakfast_update: ['breakfast.supervise'],
  list_service_dispatch: ['dispatch.manage'],
  prepare_service_dispatch: ['dispatch.manage'],
  list_staff_approvals: ['approvals.review', 'stock.manage'],
  list_my_shifts: ['rota.review'],
  prepare_shift_request: ['rota.review'],
  list_shift_handovers: ['handover.manage'],
  prepare_shift_handover: ['handover.manage'],
  list_stock_requests: ['supplies.review', 'stock.manage'],
  list_staff_notifications: ['orders.read'],
  prepare_read_notifications: ['orders.read'],
};

// A page grant must never carry over to another tool or broaden a connection's OAuth scope.
export function workflowAccess(a: McpAccess, name: string): McpAccess {
  if (!a.actor.grants?.length) return a;
  const requested = tasks[name] ?? [];
  const grants = a.actor.grants.flatMap((g) => {
    if (!grantCovers(g, a.grant.propertyId, a.grant.outletId)) return [];
    const allowed = g.tasks.filter(
      (k) =>
        requested.includes(k) &&
        (k !== 'breakfast.supervise' || a.groups.includes('reception')) &&
        (k !== 'orders.read' || a.groups.includes('orders')) &&
        (k !== 'stock.manage' || a.groups.includes('catalogue')),
    );
    return allowed.length ? [{ ...g, tasks: allowed }] : [];
  });
  return { ...a, actor: { ...a.actor, grants } };
}

export function workflowGrant(a: McpAccess, name: string) {
  return !!workflowAccess(a, name).actor.grants?.length;
}
const selection = z.strictObject({
  orderIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'Select each order only once.'),
});
async function assignment(c: ToolContext, orderIds: string[]) {
  const outletId = c.access.grant.outletId ?? undefined;
  const rows = await c.db.order.findMany({
    where: { propertyId: c.property, outletId, id: { in: orderIds }, isSynthetic: false },
    select: {
      id: true,
      number: true,
      outletId: true,
      room: { select: { number: true } },
      table: { select: { label: true } },
      status: true,
      totalMinor: true,
      currency: true,
      attribution: true,
      events: firstOperator,
    },
    orderBy: { id: 'asc' },
  });
  if (rows.length !== orderIds.length)
    throw new ForbiddenException('Selection outside your connection.');
  const orders = rows.map((r) => ({
    id: r.id,
    version: r.attribution?.version ?? 0,
    total: r.totalMinor,
  }));
  // This is the same read-only recipient and eligibility check as the POS.
  // An approval repeats the preview, then submits its exact versions to the locked write.
  const { staff } = await orderAttribution(c.db, c.actor, c.property, { outletId, orders });
  const current = rows.map((r) => r.attribution?.staffId ?? r.events[0]!.actorId!);
  const people = await c.db.user.findMany({
    where: { id: { in: current } },
    select: { id: true, name: true },
  });
  const names = new Map(people.map((person) => [person.id, person.name]));
  return {
    staff: staff ?? [],
    orders: rows.map((r, i) => ({
      ...orders[i]!,
      number: r.number,
      outletId: r.outletId,
      room: r.room?.number ?? null,
      table: r.table?.label ?? null,
      currency: r.currency,
      status: r.status,
      staffId: current[i],
      creditedTo: names.get(current[i]!) ?? 'Former employee',
    })),
  };
}

async function supervisors(c: ToolContext) {
  const propertyId = c.property;
  const users = await c.db.user.findMany({
    where: {
      status: 'active',
      staffDirectoryPropertyId: propertyId,
      jobTitle: { contains: 'supervis', mode: 'insensitive' },
      roleAssignments: { some: { propertyId } },
    },
    select: {
      id: true,
      name: true,
      jobTitle: true,
      department: true,
      roleAssignments: { where: { propertyId }, select: { role: true, outletId: true } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  const outlets = await c.db.outlet.findMany({
    where: { propertyId, status: 'active' },
    select: { id: true, nameI18n: true },
    orderBy: { id: 'asc' },
  });
  const result = [];
  for (const { roleAssignments, ...user } of users) {
    const roles = roleAssignments.map((r) => ({
      propertyId,
      role: r.role,
      outletId: r.outletId ?? undefined,
    }));
    const grants = await myTasks(c.db, { ...user, email: '', propertyId, roles });
    const covered = (id: string) =>
      roles.some(
        (r) =>
          (!r.outletId || r.outletId === id) &&
          (leads.includes(r.role) || (!r.outletId && r.role === 'group_admin')),
      ) ||
      grants.some((g) => grantCovers(g, propertyId, id) && g.tasks.includes('orders.assignTeam'));
    const { managesBreakfast, rights, roomOutlet } = await breakfastAccess(
      c.db,
      propertyId,
      user.id,
      roles,
    );
    const delegated = grants.some((g) => !g.outletId && g.tasks.includes('breakfast.supervise'));
    const lead = breakfastLead(managesBreakfast, rights, delegated);
    const receipts =
      managesBreakfast || delegated || (rights.view && (rights.financial || rights.payment));
    result.push({
      ...user,
      roles,
      teamTransferOutletIds: outlets.filter((o) => covered(o.id)).map((o) => o.id),
      receipts,
      breakfastTransfers: !!roomOutlet && receipts && (lead || covered(roomOutlet.id)),
      ownTransferGrants: grants
        .filter((g) => g.tasks.includes('orders.reassign'))
        .map((g) => g.outletId ?? 'hotel'),
    });
  }
  return { supervisors: result, outlets };
}

export function registerStaffWorkflows(read: RegisterRead, write: RegisterWrite) {
  read(
    'list_staff_supervisors',
    'management',
    leads,
    'Check active staff with supervisor job titles, their hotel assignments, single and bulk team transfer outlets and breakfast receipt access. Titles alone grant no rights.',
    z.strictObject({}),
    supervisors,
    true,
  );
  read(
    'list_all_orders',
    'orders',
    leads,
    'Search All Orders by room, table, order or Record ID, date, status and payment. Includes order credit and assignment versions. Use list_breakfast_receipts for future deliveries.',
    historyQuery,
    async (c, i) => {
      const outletId = c.access.grant.outletId ?? i.outletId;
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries({ ...i, outletId }))
        if (v !== undefined) params.set(k, String(v));
      const data = await c.native<{ outlets: { id: string }[] }>(
        'staff/assisted-orders/all/' + c.property + '?' + params,
      );
      if (outletId) data.outlets = data.outlets.filter((o) => o.id === outletId);
      return data;
    },
  );
  read(
    'preview_order_reassignment',
    'orders',
    leads,
    'Check one or up to 100 staff orders including breakfast bills. Lists current credit and active recipients eligible at every selected outlet. No orders change.',
    selection,
    (c, i) => assignment(c, i.orderIds),
  );
  write(
    'prepare_order_reassignment',
    'orders',
    leads,
    'Move sales credit for one or up to 100 staff orders including breakfast receipts. Use a staffId from preview_order_reassignment. Preserves original entry, payments and receipts.',
    selection.extend({ staffId: z.uuid(), reason: z.string().trim().min(3).max(240) }),
    async (c, i) => {
      const { orders, staff } = await assignment(c, i.orderIds);
      const recipient = staff.find((s) => s.id === i.staffId);
      if (!recipient) throw new BadRequestException('Choose a different eligible order taker.');
      const moves = orders.filter((o) => o.staffId !== recipient.id);
      if (!moves.length) throw new ConflictException('Already assigned.');
      const totals: Record<string, number> = {};
      for (const o of moves) totals[o.currency] = (totals[o.currency] ?? 0) + o.total;
      return {
        method: 'POST',
        path: 'staff/assisted-orders/assignment/' + c.property,
        body: transferInput.parse({
          outletId: c.access.grant.outletId ?? undefined,
          orders: orders.map(({ id, version, total }) => ({ id, version, total })),
          change: { staffId: i.staffId, reason: i.reason },
        }),
        preview: {
          recipient,
          reason: i.reason,
          moving: moves.length,
          unchanged: orders.length - moves.length,
          totalsMinor: totals,
          orders,
          effect: 'Changes staff credit only. Original entries and payment records stay unchanged.',
        },
      };
    },
  );
  registerBreakfast(read, write, leads);
  registerDesks(read, write);
}
