import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  hotelManagerTasks,
  STAFF_TASKS,
  staffTaskKeys,
  propertyTask,
  tasksForPath,
  type StaffGrant,
  type StaffTask,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { z } from 'zod';

type DB = Prisma.TransactionClient;
export const taskMetadata = 'hotelqr.staff.task';
export interface TaskRule {
  tasks: StaffTask[];
  // Only these services already filter reads/actions by the actor's assignments.
  serviceScope?: 'waiter' | 'accountant' | 'manager';
}
export const AllowTask = (...tasks: StaffTask[]) =>
  SetMetadata(taskMetadata, { tasks } satisfies TaskRule);
export const ScopedTask = (
  serviceScope: NonNullable<TaskRule['serviceScope']>,
  ...tasks: StaffTask[]
) => SetMetadata(taskMetadata, { serviceScope, tasks } satisfies TaskRule);

export async function myTasks(db: DB, user: StaffUserData): Promise<StaffGrant[]> {
  if (user.lockedStation || !user.roles.length) return [];
  const rows = await db.$queryRaw<(StaffGrant & { role: string })[]>`
    SELECT a."propertyId",a."outletId",CASE WHEN a.role='manager' THEN 'hotel_manager' ELSE a.role END AS role,coalesce(g.tasks,ARRAY[]::text[]) AS tasks FROM role_assignments a
    LEFT JOIN staff_effective_grants g ON a.id=g.assignment_id AND a.role=g.role AND a."userId"=g.user_id
     AND a."propertyId"=g.property_id AND a."outletId" IS NOT DISTINCT FROM g.outlet_id
    WHERE a."userId"=${user.id} AND coalesce(a.scope,'')<>'unassigned'
    AND (cardinality(g.tasks)>0 OR (a.role IN ('hotel_manager','manager') AND a."outletId" IS NULL))
    AND (a."outletId" IS NULL OR EXISTS(SELECT 1 FROM outlets o WHERE o.id=a."outletId" AND o."propertyId"=a."propertyId" AND o.status='active'))`;
  return rows.flatMap(({ propertyId, outletId, role, tasks }) =>
    user.roles.some(
      (r) =>
        r.role === role &&
        r.propertyId === propertyId &&
        (r.outletId ?? null) === (outletId ?? null),
    )
      ? [
          {
            propertyId,
            outletId,
            tasks: [
              ...new Set([
                ...(role === 'hotel_manager' && !outletId ? hotelManagerTasks : []),
                ...tasks,
              ]),
            ].filter((k) => Object.hasOwn(STAFF_TASKS, k) && (!outletId || !propertyTask(k))),
          },
        ]
      : [],
  );
}

export async function assertGrantOwner(db: DB, actor: StaffUserData, propertyId: string) {
  if (
    actor.lockedStation ||
    !actor.roles.some((r) => r.propertyId === propertyId && r.role === 'group_admin' && !r.outletId)
  )
    throw new ForbiddenException();
  const owner = await db.roleAssignment.findFirst({
    where: {
      propertyId,
      userId: actor.id,
      role: 'group_admin',
      outletId: null,
      OR: [{ scope: null }, { scope: { not: 'unassigned' } }],
      user: { status: 'active' },
    },
    select: { id: true },
  });
  if (!owner) throw new ForbiddenException();
}

const task = z.enum(staffTaskKeys as [StaffTask, ...StaffTask[]]);
export const taskEdit = z.strictObject({
  path: z.string().max(90),
  assignmentId: z.string().uuid(),
  role: z.string().min(1).max(60),
  outletId: z.string().uuid().nullable(),
  userId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  tasks: z.array(task).max(20),
  expiresAt: z.iso.datetime().nullable().optional(),
  reason: z.string().trim().min(4).max(300),
});
export type TaskEdit = z.infer<typeof taskEdit>;
export async function saveTasks(tx: DB, actor: StaffUserData, propertyId: string, edit: TaskEdit) {
  const choices = tasksForPath(edit.path);
  if (
    !choices.length ||
    edit.tasks.some((k) => !choices.includes(k) || (edit.outletId && propertyTask(k)))
  )
    throw new BadRequestException('Choose a task for this page and assignment.');
  await assertGrantOwner(tx, actor, propertyId);
  if (actor.id === edit.userId || ['group_admin', 'director'].includes(edit.role))
    throw new ForbiddenException('Choose another staff member.');
  const [current] = await tx.$queryRaw<{ id: string }[]>`
   SELECT a.id FROM role_assignments a JOIN users u ON a."userId"=u.id
   WHERE a.id=${edit.assignmentId} AND a."propertyId"=${propertyId} AND a."userId"=${edit.userId}
    AND coalesce(a.scope,'')<>'unassigned' AND a.role=${edit.role} AND a."outletId" IS NOT DISTINCT FROM ${edit.outletId} AND u.status='active'
    AND NOT EXISTS(SELECT 1 FROM role_assignments o WHERE o."userId"=u.id AND o.role in ('group_admin','director') AND o."propertyId"=${propertyId})
    AND (a."outletId" IS NULL OR EXISTS(SELECT 1 FROM outlets l WHERE l.id=a."outletId" AND l."propertyId"=${propertyId} AND l.status='active'))
   FOR UPDATE OF a`;
  if (!current) throw new ConflictException('The staff assignment changed. Reopen access.');
  if (edit.tasks.includes('orders.take')) {
    const [blocked] = await tx.$queryRaw<
      unknown[]
    >`select 1 from users u where u.id=${edit.userId} and
     (coalesce(u."jobTitle",'') ~* '\\msupervisor\\M' or exists(select from role_assignments a where a."userId"=u.id and a."propertyId"=${propertyId} and a.role in ('hotel_manager','ceo','supervisor','manager','director','property_admin','accountant','group_admin') and coalesce(a.scope,'')<>'unassigned'))`;
    if (blocked)
      throw new BadRequestException('Oversight duties prevent order entry at this property.');
  }
  const [saved] = await tx.$queryRaw<
    { revision: number; tasks: StaffTask[]; valid: boolean; expiry: Record<string, string> }[]
  >`
    SELECT revision,tasks,task_expiry expiry,(property_id=${propertyId} AND outlet_id IS NOT DISTINCT FROM ${edit.outletId}
      AND role=${edit.role} AND user_id=${edit.userId}) AS valid FROM staff_page_grants WHERE assignment_id=${current.id}`;
  if ((saved?.revision ?? 0) !== edit.revision)
    throw new ConflictException('Access changed. Reopen this panel before saving.');
  const previous = saved?.valid ? saved.tasks : [];
  const next = staffTaskKeys.filter((k) =>
    choices.includes(k) ? edit.tasks.includes(k) : previous.includes(k),
  );
  const prior = saved?.valid ? saved.expiry : {};
  if (edit.expiresAt && Date.parse(edit.expiresAt) <= Date.now())
    throw new BadRequestException('Choose a future expiry.');
  const expiry: Record<string, string> = {};
  for (const task of next) {
    const end =
      choices.includes(task) && edit.expiresAt !== undefined ? edit.expiresAt : prior[task];
    if (end) expiry[task] = end;
  }
  if (
    JSON.stringify(previous) === JSON.stringify(next) &&
    next.every((t) => prior[t] === expiry[t])
  )
    throw new BadRequestException('No changes to save.');
  const payload = JSON.stringify(next);
  await tx.$executeRaw`INSERT INTO staff_page_grants (assignment_id,property_id,outlet_id,user_id,role,tasks,task_expiry)
    VALUES (${current.id},${propertyId},${edit.outletId},${edit.userId},${edit.role}, ARRAY(SELECT jsonb_array_elements_text(${payload}::jsonb)),${JSON.stringify(expiry)}::jsonb)
    ON CONFLICT (assignment_id) DO UPDATE SET tasks=EXCLUDED.tasks,task_expiry=EXCLUDED.task_expiry,revision=staff_page_grants.revision+1,updated_at=now(),
      property_id=EXCLUDED.property_id,outlet_id=EXCLUDED.outlet_id,role=EXCLUDED.role,user_id=EXCLUDED.user_id`;
  await tx.auditLog.create({
    data: {
      action: 'staff.page_access.changed',
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      targetId: edit.userId,
      targetType: 'user',
      reason: edit.reason,
      before: { expiry: prior, tasks: previous, revision: edit.revision },
      after: {
        expiry,
        tasks: next,
        path: edit.path,
        assignmentId: edit.assignmentId,
        outletId: edit.outletId,
        role: edit.role,
        revision: edit.revision + 1,
      },
    },
  });
  return { revision: edit.revision + 1 };
}
