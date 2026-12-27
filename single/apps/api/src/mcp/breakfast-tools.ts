import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { breakfastInput, pastRoomsInput, type Change } from '../order/breakfast.js';
import type { BreakfastController } from '../order/breakfast.controller.js';
import type { RegisterRead, RegisterWrite, ToolContext } from './tools.js';

type Board = Awaited<ReturnType<BreakfastController['list']>>;
const day = z.iso.date();
const browse = z.strictObject({
  day: day.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.int().min(1).default(1),
  pageSize: z.int().min(1).max(100).default(25),
});
const path = (c: ToolContext) => 'staff/breakfast/' + c.property;
const load = (c: ToolContext, date?: string) =>
  c.native<Board>(path(c) + (date ? '?day=' + date : ''));
const quick = breakfastInput
  .pick({
    day: true,
    roomId: true,
    revision: true,
    policyRevision: true,
    guests: true,
    slots: true,
    reason: true,
    meal: true,
    quantity: true,
    method: true,
  })
  .required({ reason: true });
function checkedRoom(b: Board, change: Change) {
  const room = b.rooms.find((r) => r.id === change.roomId);
  if (
    !room ||
    room.revision !== change.revision ||
    (change.policyRevision !== undefined && change.policyRevision !== b.policy.revision)
  )
    throw new ConflictException(
      'Refresh the breakfast register and check the room and policy revisions.',
    );
  const slots = change.slots ?? [];
  const selected = slots.map((i) => room.people?.[i]);
  if (selected.some((p) => !p) || new Set(slots).size !== slots.length)
    throw new BadRequestException('Choose distinct guest slots in this room.');
  const direct = change.action === 'recordPastService';
  if (direct) {
    if (!b.canRecord) throw new ForbiddenException();
    if (!change.amendHistory || !change.reason)
      throw new BadRequestException('Confirm the date and give a reason.');
    if (
      room.people?.length
        ? !slots.length || change.guests
        : !change.guests || change.guests.length !== 1 || change.slots
    )
      throw new BadRequestException(
        'Select existing guest slots or enter a single guest reference for an empty room.',
      );
  }
  const existing = selected[0]?.orderId;
  const delivery = direct
    ? change.mode === 'delivery'
    : change.action === 'serve' && selected.some((s) => s?.mode === 'delivery');
  const units = change.quantity ?? 1;
  if (
    direct &&
    selected.some(
      (p) =>
        p?.pending ||
        p?.correction ||
        p?.orderId !== existing ||
        (!['waiting', 'requested', 'ready'].includes(p!.status) &&
          !(delivery && !existing && p?.status === 'served' && p.mode === 'restaurant')) ||
        (p?.mode === 'delivery' && !delivery),
    )
  )
    throw new BadRequestException(
      'Select eligible guests without pending corrections or conflicting bills.',
    );
  if (direct && !delivery && (change.quantity || change.method))
    throw new BadRequestException('Delivery charges require room delivery.');
  if (delivery) {
    if (!b.outlet || !b.policy.delivery) throw new ForbiddenException('Room delivery unavailable.');
    if (existing) {
      if (
        b.day > b.today ||
        change.method ||
        change.quantity ||
        room.people?.filter((p) => p.orderId === existing).length !== slots.length
      )
        throw new ConflictException('Select the entire scheduled delivery without a new charge.');
    } else if (
      !change.method ||
      !b.methods.includes(change.method) ||
      units > Math.max(1, slots.length) ||
      (!b.policy.multiUnit && units > 1)
    )
      throw new BadRequestException('Check the delivery units and enabled payment method.');
  }
  return {
    room: room.number,
    revision: room.revision,
    action: change.action,
    slots,
    ...(delivery
      ? {
          existingOrderId: existing ?? null,
          newBillMinor: existing ? 0 : units * b.deliveryMinor,
          method: change.method ?? null,
        }
      : {}),
  };
}
function summary(b: Board, changes: Change[]) {
  const rooms = changes.map((change) => checkedRoom(b, change));
  return {
    day: b.day,
    policyRevision: b.policy.revision,
    scheduled: b.day > b.today,
    rooms,
    currency: 'NGN',
    newBillsMinor: rooms.reduce((sum, r) => sum + (r.newBillMinor ?? 0), 0),
    effect:
      'New delivery bills are unpaid. Verify collection separately before issuing a paid receipt.',
  };
}
async function prepare(c: ToolContext, i: Change) {
  const b = await load(c, i.day);
  const body = { ...i, policyRevision: i.policyRevision ?? b.policy.revision };
  return {
    method: 'POST' as const,
    path: path(c),
    body,
    preview: { ...summary(b, [body]), change: body },
  };
}
export function registerBreakfast(read: RegisterRead, write: RegisterWrite, leads: string[]) {
  read(
    'list_breakfast_rooms',
    'reception',
    leads,
    'Read the breakfast register for a hotel service date including room IDs, zero-based guest slots, revisions, enabled methods and delivery rate in minor units. Search by room, floor or visible guest reference.',
    browse,
    async (c, i) => {
      const { rooms, bills: _bills, ...b } = await load(c, i.day);
      const q = i.q?.toLowerCase();
      const matches = rooms.filter(
        (r) =>
          !q ||
          [r.number, r.floor, ...(r.people ?? []).map((p) => p.guest)].some((v) =>
            String(v ?? '')
              .toLowerCase()
              .includes(q),
          ),
      );
      return {
        ...b,
        total: matches.length,
        page: i.page,
        pageSize: i.pageSize,
        rooms: matches
          .slice((i.page - 1) * i.pageSize, i.page * i.pageSize)
          .map((r) => ({ ...r, people: r.people?.map((p, slot) => ({ ...p, slot })) ?? null })),
      };
    },
    false,
  );
  read(
    'list_breakfast_receipts',
    'reception',
    [...leads, 'cashier'],
    'Find room delivery orders by service date, room, order number, Record ID or balance. Use id for reassignment and get_order_document for a guest check or paid receipt. Monetary values are minor units.',
    browse.extend({ status: z.enum(['all', 'paid', 'due', 'inactive']).default('all') }),
    async (c, i) => {
      const b = await load(c, i.day);
      if (!b.rights.financial && !b.rights.payment) throw new ForbiddenException();
      const roomByOrder = new Map(
        b.rooms.flatMap((r) => (r.people ?? []).map((p) => [p.orderId, r.number] as const)),
      );
      const records = b.bills.map((bill) => {
        const group = ['cancelled', 'expired', 'voided', 'refunded'].includes(bill.status)
          ? 'inactive'
          : bill.due
            ? 'due'
            : 'paid';
        return {
          ...bill,
          room: roomByOrder.get(bill.id) ?? null,
          group,
          document: group === 'paid' ? 'sales' : group === 'due' ? 'check' : null,
        };
      });
      const query = i.q?.toLowerCase().replace(/^#/, '');
      const matches = records.filter(
        (r) =>
          (i.status === 'all' || r.group === i.status) &&
          (!query ||
            [r.room, r.number, r.dailyNumber?.toString().padStart(4, '0')].some((v) =>
              String(v ?? '')
                .toLowerCase()
                .includes(query),
            )),
      );
      return {
        day: b.day,
        currency: 'NGN',
        total: matches.length,
        page: i.page,
        pageSize: i.pageSize,
        paidMinor: matches.reduce((v, r) => v + (r.group === 'paid' ? r.total : 0), 0),
        dueMinor: matches.reduce((v, r) => v + (r.group === 'due' ? r.due : 0), 0),
        bills: matches.slice((i.page - 1) * i.pageSize, i.page * i.pageSize),
      };
    },
    false,
  );
  write(
    'prepare_breakfast_delivery',
    'reception',
    leads,
    'Create a room breakfast order for any service date. Use the current room revision, guests (one reference for an empty room) or slots, and an enabled method. For scheduled fulfilment omit method and quantity to reuse the bill. No payment is recorded.',
    quick,
    (c, i) =>
      prepare(c, {
        ...i,
        action: 'recordPastService',
        mode: 'delivery',
        amendHistory: true,
        requestId: c.key,
      }),
    false,
  );
  write(
    'prepare_breakfast_update',
    'reception',
    leads,
    'Prepare a register, correction or fulfilment action against the current room revision. Use recordPastService with amendHistory and a reason for dated entries. No payment confirmation.',
    breakfastInput,
    prepare,
    false,
  );
  write(
    'prepare_breakfast_rooms',
    'reception',
    leads,
    'Record or schedule breakfast for up to 100 distinct rooms on one service date in one approval. Use list_breakfast_rooms for room and policy revisions. Each room needs a unique requestId. Delivery creates an unpaid bill.',
    pastRoomsInput,
    async (c, i) => {
      const b = await load(c, i.day);
      const { rooms, ...defaults } = i;
      const changes = rooms.map((room) => ({
        ...defaults,
        ...room,
        ...(room.mode === 'restaurant' ? { method: undefined, quantity: undefined } : {}),
        action: 'recordPastService' as const,
        amendHistory: true as const,
      }));
      return {
        path: path(c) + '/past-rooms',
        method: 'POST',
        body: i,
        preview: { ...summary(b, changes), reason: i.reason },
      };
    },
    false,
  );
}
