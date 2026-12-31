import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect, afterAll, vi } from 'vitest';
import { stockOverview, dutyRead, dutyWrite } from './duty-stock.js';
import { credentials } from '../admin/credentials.js';

const db = new PrismaClient();
afterAll(() => db.$disconnect());

async function setup() {
  const { id: p } = await db.property.create({ data: { name: 'Duty and vault QA' } });
  const { id: o } = await db.outlet.create({
    data: { propertyId: p, type: 'restaurant', nameI18n: { en: 'Test' } },
  });
  async function actor(role: string, jobTitle?: string) {
    if (jobTitle) await db.staffJobTitle.create({ data: { propertyId: p, name: jobTitle } });
    const { id, email, name } = await db.user.create({
      data: {
        propertyId: p,
        name: role,
        jobTitle,
        email: randomUUID() + '@example.invalid',
        roleAssignments: { create: [{ role, scope: 'hotel', propertyId: p }] },
      },
    });
    return { id, email, name, propertyId: p, roles: [{ propertyId: p, role }] };
  }
  return { actor, p, o };
}
it('limits count and adjustment rights by outlet, duty and shift and preserves discrepancies', async () => {
  const { actor, p, o } = await setup();
  const manager = await actor('manager'),
    supervisor = await actor('manager', 'Supervisor'),
    cashier = await actor('cashier'),
    account = await actor('accountant'),
    bar = await actor('bar');
  const { id } = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'QA1',
      baseNameI18n: { en: 'Bottle' },
      baseDescI18n: {},
      dietaryTags: [],
      allergenTags: [],
      outletMenuItems: { create: { outletId: o, priceMinor: 1000, currency: 'NGN' } },
    },
  });
  const config = { action: 'configure' as const, enabled: true, revision: 0 };
  expect(await stockOverview(db, p, cashier)).toMatchObject([{ id: o, items: [] }]);
  await expect(stockOverview(db, p, bar)).rejects.toMatchObject({ status: 403 });
  expect((await dutyRead(db, p, cashier)).outlets).toEqual([]);
  await expect(dutyWrite(db, p, o, supervisor, config)).rejects.toMatchObject({ status: 403 });
  await dutyWrite(db, p, o, manager, config);
  await expect(dutyRead(db, p, bar, o)).rejects.toMatchObject({ status: 403 });
  const assigned = {
    ...bar,
    grants: [{ propertyId: p, outletId: o, tasks: ['stock.count' as const] }],
  };
  expect((await dutyRead(db, p, assigned, o)).outlets[0]).toMatchObject({
    count: true,
    adjust: false,
  });
  const adj = {
    action: 'adjust' as const,
    mode: 'add' as const,
    line: { id, quantity: 10, revision: 0 },
    reason: 'Opening count',
    request: randomUUID(),
  };
  await expect(dutyWrite(db, p, o, supervisor, adj)).rejects.toMatchObject({ status: 403 });
  await expect(dutyWrite(db, p, o, assigned, adj)).rejects.toMatchObject({ status: 403 });
  await dutyWrite(db, p, o, account, adj);
  await expect(dutyWrite(db, p, o, manager, adj)).rejects.toMatchObject({ status: 409 });
  const { id: shift } = await db.staffShift.create({
    data: {
      propertyId: p,
      userId: cashier.id,
      role: 'cashier',
      createdBy: cashier.id,
      origin: 'staff_login',
      startsAt: new Date(Date.now() - 100000),
      endsAt: new Date(Date.now() + 100000),
    },
  });
  const count = {
    action: 'count' as const,
    phase: 'opening' as const,
    shift,
    lines: [{ id, revision: 1, quantity: 8 }],
    note: 'Review shortage',
  };
  await expect(dutyWrite(db, p, o, assigned, count)).rejects.toMatchObject({ status: 403 });
  await dutyWrite(db, p, o, cashier, count);
  await expect(dutyWrite(db, p, o, cashier, count)).rejects.toMatchObject({ status: 409 });
  await dutyWrite(db, p, o, cashier, { ...count, phase: 'closing' });
  expect(await dutyRead(db, p, manager, o)).toMatchObject({
    items: [{ onHand: 10 }],
    counts: [{ phase: 'closing', details: { lines: [{ variance: -2 }] } }, { phase: 'opening' }],
  });
  await dutyWrite(
    db,
    p,
    o,
    { ...supervisor, grants: [{ propertyId: p, outletId: o, tasks: ['stock.adjust'] }] },
    { ...adj, mode: 'reduce', request: randomUUID(), line: { id, quantity: 2, revision: 1 } },
  );
  expect(await dutyRead(db, p, manager, o)).toMatchObject({ items: [{ onHand: 8 }] });
});
it('restricts the vault to active Super Admins, filters secrets and checks revisions', async () => {
  const { actor, p } = await setup();
  const user = await actor('group_admin');
  await expect(credentials(db, p, await actor('property_admin'))).rejects.toMatchObject({
    status: 403,
  });
  vi.stubEnv('MFA_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  try {
    const data = {
      label: 'QA only',
      category: 'test',
      login: randomUUID(),
      secret: randomUUID(),
      notes: randomUUID(),
    };
    await credentials(db, p, user, { ...data, action: 'add' });
    const list = await credentials(db, p, user);
    for (const hidden of [data.login, data.secret, data.notes])
      expect(JSON.stringify(list)).not.toContain(hidden);
    const [{ id }] = await db.$queryRaw<
      { id: string }[]
    >`select id from project_credentials where property_id=${p}`;
    const reveal = { action: 'reveal', id, revision: 1 };
    expect(await credentials(db, p, user, reveal)).toMatchObject({ secret: data.secret });
    await credentials(db, p, user, {
      ...data,
      action: 'replace',
      id,
      revision: 1,
      secret: randomUUID(),
    });
    await expect(credentials(db, p, user, reveal)).rejects.toMatchObject({ status: 409 });
    await credentials(db, p, user, { action: 'delete', id, revision: 2 });
    expect(await credentials(db, p, user)).toMatchObject({ entries: [] });
  } finally {
    vi.unstubAllEnvs();
  }
});
it('counts drinks only at the supplying bar and records a single waste movement for an active employee', async () => {
  const { p, o, actor } = await setup();
  const manager = await actor('manager'),
    staff = await actor('cashier');
  const { id: bar } = await db.outlet.create({
    data: { propertyId: p, type: 'bar', nameI18n: { en: 'Inner Bar' } },
  });
  const [drink, food] = await Promise.all(
    ['TDH-RED-WATER', 'TDH-BLUE-RICE'].map((sku) =>
      db.menuItem.create({
        data: {
          propertyId: p,
          sku,
          baseNameI18n: { en: sku },
          baseDescI18n: {},
          dietaryTags: [],
          allergenTags: [],
          outletMenuItems: {
            create: [o, bar].map((outletId) => ({ outletId, priceMinor: 5000, currency: 'NGN' })),
          },
        },
      }),
    ),
  );
  const policy = { enabled: true, rules: [{ source: o, food: o, drinks: bar, autoPrint: false }] };
  await db.$executeRaw`insert into pos_options(property_id,area,settings,revision) values(${p},'routing',${JSON.stringify(policy)}::jsonb,1)`;
  for (const outlet of [bar, o])
    await dutyWrite(db, p, outlet, manager, {
      action: 'configure',
      enabled: true,
      revision: 0,
      menuScope: 'drinks',
    });
  const scoped = { ...staff, roles: [{ role: 'cashier', propertyId: p, outletId: o }] };
  expect(await stockOverview(db, p, scoped)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: o, assigned: true, suppliers: [bar] }),
      expect.objectContaining({ id: bar, assigned: false }),
    ]),
  );
  await expect(dutyRead(db, p, scoped, bar)).rejects.toMatchObject({ status: 403 });
  expect(await dutyRead(db, p, staff, o)).toMatchObject({
    items: [],
    site: { routes: { drinks: { name: 'Inner Bar', enabled: true } } },
  });
  expect(await dutyRead(db, p, staff, bar)).toMatchObject({
    items: [{ id: drink!.id, active: true }],
  });
  const add = {
    action: 'adjust' as const,
    mode: 'add' as const,
    line: { id: drink!.id, revision: 0, quantity: 7 },
    request: randomUUID(),
    reason: 'Opening balance',
  };
  await expect(dutyWrite(db, p, o, manager, add)).rejects.toMatchObject({ status: 409 });
  await expect(
    dutyWrite(db, p, bar, manager, { ...add, line: { ...add.line, id: food!.id } }),
  ).rejects.toMatchObject({ status: 409 });
  await dutyWrite(db, p, bar, manager, add);
  expect((await stockOverview(db, p, scoped)).find((s) => s.id === bar)?.items).toMatchObject([
    { sku: 'TDH-RED-WATER', onHand: 7, reserved: 0 },
  ]);
  await expect(dutyWrite(db, p, bar, scoped, add)).rejects.toMatchObject({ status: 403 });
  const shift = await db.staffShift.create({
    data: {
      propertyId: p,
      userId: staff.id,
      role: 'cashier',
      origin: 'staff_login',
      createdBy: staff.id,
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 600000),
    },
  });
  const loss = {
    action: 'destroy' as const,
    shift: shift.id,
    line: { id: drink!.id, revision: 1, quantity: 2 },
    reason: 'Broken bottles',
    request: randomUUID(),
    deduct: true,
    routingRevision: 1,
  };
  await expect(dutyWrite(db, p, bar, staff, loss)).rejects.toMatchObject({ status: 403 });
  await expect(
    dutyWrite(db, p, bar, manager, { ...loss, shift: randomUUID() }),
  ).rejects.toMatchObject({ status: 403 });
  await dutyWrite(db, p, bar, manager, loss);
  await expect(dutyWrite(db, p, bar, manager, loss)).rejects.toMatchObject({ status: 409 });
  expect(await dutyRead(db, p, staff, bar)).toMatchObject({
    items: [{ id: drink!.id, onHand: 5 }],
    losses: [{ actor: 'manager', staff: 'cashier', quantity: 2, deducted: true }],
  });
  expect(
    await db.stockMovement.count({ where: { propertyId: p, kind: 'waste', quantity: -2 } }),
  ).toBe(1);
  await db.$executeRaw`update pos_options set revision=2,settings=jsonb_set(settings,'{enabled}','false') where property_id=${p} and area='routing'`;
  expect(await dutyRead(db, p, staff, o)).toMatchObject({ items: [{ id: drink!.id }] });
  await expect(
    dutyWrite(db, p, bar, manager, {
      ...loss,
      request: randomUUID(),
      line: { ...loss.line, revision: 2 },
    }),
  ).rejects.toMatchObject({ status: 409 });
});

it('audits split drinks at the physical bar once, with food outside a drinks-only plan', async () => {
  const { inventoryPlan, supplyGapsFor } = await import('../foundation/inventory-onboarding.js');
  const { p, o, actor } = await setup();
  const manager = await actor('manager');
  const { id: bar } = await db.outlet.create({
    data: { propertyId: p, type: 'bar', nameI18n: { en: 'Bar' } },
  });
  for (const sku of ['TDH-RED-WATER', 'TDH-BLUE-RICE'])
    await db.menuItem.create({
      data: {
        propertyId: p,
        sku,
        baseNameI18n: { en: sku },
        baseDescI18n: {},
        dietaryTags: [],
        allergenTags: [],
        costPriceMinor: 0,
        outletMenuItems: { create: [o, bar].map((outletId) => ({ outletId, priceMinor: 5000 })) },
      },
    });
  const rules = [{ source: o, food: o, drinks: bar, autoPrint: false }];
  await db.$executeRaw`insert into pos_options(property_id,area,settings,revision) values(${p},'routing',${JSON.stringify({ enabled: true, rules })}::jsonb,1)`;
  const read = () => db.$transaction((tx) => inventoryPlan(tx, p));
  const original = await read();
  expect(supplyGapsFor(original)).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Bar', reason: 'Counting disabled' })]),
  );
  expect(original.requirements).toHaveLength(1);
  expect(original.requirements[0]).toMatchObject({
    site: bar,
    origins: [o],
    locations: ['shared'],
    issues: expect.arrayContaining(['Missing cost', 'Stock drawn elsewhere', 'Tracking off']),
  });
  expect(original.routes.filter((r) => r.section === 'food').every((r) => !r.required)).toBe(true);
  await dutyWrite(db, p, bar, manager, {
    action: 'configure',
    enabled: true,
    revision: 0,
    menuScope: 'drinks',
  });
  const id = original.requirements[0]!.id;
  await db.menuItem.update({ where: { id }, data: { costPriceMinor: 1234, stockTracked: true } });
  await db.outletMenuItem.updateMany({
    where: { menuItemId: id, outletId: bar },
    data: { supplyLocation: bar },
  });
  await db.stockBalance.create({
    data: { propertyId: p, menuItemId: id, locationKey: bar, onHand: 5 },
  });
  const counted = await read();
  expect(counted.requirements).toHaveLength(1);
  expect(counted.requirements[0]).toMatchObject({
    origins: expect.arrayContaining([o, bar]),
    locations: [bar],
    card: { qty: 5 },
    issues: expect.arrayContaining(['Unsigned opening', 'No reorder rule']),
  });
  expect(counted.requirements[0]!.issues).not.toContain('Missing cost');
  await db.outletMenuItem.updateMany({
    where: { menuItemId: id, outletId: bar },
    data: { isAvailable: false },
  });
  expect(
    supplyGapsFor(await read()).some((g) => g.reason.includes('Unavailable at supplier')),
  ).toBe(true);
  await db.$executeRaw`update pos_options set settings='{"enabled":false,"rules":[]}'::jsonb where property_id=${p} and area='routing'`;
  expect((await read()).requirements).toHaveLength(0);
  expect(await db.stockMovement.count({ where: { propertyId: p } })).toBe(0);
});
