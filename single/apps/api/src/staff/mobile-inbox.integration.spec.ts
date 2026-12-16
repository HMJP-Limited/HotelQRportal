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
      const entries = Array.from({ length: 109 }, (_, i) => ({
        id: randomUUID(),
        number: marker.slice(0, 8) + '-' + i,
        propertyId,
        outletId: i === 108 ? other : outletId,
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
      await db.order.deleteMany({ where: { propertyId } });
      await db.user.deleteMany({ where: { propertyId } });
      await db.outlet.deleteMany({ where: { propertyId } });
      await db.property.deleteMany({ where: { id: propertyId } });
      await db.$disconnect();
    }
  });
  it('sends payment notifications only to active cashiers', async () => {
    const findMany = vi.fn().mockResolvedValue([{ mobilePushToken: 'test' }]);
    const db = {
      outlet: { findUnique: async () => ({ propertyId: 'p' }) },
      staffRefreshSession: { findMany },
    };
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ data: [{ status: 'ok' }] }) });
    vi.stubGlobal('fetch', fetch);
    try {
      await notifyMobile(db as never, 'o', 'payment');
      const where = findMany.mock.calls[0]![0].where;
      expect(where.user.roleAssignments.some.OR[1]).toEqual({
        outletId: 'o',
        role: { in: ['cashier'] },
      });
      expect(JSON.parse(fetch.mock.calls[0]![1].body)[0].data).toEqual({
        event: 'payment',
        outletId: 'o',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
