import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { staffTaskKeys, staffAssignment, hotelManagerTasks } from '@hotelqr/contracts';
import { it, expect } from 'vitest';
import { myTasks } from '../staff/tasks.js';

it('reloads every task on expiry, inherited membership, blocks, removal and role replacement', async () => {
  const db = new PrismaClient();
  const rollback = new Error('fixture rollback');
  try {
    await expect(
      db.$transaction(async (tx) => {
        const propertyId = randomUUID(),
          id = randomUUID(),
          assignment = randomUUID(),
          parent = randomUUID(),
          child = randomUUID();
        const actor = {
          id,
          name: 'Task fixture',
          email: id + '@example.invalid',
          propertyId,
          roles: [{ role: 'runner', propertyId }],
        };
        await tx.property.create({ data: { id: propertyId, name: 'Task fixture' } });
        await tx.user.create({
          data: {
            id,
            propertyId,
            name: actor.name,
            email: actor.email,
            roleAssignments: {
              create: { id: assignment, propertyId, scope: 'property', role: 'runner' },
            },
          },
        });
        const effective = async () => (await myTasks(tx, actor)).flatMap((g) => g.tasks).sort();
        const all = [...staffTaskKeys].sort();
        expect(await effective()).toEqual([]);
        await tx.$executeRaw`insert into staff_page_grants(assignment_id,property_id,user_id,role,tasks) values(${assignment},${propertyId},${id},'runner',${all}::text[])`;
        expect(await effective()).toEqual(all);
        const expired = Object.fromEntries(all.map((k) => [k, '2000-01-01T00:00:00Z']));
        await tx.$executeRaw`update staff_page_grants set task_expiry=${JSON.stringify(expired)}::jsonb where assignment_id=${assignment}`;
        expect(await effective()).toEqual([]);
        await tx.$executeRaw`insert into staff_access_groups(id,property_id,name,parent,enabled,permissions,blocked) values
 (${parent},${propertyId},'Parent',null,true,${all}::text[],'{}'),(${child},${propertyId},'Child',${parent},true,'{}','{}')`;
        await tx.$executeRaw`insert into staff_group_members(group_id,assignment_id,user_id,role) values(${child},${assignment},${id},'runner')`;
        expect(await effective()).toEqual(all);
        await tx.$executeRaw`update staff_access_groups set blocked=permissions where id=${parent}`;
        expect(await effective()).toEqual([]);
        await tx.$executeRaw`update staff_access_groups set blocked='{}' where id=${parent}`;
        expect(await effective()).toEqual(all);
        await tx.$executeRaw`delete from staff_group_members where group_id=${child}`;
        expect(await effective()).toEqual([]);
        await tx.$executeRaw`update staff_page_grants set task_expiry='{}' where assignment_id=${assignment}`;
        expect(await effective()).toEqual(all);
        await tx.roleAssignment.update({ where: { id: assignment }, data: { role: 'waiter' } });
        actor.roles[0]!.role = 'waiter';
        expect(await effective()).toEqual([]);
        await tx.roleAssignment.update({ where: { id: assignment }, data: { role: 'manager' } });
        actor.roles[0] = staffAssignment({ role: 'manager', propertyId });
        expect(await effective()).toEqual([...hotelManagerTasks].sort());
        const extra = staffTaskKeys.find((k) => !hotelManagerTasks.some((t) => t === k))!;
        await tx.$executeRaw`update staff_page_grants set role='manager',tasks=array[${extra}]::text[] where assignment_id=${assignment}`;
        expect(await effective()).toEqual([...hotelManagerTasks, extra].sort());
        await tx.roleAssignment.update({
          where: { id: assignment },
          data: { scope: 'unassigned' },
        });
        expect(await effective()).toEqual([]);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await db.$disconnect();
  }
});
