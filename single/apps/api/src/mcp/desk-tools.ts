import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import {
  STAFF_ACCESS_GROUPS,
  deskLeads,
  dispatchRoles,
  type DeskData,
  type DeskName,
} from '@hotelqr/contracts';
import { deskCommand } from '../staff/desk.controller.js';
import type { RegisterRead, RegisterWrite, ToolContext } from './tools.js';

const staff = STAFF_ACCESS_GROUPS.map((r) => r.role).filter((r) => r !== 'director');
const browse = z.strictObject({
  outletId: z.uuid().optional(),
  status: z.string().max(60).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.int().min(1).default(1),
  pageSize: z.int().min(1).max(100).default(25),
});
const desks = [
  [
    'service-dispatch',
    'service_dispatch',
    'management',
    dispatchRoles,
    'View service requests, assignees, urgency and available routing actions.',
  ],
  [
    'my-shifts',
    'my_shifts',
    'management',
    staff,
    'View shifts, availability, swaps and eligible colleagues.',
  ],
  [
    'shift-handover',
    'shift_handovers',
    'management',
    staff,
    'View shared handovers, assignments, comments and status.',
  ],
  [
    'approvals',
    'staff_approvals',
    'management',
    [...deskLeads, 'accountant'],
    'Open pending order, expense, breakfast and inventory requests in your permitted queues. Decisions require the source workflow.',
  ],
  [
    'notifications',
    'staff_notifications',
    'management',
    staff,
    'View your order, team and permitted report notifications.',
  ],
  [
    'stock-requests',
    'stock_requests',
    'catalogue',
    staff,
    'Review your outlet stock requests and tracked supplies.',
  ],
] as const;
const path = (c: ToolContext, page: DeskName) => 'staff/desks/' + c.property + '/' + page;
async function desk(c: ToolContext, page: DeskName) {
  const data = await c.native<DeskData>(path(c, page));
  const scopes: Record<string, string> = {
    Order: 'orders',
    Report: 'reports',
    Expense: 'finance',
    Breakfast: 'reception',
    Inventory: 'catalogue',
  };
  if (page === 'approvals' || page === 'notifications')
    data.rows = data.rows.filter((r) => {
      const scope = scopes[r.kind];
      return (
        (!scope || c.access.groups.includes(scope)) &&
        (r.kind !== 'Report' || c.access.reportsAllowed)
      );
    });
  return data;
}
type Command = z.infer<typeof deskCommand>;
function checked<T>(value: T | undefined | false): T {
  if (!value)
    throw new ConflictException('Refresh the staff page and check the selected record or action.');
  return value;
}
async function preview(c: ToolContext, page: DeskName, b: Command) {
  const d = await desk(c, page);
  if (b.action === 'read') {
    const ids = new Set(b.ids);
    const records = d.rows
      .filter((row) => ids.has(row.id) && row.status === 'unread')
      .map((r) => ({ id: r.id, title: r.title }));
    checked(records.length === b.ids.length);
    return { records };
  }
  const outlet = checked(d.outlets.find((o) => o.id === b.outlet));
  if ('id' in b) {
    const row = checked(d.rows.find((r) => r.id === b.id && r.outletId === b.outlet));
    if (!row.commands?.includes(b.action)) throw new ForbiddenException();
    if ('revision' in b) checked(row.revision === b.revision);
    const target =
      b.action === 'assign' && b.assignee
        ? checked(row.choices?.find((p) => p.id === b.assignee))
        : undefined;
    if (b.action === 'assign') checked((row.previous ?? null) === b.previous);
    if (b.action === 'route') checked(row.teams?.includes(b.team));
    if (
      ['comment', 'decline', 'resolve', 'reopen'].includes(b.action) &&
      'note' in b &&
      b.note.length < 3
    )
      throw new BadRequestException('Add a note.');
    return { outlet, record: row.title, status: row.status, who: row.who, target };
  }
  if (b.action === 'supply')
    return { outlet, item: checked(d.products?.[b.outlet]?.find((i) => i.id === b.item)) };
  if (b.action === 'swap') {
    const shift = checked(d.shifts?.find((s) => s.id === b.shift && s.outletId === b.outlet));
    return {
      outlet,
      shift: shift.name,
      target: checked(shift.people.find((p) => p.id === b.assignee)),
    };
  }
  if (b.action === 'handover' && b.assignee)
    return { outlet, target: checked(d.people?.[b.outlet]?.find((p) => p.id === b.assignee)) };
  return { outlet, zone: d.zone };
}
export function registerDesks(read: RegisterRead, write: RegisterWrite) {
  for (const [page, name, group, roles, description] of desks) {
    read(
      'list_' + name,
      group,
      roles,
      description,
      browse,
      async (c, i) => {
        const { rows, people, products, shifts, ...base } = await desk(c, page);
        const q = i.q?.toLowerCase();
        const matches = rows.filter(
          (r) =>
            (!i.outletId || r.outletId === i.outletId) &&
            (!i.status || r.status === i.status) &&
            (!q || [r.title, r.who, r.detail, r.kind].join(' ').toLowerCase().includes(q)),
        );
        const options = (items: DeskData['products']) =>
          items && i.outletId ? { [i.outletId]: items[i.outletId] ?? [] } : items;
        return {
          ...base,
          people: options(people),
          products: options(products),
          shifts: shifts?.filter((s) => !i.outletId || s.outletId === i.outletId),
          total: matches.length,
          page: i.page,
          pageSize: i.pageSize,
          rows: matches.slice((i.page - 1) * i.pageSize, i.page * i.pageSize),
        };
      },
      false,
    );
  }
  // Derive the command shapes from the portal. Each tool fixes both the page and the allowed actions.
  const [handover, availability, swap, update, supply, assign, route, escalate, mark] =
    deskCommand.options;
  const hand = update.extend({ action: z.enum(['acknowledge', 'resolve', 'reopen', 'comment']) });
  const shift = update.extend({ action: z.enum(['accept', 'approve', 'decline', 'withdraw']) });
  const commands = [
    [
      'service-dispatch',
      'prepare_service_dispatch',
      z.discriminatedUnion('action', [assign, route, escalate]),
      'Assign, route or escalate a service request. Supply the previous assignee or null.',
    ],
    [
      'my-shifts',
      'prepare_shift_request',
      z.discriminatedUnion('action', [availability, swap, shift]),
      'Submit availability in hotel local time, swap shifts or decide an eligible request. Swaps retain independent approval.',
    ],
    [
      'shift-handover',
      'prepare_shift_handover',
      z.discriminatedUnion('action', [handover, hand]),
      'Create, acknowledge, comment on, resolve or reopen a handover.',
    ],
    [
      'stock-requests',
      'prepare_stock_request',
      supply,
      'Request a tracked product from the shared store. Stock release and acceptance remain separate.',
    ],
    [
      'notifications',
      'prepare_read_notifications',
      mark,
      'Mark selected unread notifications as read for your account.',
    ],
  ] as const;
  for (const [page, name, schema, description] of commands) {
    const [, , group, roles] = desks.find(([p]) => p === page)!;
    write(
      name,
      group,
      roles,
      description,
      z.strictObject({ command: schema }),
      async (c, { command }) => ({
        method: 'POST',
        path: path(c, page),
        body: command,
        preview: { command, ...(await preview(c, page, command)) },
      }),
      false,
    );
  }
}
