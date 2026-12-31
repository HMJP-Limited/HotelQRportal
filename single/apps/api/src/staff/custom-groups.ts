import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  GROUP_CATEGORIES,
  StaffRoleSchema,
  staffTaskKeys,
  type StaffTask,
} from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { assertGrantOwner } from './tasks.js';

const tasks = z
  .array(z.enum(staffTaskKeys as [StaffTask, ...StaffTask[]]))
  .max(staffTaskKeys.length);
export const groupEdit = z.strictObject({
  category: z.enum(GROUP_CATEGORIES).default('Others'),
  primaryRoles: z.array(StaffRoleSchema.exclude(['group_admin', 'director'])).default([]),
  id: z.uuid().nullable(),
  revision: z.int().nonnegative(),
  name: z.string().trim().min(2).max(70),
  enabled: z.boolean(),
  parent: z.uuid().nullable(),
  permissions: tasks,
  blocked: tasks,
  members: z.array(z.uuid()).max(1000),
  reason: z.string().trim().min(5).max(300),
});
type Group = Omit<z.infer<typeof groupEdit>, 'reason'> & { id: string };
type Member = {
  id: string;
  user: string;
  name: string;
  role: string;
  outlet: string | null;
  outletId: string | null;
};
export async function customGroups(
  tx: Prisma.TransactionClient,
  p: string,
  actor: StaffUserData,
  edit?: z.infer<typeof groupEdit>,
) {
  await assertGrantOwner(tx, actor, p);
  if (edit) await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${'staff-groups:' + p}))`;
  const groups = await tx.$queryRaw<Group[]>`
   SELECT g.category,g.primary_roles AS "primaryRoles",g.id,g.name,g.parent,g.revision,g.enabled,g.permissions,g.blocked,
   ARRAY(SELECT m.assignment_id FROM staff_group_members m JOIN role_assignments a ON a.id=m.assignment_id
     AND a."userId"=m.user_id AND m.role=a.role AND m.outlet_id IS NOT DISTINCT FROM a."outletId"
     WHERE m.group_id=g.id AND a."propertyId"=g.property_id ORDER BY m.assignment_id) members
   FROM staff_access_groups g WHERE g.property_id=${p} ORDER BY g.name`;
  const members = await tx.$queryRaw<Member[]>`
   SELECT a.id,u.id AS "user",u.name,a.role,a."outletId",o."nameI18n"->>'en' outlet
   FROM role_assignments a JOIN users u ON u.id=a."userId" AND u.status='active'
   LEFT JOIN outlets o ON o.id=a."outletId" AND o."propertyId"=a."propertyId" AND o.status='active'
   WHERE a."propertyId"=${p} AND coalesce(a.scope,'')<>'unassigned' AND u.id<>${actor.id} AND (a."outletId" IS NULL OR o.id IS NOT NULL)
   AND NOT EXISTS(SELECT FROM role_assignments r WHERE r."userId"=u.id AND r."propertyId"=${p} AND r.role IN ('director','group_admin'))
   ORDER BY u.name,a.role,a.id`;
  const eligible = new Set(members.map((m) => m.id));
  if (!edit)
    return {
      groups: groups.map((g) => ({ ...g, members: g.members.filter((m) => eligible.has(m)) })),
      members,
    };
  const id = edit.id ?? randomUUID(),
    prior = groups.find((g) => g.id === id);
  if (
    (edit.id && !prior) ||
    (prior?.revision ?? 0) !== edit.revision ||
    edit.members.some((m) => !eligible.has(m))
  )
    throw new ConflictException(
      'Group or staff assignment changed. Refresh and check the members.',
    );
  if (
    edit.primaryRoles.length &&
    members.some(
      (m) => edit.members.includes(m.id) && !edit.primaryRoles.some((role) => role === m.role),
    )
  )
    throw new BadRequestException(
      'Remove incompatible assignments or include their primary roles.',
    );
  const chain = new Set([id]);
  let parent = edit.parent;
  while (parent) {
    const g = groups.find((x) => x.id === parent);
    if (!g || chain.has(parent) || chain.size >= 12)
      throw new BadRequestException('Choose a valid parent without a circular hierarchy.');
    chain.add(parent);
    parent = g.parent;
  }
  if (
    groups.some((g) => g.id !== id && g.name.toLowerCase() === edit.name.toLowerCase()) ||
    edit.permissions.some((k) => edit.blocked.includes(k)) ||
    [edit.primaryRoles, edit.members, edit.permissions, edit.blocked].some(
      (a) => new Set<string>(a).size !== a.length,
    )
  )
    throw new BadRequestException(
      'Use a unique group name and one setting per permission or member.',
    );
  if (prior) {
    await tx.$executeRaw`UPDATE staff_access_groups SET category=${edit.category},primary_roles=${edit.primaryRoles}::text[],name=${edit.name},enabled=${edit.enabled},parent=${edit.parent},
     permissions=${edit.permissions}::text[],blocked=${edit.blocked}::text[],revision=revision+1 WHERE property_id=${p} AND id=${id}`;
    await tx.$executeRaw`DELETE FROM staff_group_members WHERE group_id=${id}`;
  } else
    await tx.$executeRaw`INSERT INTO staff_access_groups(category,primary_roles,id,property_id,name,parent,enabled,permissions,blocked)
     VALUES(${edit.category},${edit.primaryRoles}::text[],${id},${p},${edit.name},${edit.parent},${edit.enabled},${edit.permissions}::text[],${edit.blocked}::text[])`;
  for (const m of members.filter((a) => edit.members.includes(a.id))) {
    await tx.$executeRaw`INSERT INTO staff_group_members(group_id,assignment_id,user_id,role,outlet_id)
     VALUES (${id},${m.id},${m.user},${m.role},${m.outletId})`;
  }
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: actor.id,
      actorType: 'staff',
      targetId: id,
      targetType: 'staff_group',
      action: prior ? 'staff.group.updated' : 'staff.group.created',
      reason: edit.reason,
      before: prior,
      after: { ...edit, id, revision: edit.revision + 1 },
    },
  });
  return { id, revision: edit.revision + 1 };
}
