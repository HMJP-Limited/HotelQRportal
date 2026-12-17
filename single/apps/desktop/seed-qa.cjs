// Run once on a fresh isolated database after the performance seed.
require('node:assert/strict').match(
  process.env.DATABASE_URL,
  /^postgresql:\/\/postgres:[a-z0-9]+@127\.0\.0\.1:55637\/hqrpos$/,
);
const { PrismaClient } = require('../api/node_modules/@prisma/client');
const db = new PrismaClient();
(async () => {
  const { hashPassword } = await import('../api/dist/auth/password.js');
  const property = await db.property.findFirstOrThrow({
    where: { groupId: 'performance-fixture' },
  });
  const propertyId = property.id;
  const outlet = await db.outlet.findFirstOrThrow({ where: { propertyId } });
  const outletId = outlet.id;
  const user = await db.user.create({
    data: {
      email: 'desktop@hotel.invalid',
      name: 'Desktop QA',
      propertyId,
      passwordHash: await hashPassword('Fixture-Only-27!'),
    },
  });
  for (const role of ['waiter', 'cashier'])
    await db.roleAssignment.create({ data: { userId: user.id, role, propertyId, outletId } });
  await db.property.update({
    where: { id: propertyId },
    data: { checkoutMethods: ['cash_on_delivery', 'manual_pos', 'manual_transfer'] },
  });
  await db.table.create({ data: { outletId, label: '04' } });
  await db.businessDay.create({
    data: {
      propertyId,
      outletId,
      openedBy: user.id,
      businessDate: new Date(),
      openingFloatMinor: 0,
    },
  });
})().finally(() => db.$disconnect());
