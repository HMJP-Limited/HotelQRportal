import { SummaryController } from '../finance/pos-summary.js';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { describe, it, expect } from 'vitest';
import { MobileInboxController } from './mobile-inbox.controller.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { notifyMobile } from '../realtime/mobile-push.js';
import { vi } from 'vitest';

describe('Staff mobile queue', () => {
  it('pages payments, shares reads between devices and separates outlets, roles and users', async () => {
    const db = new PrismaClient();
    const propertyId = randomUUID(),
      outletId = randomUUID(),
      other = randomUUID();
    const marker = randomUUID();
    try {
      await db.property.create({
        data: { id: propertyId, name: 'Mobile test ' + marker },
        select: { id: true },
      });
      for (const id of [outletId, other])
        await db.outlet.create({
          data: { id, propertyId, nameI18n: { en: 'Test' }, type: 'room_service' },
          select: { id: true },
        });
      const staff = await Promise.all(
        [0, 1].map((n) =>
          db.user.create({
            data: { name: 'Mobile test', email: marker + n + '@example.invalid', propertyId },
            select: { id: true, name: true, email: true },
          }),
        ),
      );
      const actor = {
        ...staff[0]!,
        propertyId,
        roles: [{ role: 'cashier', outletId, propertyId }],
      };
      const table = await db.table.create({ data: { outletId, label: '04' } });
      const session = (qrToken: string, outlet = outletId) =>
        db.guestSession.create({
          data: { outletId: outlet, qrToken, signedTokenHash: randomUUID() },
        });
      const guest = await session('qa');
      const otherGuest = await session('qa-other', other);
      const assisted = await session('staff-assisted');
      const entries = Array.from({ length: 109 }, (_, i) => ({
        id: randomUUID(),
        number: marker.slice(0, 8) + '-' + i,
        propertyId,
        outletId: i === 108 ? other : outletId,
        guestSessionId: i === 108 ? otherGuest.id : guest.id,
        tableId: i === 0 ? table.id : null,
        subtotalMinor: 100,
        totalMinor: 100,
        taxMinor: 0,
        serviceChargeMinor: 0,
        status: 'placed',
        paymentMethod: 'manual_transfer',
      }));
      await db.order.createMany({ data: entries });
      const payments = new ManualPaymentsController(db);
      const first = await payments.list(outletId, actor, undefined, 'mobile');
      if (Array.isArray(first)) throw Error('Expected paged response');
      expect(first.orders).toHaveLength(100);
      expect(first.total).toBe(108);
      const next = await payments.list(outletId, actor, undefined, 'mobile', first.nextCursor!);
      if (Array.isArray(next)) throw Error('Missing second page');
      expect(new Set([...first.orders, ...next.orders].map((o) => o.id))).toEqual(
        new Set(entries.slice(0, 108).map((e) => e.id)),
      );
      expect(await payments.list(other, actor)).toEqual([]);
      expect(await payments.list(outletId, actor)).toHaveLength(50);
      const a = new MobileInboxController(db),
        b = new MobileInboxController(db);
      const id = entries[0]!.id;
      for (const role of ['front_desk', 'waiter', 'cashier', 'manager', 'property_admin']) {
        const operator = { ...actor, roles: [{ role, propertyId, outletId }] };
        const visible = await a.incoming(propertyId, operator);
        expect(visible).toHaveLength(108);
        expect(visible.find((t) => t.id === id)?.table).toBe('04');
        expect(visible.every((t) => t.outletId === outletId && !t.seen)).toBe(true);
        expect(visible[0]).not.toHaveProperty('payments');
        const detail = await a.incomingDetails(propertyId, id, operator);
        expect(detail.dueMinor).toBe(100);
        expect(detail).not.toHaveProperty('payments');
        await expect(
          a.incomingDetails(propertyId, entries[108]!.id, operator),
        ).rejects.toMatchObject({ status: 403 });
        await expect(a.acknowledge(propertyId, entries[108]!.id, operator)).rejects.toMatchObject({
          status: 403,
        });
      }
      const runner = { ...actor, roles: [{ role: 'runner', propertyId, outletId }] };
      await expect(a.incoming(propertyId, runner)).rejects.toMatchObject({ status: 403 });
      await expect(a.incoming(randomUUID(), actor)).rejects.toMatchObject({ status: 403 });
      await a.acknowledge(propertyId, id, actor);
      await a.acknowledge(propertyId, id, actor);
      expect((await b.incoming(propertyId, actor)).filter((t) => t.seen).map((t) => t.id)).toEqual([
        id,
      ]);
      expect(
        (await b.incoming(propertyId, { ...actor, id: staff[1]!.id })).some((t) => t.seen),
      ).toBe(false);
      for (const data of [
        { guestSessionId: assisted.id },
        { guestSessionId: guest.id, createdByStaff: actor.id },
        { createdByStaff: null, releaseAt: new Date(Date.now() + 3600000) },
        { releaseAt: null, status: 'accepted' },
      ]) {
        await db.order.update({ where: { id }, data });
        await expect(a.incomingDetails(propertyId, id, actor)).rejects.toMatchObject({
          status: 403,
        });
        expect((await a.incoming(propertyId, actor)).some((t) => t.id === id)).toBe(false);
      }
      // Daily numbers belong only to real orders. Create synthetic data separately.
      const synthetic = await db.order.create({
        data: {
          ...entries[0]!,
          id: randomUUID(),
          number: marker.slice(0, 8) + '-qa',
          isSynthetic: true,
        },
      });
      await expect(a.incomingDetails(propertyId, synthetic.id, actor)).rejects.toMatchObject({
        status: 403,
      });
      expect((await a.incoming(propertyId, actor)).some((t) => t.id === synthetic.id)).toBe(false);
      await db.order.update({ where: { id }, data: { status: 'placed' } });
      // Personal reports follow the staff placement event, never a guest alert read.
      await db.orderEvent.createMany({
        data: [1, 2, 108].map((i) => ({
          orderId: entries[i]!.id,
          actorId: i === 2 ? staff[1]!.id : actor.id,
          actorType: 'staff',
          revision: 1,
          toStatus: 'placed',
        })),
      });
      const reports = new SummaryController(db);
      const both = {
        ...actor,
        roles: [...actor.roles, { role: 'cashier', outletId: other, propertyId }],
      };
      const request = { mode: 'mine_all' as const, site: outletId };
      await expect(reports.read(actor, request)).resolves.toMatchObject({
        totals: { orders: 1, sales: 100 },
      });
      await expect(reports.read(both, request)).resolves.toMatchObject({
        totals: { orders: 2, sales: 200 },
        outlet: 'All my outlets',
      });
      await expect(reports.read(both, { ...request, mode: 'hotel' })).rejects.toMatchObject({
        status: 403,
      });
      const req = {
        kind: 'payment' as const,
        ids: [entries[0]!.id, entries[108]!.id],
        read: [] as string[],
      };
      const expected = { read: [entries[0]!.id] };
      expect(await a.sync(outletId, actor, { ...req, read: req.ids })).toEqual(expected);
      expect(await a.sync(outletId, actor, { ...req, read: req.ids })).toEqual(expected);
      expect(await b.sync(outletId, actor, req)).toEqual(expected);
      expect(await b.sync(outletId, { ...actor, id: staff[1]!.id }, req)).toEqual({ read: [] });
      await expect(b.sync(other, actor, req)).rejects.toMatchObject({ status: 403 });
      await expect(b.sync(outletId, actor, { ...req, kind: 'placed' })).rejects.toMatchObject({
        status: 403,
      });
    } finally {
      await db.orderEvent.deleteMany({ where: { order: { propertyId } } });
      await db.order.deleteMany({ where: { propertyId } });
      await db.user.deleteMany({ where: { propertyId } });
      await db.guestSession.deleteMany({ where: { outletId: { in: [outletId, other] } } });
      await db.table.deleteMany({ where: { outletId } });
      await db.outlet.deleteMany({ where: { propertyId } });
      await db.property.deleteMany({ where: { id: propertyId } });
      await db.$disconnect();
    }
  });
  it('sends payment notifications only to active cashiers', async () => {
    const findMany = vi.fn().mockResolvedValue([{ mobilePushToken: 'fcm:test' }]);
    const db = {
      outlet: { findUnique: async () => ({ propertyId: 'p' }) },
      staffRefreshSession: { findMany },
    };
    const send = vi.fn().mockResolvedValue('accepted');
    await notifyMobile(db as never, 'o', 'payment', undefined, { send });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.user.roleAssignments.some.OR[1]).toEqual({
      outletId: 'o',
      role: { in: ['cashier'] },
    });
    expect(send.mock.calls[0]![1]).toEqual({
      event: 'payment',
      outletId: 'o',
    });
  });
});
