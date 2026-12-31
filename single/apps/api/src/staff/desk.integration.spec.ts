import { myTasks } from './tasks.js';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { DeskController, deskCommand } from './desk.controller.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

it('isolates the six desks by property, assignment and duties, with separate swap approval and stock movement', async () => {
  const db = new PrismaClient();
  try {
    const c = new DeskController(db);
    const { id: p } = await db.property.create({ data: { name: 'Operations test' } });
    const { id: o } = await db.outlet.create({
      data: { propertyId: p, type: 'restaurant', nameI18n: { en: 'Cafe' } },
    });
    const { id: other } = await db.outlet.create({
      data: { propertyId: p, type: 'restaurant', nameI18n: { en: 'Lounge' } },
    });
    async function staff(role: string, outletId?: string): Promise<StaffUserData> {
      const assignment = { propertyId: p, role, outletId };
      const user = await db.user.create({
        data: {
          propertyId: p,
          email: randomUUID() + '@example.invalid',
          name: role,
          roleAssignments: { create: assignment },
        },
      });
      return { id: user.id, propertyId: p, name: role, email: user.email, roles: [assignment] };
    }
    const owner = await staff('group_admin'),
      manager = await staff('hotel_manager'),
      a = await staff('runner', o),
      b = await staff('runner', o),
      otherUser = await staff('runner', other),
      cook = await staff('kitchen', o);
    manager.grants = await myTasks(db, manager);
    expect(manager.grants[0].tasks).toContain('dispatch.manage');
    const base = { request: randomUUID(), outlet: o, note: 'Prepare for the morning shift' };
    const cmd = (x: object) => deskCommand.parse({ ...base, ...x });
    await expect(c.list(p, 'shift-handover', await staff('manager'))).rejects.toMatchObject({
      status: 403,
    });
    await expect(c.list(randomUUID(), 'approvals', owner)).rejects.toThrow();
    await expect(
      c.list(p, 'notifications', { ...manager, lockedStation: 'hot' }),
    ).rejects.toThrow();
    await expect(c.list(p, 'approvals', a)).rejects.toThrow();
    const hand = cmd({
      action: 'handover',
      title: 'Prepare breakfast',
      urgent: true,
      assignee: b.id,
    });
    await expect(c.write(p, 'shift-handover', otherUser, hand)).rejects.toThrow();
    await c.write(p, 'shift-handover', a, hand);
    expect((await c.list(p, 'shift-handover', otherUser)).rows).toHaveLength(0);
    const act = (action: string, revision: number, id = base.request) =>
      deskCommand.parse({ action, revision, id, outlet: o, note: 'Action recorded' });
    await expect(c.write(p, 'shift-handover', a, act('acknowledge', 1))).rejects.toThrow();
    await c.write(p, 'shift-handover', b, act('acknowledge', 1));
    await expect(c.write(p, 'shift-handover', b, act('resolve', 1))).rejects.toThrow();
    await c.write(p, 'shift-handover', b, act('resolve', 2));
    expect((await c.list(p, 'shift-handover', manager)).rows[0]).toMatchObject({
      status: 'resolved',
      revision: 3,
    });
    const alerts = (await c.list(p, 'notifications', b)).rows;
    expect(alerts[0].status).toBe('unread');
    await c.write(p, 'notifications', b, { action: 'read', ids: [alerts[0].id] });
    expect((await c.list(p, 'notifications', b)).rows[0].status).toBe('read');
    expect((await c.list(p, 'notifications', a)).rows[0].status).toBe('unread');
    const complaint = randomUUID();
    const bystander = await staff('waiter', o);
    await c.write(
      p,
      'shift-handover',
      a,
      cmd({
        request: complaint,
        action: 'handover',
        complaint: true,
        title: 'Delayed room meal',
        urgent: true,
        assignee: b.id,
      }),
    );
    const visible = async (u: StaffUserData) =>
      (await c.list(p, 'shift-handover', u)).rows.find((x) => x.id === complaint);
    expect(await visible(bystander)).toBeUndefined();
    expect(await visible(otherUser)).toBeUndefined();
    await expect(
      c.write(p, 'shift-handover', bystander, act('comment', 1, complaint)),
    ).rejects.toMatchObject({ status: 403 });
    expect(await visible(b)).toMatchObject({ kind: 'guest_complaint' });
    await c.write(p, 'shift-handover', manager, act('resolve', 1, complaint));
    expect(await visible(a)).toMatchObject({ status: 'resolved' });
    await c.write(p, 'shift-handover', manager, act('reopen', 2, complaint));
    expect(await visible(manager)).toMatchObject({ status: 'open', revision: 3 });
    expect(
      await db.auditLog.count({
        where: { targetId: complaint, action: { startsWith: 'desk.complaint.' } },
      }),
    ).toBe(3);
    const protectedRequest = randomUUID();
    await c.write(
      p,
      'my-shifts',
      owner,
      cmd({
        request: protectedRequest,
        action: 'available',
        start: '2098-01-20T08:00',
        end: '2098-01-20T20:00',
      }),
    );
    expect(
      (await c.list(p, 'my-shifts', manager)).rows.some((x) => x.id === protectedRequest),
    ).toBe(false);
    await expect(
      c.write(p, 'my-shifts', manager, act('approve', 1, protectedRequest)),
    ).rejects.toMatchObject({ status: 403 });
    const request = randomUUID();
    await c.write(
      p,
      'my-shifts',
      a,
      cmd({ request, action: 'available', start: '2098-01-20T08:00', end: '2098-01-20T20:00' }),
    );
    expect((await c.list(p, 'my-shifts', b)).rows).toHaveLength(0);
    await expect(c.write(p, 'my-shifts', a, act('approve', 1, request))).rejects.toThrow();
    await c.write(p, 'my-shifts', manager, act('approve', 1, request));
    const shift = await db.staffShift.create({
      data: {
        userId: a.id,
        role: 'runner',
        propertyId: p,
        outletId: o,
        startsAt: new Date('2098-01-20T09:00Z'),
        endsAt: new Date('2098-01-20T12:00Z'),
        createdBy: owner.id,
      },
    });
    const swap = randomUUID();
    const offer = { request: swap, action: 'swap', shift: shift.id, assignee: b.id };
    await expect(
      c.write(p, 'my-shifts', a, cmd({ ...offer, assignee: cook.id })),
    ).rejects.toThrow();
    await c.write(p, 'my-shifts', a, cmd(offer));
    await expect(c.write(p, 'my-shifts', manager, act('approve', 1, swap))).rejects.toThrow();
    await c.write(p, 'my-shifts', b, act('accept', 1, swap));
    await c.write(p, 'my-shifts', manager, act('approve', 2, swap));
    expect((await db.staffShift.findFirstOrThrow({ where: { id: shift.id } })).userId).toBe(b.id);
    const guest = await db.guestSession.create({
      data: { outletId: o, qrToken: randomUUID(), signedTokenHash: randomUUID() },
    });
    const service = await db.serviceRequest.create({
      data: {
        propertyId: p,
        outletId: o,
        type: 'towels',
        locationLabel: 'Room 102',
        guestSessionId: guest.id,
      },
    });
    const assign = deskCommand.parse({
      action: 'assign',
      outlet: o,
      id: service.id,
      previous: null,
      assignee: a.id,
    });
    await expect(c.write(p, 'service-dispatch', cook, assign)).rejects.toThrow();
    const dispatch = {
      ...cook,
      grants: [{ propertyId: p, outletId: o, tasks: ['dispatch.manage' as const] }],
    };
    await c.write(p, 'service-dispatch', dispatch, assign);
    await c.write(p, 'service-dispatch', manager, {
      action: 'escalate',
      id: service.id,
      outlet: o,
    });
    expect((await c.list(p, 'service-dispatch', owner)).rows[0].urgent).toBe(true);
    const product = await db.menuItem.create({
      data: {
        propertyId: p,
        sku: 'ST-01',
        baseNameI18n: { en: 'Water' },
        baseDescI18n: {},
        dietaryTags: [],
        allergenTags: [],
        stockTracked: true,
        outletMenuItems: { create: { outletId: o, priceMinor: 10000, currency: 'NGN' } },
      },
    });
    const supply = cmd({ request: randomUUID(), action: 'supply', item: product.id, qty: 2 });
    await c.write(p, 'stock-requests', a, supply);
    await c.write(p, 'stock-requests', a, supply);
    expect((await c.list(p, 'stock-requests', a)).rows).toMatchObject([{ status: 'Requested' }]);
    expect((await c.list(p, 'stock-requests', b)).rows).toHaveLength(0);
    expect((await c.list(p, 'approvals', owner)).rows.some((d) => d.kind === 'Inventory')).toBe(
      true,
    );
  } finally {
    await db.$disconnect();
  }
}, 60000);
