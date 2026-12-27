import { assertGrantOwner } from './tasks.js';
import { BadRequestException } from '@nestjs/common';
import { STAFF_ACCESS_GROUPS, tasksForPath, type StaffTask } from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { breakfastRoleRights } from '../order/breakfast-access.js';
import { getPolicy } from '../order/breakfast-policy.js';

// Names are only returned for the owner’s task editor. Never return raw overrides.
export async function staffPageAccess(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  propertyId: string,
  view = 'standard',
  path = '',
) {
  await assertGrantOwner(db, actor, propertyId);
  if (!['standard', 'breakfast', 'receipts', 'inventory', 'sku'].includes(view))
    throw new BadRequestException('Unknown page type.');
  const rows = await db.roleAssignment.findMany({
    where: { propertyId, user: { status: 'active' } },
    select: { userId: true, role: true, outletId: true },
  });
  const breakfast = view === 'breakfast' || view === 'receipts';
  const policy = breakfast ? await getPolicy(db, propertyId) : undefined;
  const exceptions = breakfast
    ? await db.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM breakfast_permissions WHERE "propertyId"=${propertyId} AND overrides <> '{}'::jsonb`
    : [];
  const granted =
    view === 'sku' || view === 'inventory'
      ? await db.$queryRaw<{ userId: string }[]>`
    SELECT grant_row.key AS "userId" FROM sku_options s CROSS JOIN LATERAL jsonb_each_text(s.settings->'grants') AS grant_row
    WHERE s.property_id=${propertyId} AND (grant_row.value='inventory' OR (${view}='sku' AND grant_row.value='registrar'))`
      : [];
  const special = new Set([...exceptions, ...granted].map((x) => x.userId));
  const groups = STAFF_ACCESS_GROUPS.map(({ role }) => {
    const assigned = rows.filter((r) => r.role === role && (role !== 'group_admin' || !r.outletId));
    const members = new Set(assigned.map((x) => x.userId));
    const full = new Set(assigned.filter((x) => !x.outletId).map((x) => x.userId));
    const rights = policy
      ? breakfastRoleRights(policy.settings, [{ role, propertyId }], []).rights
      : undefined;
    return {
      role,
      members: members.size,
      propertyWide: full.size,
      exceptions: [...members].filter((id) => special.has(id)).length,
      ...(rights
        ? {
            rights:
              view === 'receipts'
                ? { view: rights.view && (rights.financial || rights.payment) }
                : rights,
          }
        : {}),
    };
  });
  const choices = tasksForPath(path);
  const assignments = choices.length
    ? await db.$queryRaw<
        {
          id: string;
          name: string;
          role: string;
          userId: string;
          outletId: string | null;
          outlet: string | null;
          revision: number;
          tasks: StaffTask[];
          expiry: Record<string, string>;
        }[]
      >`
    SELECT a.id,u.name,a.role,a."userId",a."outletId",o."nameI18n"->>'en' AS outlet,COALESCE(g.revision,0) AS revision,coalesce(g.task_expiry,'{}'::jsonb) expiry,
     CASE WHEN g.property_id=a."propertyId" AND g.user_id=u.id AND g.role=a.role AND g.outlet_id IS NOT DISTINCT FROM a."outletId" THEN ARRAY(SELECT t FROM unnest(g.tasks)t WHERE NOT(g.task_expiry ? t) OR (g.task_expiry->>t)::timestamptz>statement_timestamp()) ELSE '{}'::text[] END AS tasks
    FROM role_assignments a JOIN users u ON u.id=a."userId" LEFT JOIN outlets o ON o.id=a."outletId" AND o."propertyId"=a."propertyId"
     LEFT JOIN staff_page_grants g ON g.assignment_id=a.id
    WHERE a."propertyId"=${propertyId} AND u.status='active' AND coalesce(a.scope,'')<>'unassigned' AND u.id<>${actor.id} AND (a."outletId" IS NULL OR o.status='active')
    AND NOT EXISTS(SELECT 1 FROM role_assignments b WHERE b."userId"=u.id AND b.role in ('group_admin','director') AND b."propertyId"=a."propertyId")
    ORDER BY u.name,a.role,outlet,a.id`
    : [];
  return {
    propertyId,
    view,
    groups,
    assignments: assignments.map((a) => ({
      ...a,
      tasks: a.tasks.filter((k) => choices.includes(k)),
    })),
  };
}
