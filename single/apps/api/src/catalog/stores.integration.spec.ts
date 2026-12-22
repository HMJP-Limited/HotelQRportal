import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { storeRead, storeWrite } from './stores.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());

it('keeps a shortage in transit until review and does not post a receipt twice', async () => {
  const { id: p } = await db.property.create({ data: { name: 'Transfer integration' } });
  const { id: outlet } = await db.outlet.create({
    data: { propertyId: p, nameI18n: { en: 'Bar' }, type: 'restaurant' },
  });
  async function staff() {
    const user = await db.user.create({
      data: { name: 'Store test', email: randomUUID() + '@example.invalid', propertyId: p },
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: p,
      roles: [{ role: 'property_admin', propertyId: p }],
    };
  }
  const sender = await staff(),
    receiver = await staff();
  const { id: item } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'STORE-1',
      baseNameI18n: { en: 'Test bottle' },
      baseDescI18n: {},
      isActive: false,
      stockTracked: true,
      stockUnit: 'bottle',
      dietaryTags: [],
      allergenTags: [],
    },
  });
  const post = (
    actor: typeof sender,
    action: string,
    values: Record<string, string>,
    id?: string,
    revision?: number,
    request = randomUUID(),
  ) => storeWrite(db, p, actor, true, { action, values, id, revision, request });
  const common = { item, source: 'shared', note: 'Integration' };
  const o = await post(sender, 'Opening', { ...common, qty: '10', cost: '12', lot: '001' });
  await expect(post(sender, 'Approve', {}, o.id, 1)).rejects.toMatchObject({ status: 403 });
  await post(receiver, 'Approve', {}, o.id, 1);
  const transfer = await post(sender, 'Transfer', { ...common, destination: outlet, qty: '5' });
  await post(receiver, 'Approve', {}, transfer.id, 1);
  await post(sender, 'Dispatch', { note: 'Sent' }, transfer.id, 2);
  const receive = { actual: '4', note: 'One missing' };
  await expect(post(sender, 'Receive', receive, transfer.id, 3)).rejects.toMatchObject({
    status: 403,
  });
  const request = randomUUID();
  for (let i = 0; i < 2; i++) await post(receiver, 'Receive', receive, transfer.id, 3, request);
  await expect(
    post(receiver, 'Receive', { ...receive, actual: '5' }, transfer.id, 3, request),
  ).rejects.toMatchObject({ status: 409 });
  const state = await storeRead(db, p, sender, true);
  expect(state.records.find((d) => d.id === transfer.id)?.state).toBe('Discrepancy');
  await post(sender, 'Resolve', { note: 'Returned to store' }, transfer.id, 4);
  const balances = await db.stockBalance.findMany({ where: { propertyId: p } });
  expect(Object.fromEntries(balances.map((b) => [b.locationKey, b.onHand]))).toEqual({
    shared: 6,
    [outlet]: 4,
    ['transit:' + transfer.id]: 0,
  });
  // The returned unit retains its receipt history independently from the original five.
  const lots = await db.$queryRaw<
    { remaining: number }[]
  >`select remaining from sku_lots where property_id=${p} and remaining>0 and lot='001' order by remaining`;
  expect(lots.map((l) => l.remaining)).toEqual([1, 4, 5]);
  const clerk = { ...sender, roles: [{ role: 'waiter', propertyId: p, outletId: outlet }] };
  await expect(storeRead(db, p, clerk, false)).rejects.toMatchObject({ status: 403 });
  expect((await storeRead(db, p, clerk, true)).locations.map((l) => l.id)).toEqual([outlet]);
});
