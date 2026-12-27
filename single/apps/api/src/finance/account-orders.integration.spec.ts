import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { accountOrders } from './account-orders.js';

it('keeps accounting registers, counts, searches and request history within the granted outlet', async () => {
  const db = new TenantPrismaClient();
  const propertyId = (await db.property.create({ data: { name: 'Register QA' } })).id;
  const where = { propertyId };
  try {
    const user = await db.user.create({
      data: { propertyId, name: 'Accounts', email: randomUUID() + '@example.invalid' },
    });
    const create = async (name: string) =>
      db.outlet.create({ data: { propertyId, type: 'restaurant', nameI18n: { en: name } } });
    const a = await create('Restaurant'),
      b = await create('Bar');
    const actor = {
      id: user.id,
      name: user.name,
      email: user.email!,
      propertyId,
      roles: [{ propertyId, outletId: a.id, role: 'accountant' }],
    };
    const read = (view: string, opts = {}) =>
      accountOrders(db, actor, { propertyId, outletId: a.id, view, ...opts });
    for (const outletId of [a.id, b.id]) {
      const order = await db.order.create({
        data: {
          propertyId,
          outletId,
          number: randomUUID(),
          status: 'placed',
          currency: 'NGN',
          paymentMethod: 'manual_pos',
          subtotalMinor: 10000,
          totalMinor: 10000,
          taxMinor: 0,
          serviceChargeMinor: 0,
        },
      });
      for (const [action, status] of [
        ['refund', 'pending'],
        ['refund', 'rejected'],
        ['void', 'pending'],
      ]) {
        await db.managerActionRequest.create({
          data: {
            propertyId,
            orderId: order.id,
            amountMinor: 10000,
            requestedBy: user.id,
            idempotencyKey: randomUUID(),
            reason: 'QA request',
            action,
            status,
          },
        });
      }
    }
    await expect(read('counts', { outletId: b.id })).rejects.toThrow();
    await expect(read('counts', { outletId: undefined })).rejects.toThrow();
    expect(await read('order-changes', { history: 'modified' })).toMatchObject({ count: 0 });
    expect(await read('counts')).toEqual({ refunds: 1, changes: 1 });
    expect(await read('all-orders', { q: 'Restaur' })).toMatchObject({
      count: 1,
      rows: [{ outlet: 'Restaurant', due: 10000 }],
    });
    expect(await read('all-orders', { q: '%' })).toMatchObject({ count: 0 });
    expect(await read('refund-requests')).toMatchObject({
      count: 1,
      rows: [{ request: { kind: 'refund', state: 'pending' } }],
    });
    expect(await read('refund-requests', { history: '1' })).toMatchObject({ count: 2 });
    expect(await read('order-changes')).toMatchObject({
      count: 1,
      rows: [{ request: { kind: 'void' } }],
    });
  } finally {
    await db.managerActionRequest.deleteMany({ where });
    await db.order.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.outlet.deleteMany({ where });
    await db.property.delete({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
