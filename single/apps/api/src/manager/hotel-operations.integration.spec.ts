import { dutyBoard } from './duty-board.js';
import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { HotelOperations } from './hotel-operations.js';
import { stockAlerts } from '../catalog/stock-alerts.js';
const db = new PrismaClient();
it('separates general manager reads, assigned tasks, financial approval and verified completion', async () => {
  const p = randomUUID(),
    o = randomUUID(),
    id = randomUUID(),
    api = new HotelOperations(db);
  await db.property.create({ data: { id: p, name: 'Ops QA' } });
  await db.outlet.create({
    data: { id: o, propertyId: p, type: 'bar', nameI18n: { en: 'Pool Bar' } },
  });
  async function person(role: string, outletId?: string) {
    const a = { propertyId: p, role, outletId };
    const user = await db.user.create({
      data: {
        propertyId: p,
        name: role,
        email: randomUUID() + '@example.invalid',
        roleAssignments: { create: a },
      },
      include: { roleAssignments: true },
    });
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      propertyId: p,
      roles: [a],
      assignment: user.roleAssignments[0]!.id,
    };
  }
  const gm = await person('hotel_manager'),
    worker = await person('waiter', o),
    owner = await person('group_admin'),
    other = await person('hotel_manager', o),
    lead = await person('supervisor');
  const x = await api.read(p, gm);
  const keeper = await person('stock_keeper', o);
  expect((await api.read(p, keeper)).duty?.areas).toEqual(['Locations', 'Availability']);
  expect((await api.read(p, lead)).duty?.areas).toContain('Coverage');
  expect((await api.read(p, worker)).duty).toBeUndefined();
  const sample = await dutyBoard(
    db,
    p,
    keeper.roles,
    [
      {
        propertyId: p,
        outletId: o,
        tasks: ['duty.lots', 'duty.counts', 'duty.transfers', 'duty.bills'],
      },
    ],
    false,
    new Date(0),
    new Date(),
    new Date(),
    '2026-01-01',
  );
  expect(sample?.areas).toContain('Variance');
  expect(
    (
      await dutyBoard(
        db,
        p,
        keeper.roles,
        [],
        true,
        new Date(0),
        new Date(),
        new Date(),
        '2026-01-01',
      )
    )?.rows,
  ).toEqual([]);
  expect(x.sales?.totals.sales).toBe(0);
  expect(x.rooms).toEqual([]);
  expect(x.rights).not.toContain('decide');
  await expect(api.read(randomUUID(), gm)).rejects.toThrow();
  expect((await api.read(p, other)).rights).toEqual([]);
  await db.$executeRaw`insert into staff_page_grants (assignment_id,user_id,property_id,role,tasks) values (${lead.assignment},${lead.id},${p},'supervisor',array['ops.decide','ops.breakfast'])`;
  const limited = await api.read(p, lead);
  expect(limited.breakfast).toEqual([]);
  expect(limited.sales).toBeUndefined();
  const job = {
    action: 'Open',
    subject: 'Check water',
    source: 'test',
    category: 'Stock',
    assignee: worker.id,
    backup: null,
    amount: 5000,
    due: new Date(Date.now() + 3600000).toISOString(),
    note: 'Review count',
    id,
  };
  await expect(api.act(p, other, job)).rejects.toThrow();
  await api.act(p, gm, job);
  await expect(api.act(p, gm, { ...job, id: randomUUID() })).rejects.toThrow();
  expect((await api.read(p, other)).queue).toEqual([]);
  expect((await api.read(p, worker)).queue).toHaveLength(1);
  const act = (action: string, revision: number) => ({
    action,
    id,
    revision,
    note: 'Checked evidence',
  });
  await expect(api.act(p, gm, act('Approve', 1))).rejects.toThrow();
  await expect(api.act(p, lead, act('Approve', 1))).rejects.toThrow();
  await api.act(p, owner, {
    action: 'Limit',
    category: 'Stock',
    maximum: 5000,
    note: 'Approved ceiling',
  });
  await api.act(p, lead, act('Approve', 1));
  await expect(
    api.act(p, gm, { ...act('Assign', 2), assignee: lead.id, backup: null, due: job.due }),
  ).rejects.toThrow();
  expect((await api.read(p, worker)).trend).toBeUndefined();
  expect((await api.read(p, worker)).movement).toBeUndefined();
  await expect(api.act(p, worker, act('Accept', 1))).rejects.toThrow();
  await api.act(p, worker, act('Accept', 2));
  await api.act(p, worker, act('Complete', 3));
  await expect(api.act(p, worker, act('Verify', 4))).rejects.toThrow();
  await api.act(p, gm, act('Verify', 4));
  expect((await api.read(p, gm)).queue).toMatchObject([{ state: 'Verified', revision: 5 }]);
  expect((await api.read(p, gm)).trend).toMatchObject([
    { category: 'Stock', opened: 1, returned: 0, verified: 1 },
  ]);
  const item = await db.menuItem.create({
    data: {
      propertyId: p,
      sku: 'TDH-RED-' + randomUUID(),
      baseNameI18n: { en: 'Water' },
      baseDescI18n: {},
      stockTracked: false,
    },
  });
  const balance = await db.stockBalance.create({
    data: { propertyId: p, menuItemId: item.id, locationKey: o, onHand: 4, reserved: 1 },
  });
  expect(await stockAlerts(db, p, owner)).toEqual([]);
  await db.$executeRaw`insert into outlet_stock_controls(property_id,outlet_id,enabled,menu_scope) values(${p},${o},true,'drinks')`;
  expect(await stockAlerts(db, p, owner)).toMatchObject([{ available: 3 }]);
  await db.stockMovement.create({
    data: {
      propertyId: p,
      balanceId: balance.id,
      kind: 'transfer_in',
      quantity: 3,
      reason: 'test',
      eventKey: randomUUID(),
    },
  });
  expect((await api.read(p, gm, 'day')).movement).toMatchObject([{ product: 'Water', units: 3 }]);
  await db.stockBalance.updateMany({ where: { propertyId: p }, data: { onHand: 12 } });
  expect(await stockAlerts(db, p, owner)).toEqual([]);
  expect((await db.menuItem.findUniqueOrThrow({ where: { id: item.id } })).stockTracked).toBe(
    false,
  );
  const outside = await db.outlet.create({
    data: { propertyId: p, type: 'bar', nameI18n: { en: 'Not in scope' } },
  });
  await db.stockBalance.create({
    data: { propertyId: p, menuItemId: item.id, locationKey: outside.id, onHand: 9999 },
  });
  const visible = await api.read(p, keeper);
  expect(
    visible.duty?.rows.some((r) => r.area === 'Availability' && r.detail.includes('11 ')),
  ).toBe(true);
  expect(JSON.stringify(visible)).not.toContain('Not in scope');
  await db.$executeRaw`insert into staff_page_grants (assignment_id,user_id,property_id,outlet_id,role,tasks) values (${keeper.assignment},${keeper.id},${p},${o},'stock_keeper',array['duty.counts','duty.transfers'])`;
  await db.staffShift.create({
    data: {
      userId: keeper.id,
      propertyId: p,
      outletId: o,
      role: 'stock_keeper',
      origin: 'staff_login',
      createdBy: owner.id,
      startsAt: new Date(Date.now() - 300000),
      endsAt: new Date(Date.now() + 300000),
    },
  });
  const counts = await api.read(p, keeper);
  expect(counts.duty?.rows).toContainEqual(
    expect.objectContaining({ area: 'Counts', ref: 'opening', urgent: true }),
  );
  expect(counts.duty?.areas).toContain('Deliveries');
  await db.$executeRaw`delete from staff_page_grants where assignment_id=${keeper.assignment}`;
  expect((await api.read(p, keeper)).duty?.areas).not.toContain('Counts');
  const shift = await db.staffShift.create({
    data: {
      propertyId: p,
      userId: lead.id,
      role: 'supervisor',
      createdBy: lead.id,
      origin: 'staff_login',
      startsAt: new Date(Date.now() - 100000),
      endsAt: new Date(Date.now() + 3600000),
    },
  });
  const round = {
    kind: 'round',
    id: randomUUID(),
    shift: shift.id,
    phase: 'Start',
    check: 'Safety',
    note: 'Exit blocked',
    result: 'Fail',
  };
  await expect(api.rounds(p, worker)).rejects.toThrow();
  await expect(api.record(p, lead, round)).rejects.toThrow();
  const failed = { ...round, owner: gm.id, due: new Date(Date.now() + 600000).toISOString() };
  await expect(api.record(p, lead, failed)).resolves.toMatchObject({ id: round.id });
  await expect(api.record(p, lead, failed)).resolves.toMatchObject({ id: round.id });
  await expect(api.record(p, lead, { ...failed, id: randomUUID() })).rejects.toThrow();
  expect((await api.rounds(p, lead)).log).toHaveLength(1);
  await db.$executeRaw`insert into duty_stock_counts(property_id,outlet_id,shift_id,staff_id,phase,details) values(${p},${o},${shift.id},${lead.id},'opening','{"lines":[{"quantity":10,"expected":10,"name":"Water"}]}'::jsonb)`;
  const count = (await api.rounds(p, gm)).stock[0]!;
  const check = {
    kind: 'witness',
    id: randomUUID(),
    shift: shift.id,
    outlet: o,
    phase: 'opening',
    version: count.version,
    observed: [10],
    note: 'Counted on site',
  };
  await expect(api.record(p, lead, check)).rejects.toThrow();
  await expect(api.record(p, gm, { ...check, observed: [null] })).rejects.toThrow();
  await expect(api.record(p, gm, { ...check, version: 'a'.repeat(64) })).rejects.toThrow();
  await expect(api.record(p, gm, check)).resolves.toMatchObject({ id: check.id });
  await expect(api.record(p, gm, { ...check, id: randomUUID() })).rejects.toThrow();
  await db.$executeRaw`update duty_stock_counts set details='{"lines":[{"quantity":7,"expected":10,"name":"Water"}]}'::jsonb where shift_id=${shift.id}`;
  const updated = await api.rounds(p, gm);
  expect(updated.log).not.toContainEqual(expect.objectContaining({ reference: count.version }));
  await expect(api.record(p, gm, { ...check, id: randomUUID() })).rejects.toThrow();
  await expect(
    api.record(p, gm, {
      ...check,
      id: randomUUID(),
      version: updated.stock[0]!.version,
      observed: [7],
    }),
  ).rejects.toThrow();
  await expect(
    api.record(p, gm, {
      ...check,
      id: randomUUID(),
      version: updated.stock[0]!.version,
      observed: [null],
      owner: lead.id,
      due: failed.due,
    }),
  ).resolves.toMatchObject({ issue: expect.any(String) });
  await expect(api.reviewMatches(p, worker, 'missing')).rejects.toThrow();
  for (const invalid of [undefined, '', '  ', ['a', 'b'], { number: 'a' }, 'x'.repeat(73)]) {
    expect(() => api.reviewMatches(p, gm, invalid)).toThrow('Enter one order number');
  }
  await expect(api.reviewMatches(p, gm, 'missing')).resolves.toBeNull();
  await db.$disconnect();
});
