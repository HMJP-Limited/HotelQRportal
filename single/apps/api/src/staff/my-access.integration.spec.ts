import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { it, expect } from 'vitest';
import { configureTransactions, reloadActor } from '../manager/transaction-policy.js';
import { personalAccess } from './my-access.js';

it('isolates personal access, scopes grants, and reflects restrictions and revocation', async () => {
  const db = new PrismaClient();
  const propertyId = randomUUID(),
    outletId = randomUUID(),
    id = randomUUID(),
    other = randomUUID();
  try {
    await db.property.create({
      data: { id: propertyId, name: 'Access test', timeZone: 'Africa/Lagos', baseCurrency: 'NGN' },
    });
    await db.outlet.createMany({
      data: [outletId, randomUUID()].map((site) => ({
        propertyId,
        id: site,
        type: 'restaurant',
        nameI18n: { en: site },
      })),
    });
    for (const user of [id, other])
      await db.user.create({
        data: {
          propertyId,
          id: user,
          name: user,
          email: user + '@example.invalid',
          roleAssignments: { create: { propertyId, role: 'waiter', outletId } },
        },
      });
    const { id: assignment } = await db.roleAssignment.findFirstOrThrow({ where: { userId: id } });
    await db.$executeRaw`insert into staff_page_grants(assignment_id,property_id,outlet_id,role,user_id,tasks)
      values(${assignment},${propertyId},${outletId},'waiter',${id},ARRAY['orders.read'])`;
    await db.$executeRaw`insert into breakfast_permissions("propertyId","userId",overrides,revision,"updatedBy") values(${propertyId},${id},'{"view":false}'::jsonb,1,${other})`;
    const rule = {
      enabled: true,
      review: true,
      limit: 20000,
      exceptions: [{ assignment, allow: true, review: true, limit: 12345 }],
    };
    await db.$transaction((tx) =>
      configureTransactions(tx, propertyId, other, { revision: 0, settings: { cancel: rule } }),
    );
    const actor = await reloadActor(db, id);
    const data = await personalAccess(db, actor);
    expect(data.id).toBe(id);
    expect(JSON.stringify(data)).not.toContain(other);
    expect(JSON.stringify(data)).not.toContain(assignment);
    const hotel = data.properties[0]!;
    expect(hotel.outlets.map((o) => o.id)).toEqual([outletId]);
    expect(hotel.entries.every((r) => r.outletId === outletId)).toBe(true);
    expect(hotel.entries).toContainEqual(
      expect.objectContaining({ area: 'Assigned tasks', additional: true }),
    );
    expect(hotel.entries).toContainEqual(
      expect.objectContaining({
        label: 'Cancel an order',
        additional: true,
        note: 'Requires approval · Limit NGN 123.45',
      }),
    );
    expect(hotel.entries.some((r) => r.area === 'Breakfast service')).toBe(false);
    const second = await personalAccess(db, await reloadActor(db, other));
    expect(second.properties[0]!.entries.some((r) => r.additional)).toBe(false);
    await db.$executeRaw`delete from staff_page_grants where assignment_id=${assignment}`;
    expect(
      (await personalAccess(db, actor)).properties[0]!.entries.some(
        (r) => r.area === 'Assigned tasks',
      ),
    ).toBe(false);
    await expect(personalAccess(db, { ...actor, lockedStation: 'bar' })).rejects.toThrow();
    await expect(
      personalAccess(db, { ...actor, roles: [...actor.roles, { role: 'director', propertyId }] }),
    ).rejects.toThrow();
  } finally {
    await db.$disconnect();
  }
}, 30000);
