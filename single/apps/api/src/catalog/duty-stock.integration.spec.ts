import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect, afterAll, vi } from 'vitest';
import { dutyRead, dutyWrite } from './duty-stock.js';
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
it('restricts the vault to active hotel owners, filters secrets and checks revisions', async () => {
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
