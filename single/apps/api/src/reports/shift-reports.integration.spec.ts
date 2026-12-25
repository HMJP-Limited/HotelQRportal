import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { TenantPrismaClient } from '../prisma/tenant-prisma-client.js';
import { shiftDigests, shiftHistory, configure, detail } from './shift-reports.js';
it('finalizes extended shifts an hour after the new end, respects staff visibility, verified addresses, preferences and retries', async () => {
  const db = new TenantPrismaClient();
  const propertyId = (await db.property.create({ data: { name: 'Shift report QA' } })).id;
  const now = new Date();
  const create = (role: string) =>
    db.user.create({
      data: {
        propertyId,
        email: randomUUID() + '@example.invalid',
        name: role,
        roleAssignments: { create: { role, propertyId } },
      },
    });
  try {
    const site=await db.outlet.create({
      data: { propertyId, nameI18n: { en: 'Outlet' }, type: 'restaurant' },
    });
    const admin = await create('property_admin'),
      accountant=await create('accountant'),
      user = await create('cashier'),
      manager = await create('manager'),
      other = await create('waiter'),
      director = await create('director'),
      testDirector = await create('director');
    await db.user.update({ where: { id: testDirector.id }, data: { isTestAccount: true } });
    const d = await db.staffShift.create({
      data: {
        propertyId,
        userId: user.id,
        origin: 'staff_login',
        role: 'cashier',
        createdBy: manager.id,
        startsAt: new Date(+now - 27 * 3600000),
        endsAt: new Date(+now - 30 * 60000),
      },
    });
    const mail = { send: vi.fn().mockResolvedValue({}) };
    await shiftDigests(db, mail, now);
    expect(mail.send).not.toHaveBeenCalled();
    expect((await shiftHistory(db, propertyId, other.id, {})).count).toBe(0);
    expect((await shiftHistory(db, propertyId, director.id, {})).count).toBe(1);
    const list = await shiftHistory(db, propertyId, accountant.id, {});
    expect(list.count).toBe(1);
    expect(list.settings).toBeUndefined();
    expect((await shiftHistory(db,propertyId,accountant.id,{outlet:site.id})).count).toBe(0);
    await expect(detail(db, propertyId, user.id, d.id)).rejects.toThrow('one hour');
    await expect(detail(db, propertyId, other.id, d.id)).rejects.toThrow();
    await db.reportEmailChannel.create({
      data: {
        propertyId,
        fromEmail: 'sender@example.invalid',
        enabled: true,
        testedAt: now,
        testedRevision: 1,
        revision: 1,
      },
    });
    for (const a of [user, manager, director, testDirector])
      await db.reportRecipient.create({
        data: {
          userId: a.id,
          propertyId,
          packs: [],
          createdBy: manager.id,
          verifiedEmail: a.email,
          emailEnabled: true,
          emailVerifiedAt: now,
        },
      });
    await configure(db, propertyId, admin.id, {
      revision: 0,
      recipients: [manager.id, director.id, testDirector.id],
      employee: true,
    });
    await db.$executeRaw`update shift_mail_policy set changed=now()-interval '2 hours' where property_id=${propertyId}`;
    await db.staffShift.update({ where: { id: d.id }, data: { endsAt: new Date(+now - 3700000) } });
    await shiftDigests(db, mail, now);
    await shiftDigests(db, mail, now);
    expect(mail.send.mock.calls.map((v) => v[1]).sort()).toEqual(
      [user.email, manager.email, director.email, testDirector.email].sort(),
    );
    expect((await detail(db, propertyId, user.id, d.id)).totals.sales).toBe(0);
    expect((await detail(db, propertyId, user.id, d.id)).deliveries).toHaveLength(0);
    expect((await detail(db, propertyId, director.id, d.id)).operator).toBe(user.name);
    expect((await detail(db,propertyId,accountant.id,d.id)).operator).toBe(user.name);
    await db.roleAssignment.updateMany({where:{propertyId,userId:accountant.id},data:{scope:'outlet',outletId:site.id}});
    expect((await shiftHistory(db,propertyId,accountant.id,{})).count).toBe(0);
    await expect(detail(db,propertyId,accountant.id,d.id)).rejects.toThrow();
  } finally {
    const where = { propertyId };
    await db.staffShift.deleteMany({ where });
    await db.reportRecipient.deleteMany({ where });
    await db.reportEmailChannel.deleteMany({ where });
    await db.roleAssignment.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.outlet.deleteMany({ where });
    await db.property.delete({ where: { id: propertyId } });
    await db.$disconnect();
  }
});
