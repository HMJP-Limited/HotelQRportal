import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

type Tx = Prisma.TransactionClient;
export const actions = [
  'cancel',
  'void',
  'partial_void',
  'refund',
  'comp',
  'correction',
  'discount',
] as const;
type Action = (typeof actions)[number];
const leaders = ['group_admin', 'property_admin', 'manager'];
const defaults: Record<Action, string[]> = {
  cancel: [...leaders, 'kitchen'],
  void: leaders,
  partial_void: leaders,
  refund: leaders,
  comp: leaders,
  correction: [...leaders, 'cashier'],
  discount: leaders,
};
const limit = z.int().positive().max(2147483647).nullable();
const exception = z.strictObject({
  assignment: z.string().uuid(),
  allow: z.boolean(),
  review: z.boolean(),
  limit,
});
const rule = z.strictObject({
  enabled: z.boolean(),
  review: z.boolean(),
  limit,
  exceptions: z.array(exception).max(500),
});
const policy = z.partialRecord(z.enum(actions), rule);
export const transactionEdit = z.strictObject({
  revision: z.int().nonnegative(),
  settings: policy,
});
type Order = {
  id: string;
  outletId: string;
  propertyId: string;
  totalMinor: number;
  financialRevision: number;
};
async function read(tx: Tx, p: string) {
  const [r] = await tx.$queryRaw<
    { revision: number; settings: unknown }[]
  >`select revision,settings from transaction_policy where "propertyId"=${p}`;
  return { revision: r?.revision ?? 0, settings: policy.parse(r?.settings ?? {}) };
}
export async function configureTransactions(
  tx: Tx,
  p: string,
  actorId: string,
  edit?: z.infer<typeof transactionEdit>,
) {
  if (edit)
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${'transaction-policy:' + p}))`;
  const before = await read(tx, p);
  const assignments = await tx.roleAssignment.findMany({
    where: { propertyId: p, user: { status: 'active' } },
    select: { id: true, role: true, outletId: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } },
  });
  const outlets = (
    await tx.outlet.findMany({ where: { propertyId: p }, select: { id: true, nameI18n: true } })
  ).map((o) => ({ id: o.id, name: (o.nameI18n as Record<string, string>).en ?? o.id }));
  if (edit) {
    if (edit.revision !== before.revision)
      throw new ConflictException('Settings changed. Reload first.');
    for (const [action, r] of Object.entries(edit.settings)) {
      if (
        new Set(r.exceptions.map((x) => x.assignment)).size !== r.exceptions.length ||
        r.exceptions.some(
          (x) =>
            !assignments.some(
              (a) =>
                a.id === x.assignment &&
                (action !== 'correction' || !x.allow || defaults.correction.includes(a.role)),
            ),
        )
      )
        throw new BadRequestException('Check duplicate or inactive assignments and payment roles.');
    }
    const data = JSON.stringify(edit.settings);
    await tx.$executeRaw`INSERT INTO transaction_policy ("propertyId",revision,settings,"updatedBy") VALUES (${p},1,${data}::jsonb,${actorId}) ON CONFLICT ("propertyId") DO UPDATE SET revision=transaction_policy.revision+1,settings=excluded.settings,"updatedBy"=excluded."updatedBy","updatedAt"=now()`;
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId,
        actorType: 'staff',
        targetType: 'property',
        targetId: p,
        action: 'transaction.policy.updated',
        before,
        after: { settings: edit.settings, revision: edit.revision + 1 },
      },
    });
  }
  return { ...(edit ? await read(tx, p) : before), assignments, outlets, defaults };
}
export async function scopedRoles(tx: Tx, user: StaffUserData, p: string, o: string) {
  if (user.lockedStation) throw new ForbiddenException();
  const direct = user.roles.filter((r) => r.propertyId === p && (!r.outletId || r.outletId === o));
  const anchors = user.roles.filter(
    (r) => r.role === 'group_admin' && !r.outletId && r.propertyId !== p,
  );
  if (anchors.length) {
    const target = await tx.property.findUnique({ where: { id: p }, select: { groupId: true } });
    if (
      target?.groupId &&
      (await tx.property.count({
        where: { groupId: target.groupId, id: { in: anchors.map((r) => r.propertyId) } },
      }))
    )
      direct.push({ propertyId: p, role: 'group_admin' });
  }
  if (!direct.length) throw new ForbiddenException();
  return direct.map((r) => r.role);
}
export async function paidOperators(tx: Tx, id: string, propertyId: string) {
  const assignments = await tx.roleAssignment.findMany({
    where: {
      userId: id,
      propertyId,
      user: { status: 'active' },
      role: {
        in: ['accountant', 'manager', 'hotel_manager', 'director', 'property_admin', 'group_admin'],
      },
    },
    select: { scope: true, role: true, outletId: true, user: { select: { jobTitle: true } } },
  });
  return assignments.filter(
    (r) =>
      r.scope !== 'unassigned' &&
      !(
        ['manager', 'hotel_manager'].includes(r.role) &&
        /\bsupervisor\b/i.test(r.user.jobTitle ?? '')
      ),
  );
}
export async function rights(
  tx: Tx,
  user: StaffUserData,
  p: string,
  o: string,
  explain = false,
  paidOnly = false,
) {
  const roles = await scopedRoles(tx, user, p, o);
  // Only the full owner assignment can override local policy. Never promote a
  // delegated grant, a single-outlet assignment or a support session.
  const anchors = user.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
  const director =
    !!user.mfaAt &&
    !user.mcpGrantId &&
    roles.includes('director') &&
    roles.includes('property_admin') &&
    (await tx.roleAssignment.count({
      where: {
        userId: user.id,
        propertyId: p,
        role: 'director',
        scope: 'property',
        outletId: null,
        user: { status: 'active' },
      },
    })) > 0;
  const owner =
    director ||
    (!!user.mfaAt &&
      anchors.length > 0 &&
      (await resolveStaffTenantScope(tx, anchors)).propertyIds.has(p));
  const { settings } = await read(tx, p);
  const assigned = Object.values(settings).some((r) => r.exceptions.length)
    ? await tx.roleAssignment.findMany({
        where: {
          propertyId: p,
          userId: user.id,
          user: { status: 'active' },
          OR: [{ outletId: null }, { outletId: o }],
        },
        select: { id: true },
      })
    : [];
  const paidOperator =
    paidOnly && (await paidOperators(tx, user.id, p)).some((r) => !r.outletId || r.outletId === o);
  return actions.map((action) => {
    const rule = settings[action];
    const match = rule?.exceptions.filter((x) => assigned.some((a) => a.id === x.assignment)) ?? [];
    const allowed =
      rule?.enabled !== false &&
      !match.some((x) => !x.allow) &&
      ((paidOperator && (action === 'void' || action === 'refund')) ||
        match.length > 0 ||
        roles.some((r) => defaults[action].includes(r)));
    const cap = Math.min(rule?.limit ?? Infinity, ...match.map((x) => x.limit ?? Infinity));
    return {
      action,
      allowed: owner || allowed,
      ...(explain ? { personal: match.length > 0 } : {}),
      direct: roles.some((r) => leaders.includes(r)),
      review:
        action !== 'discount' &&
        !roles.some((r) => leaders.includes(r)) &&
        (!!rule?.review || match.some((x) => x.review)),
      limit: !owner && Number.isFinite(cap) ? cap : null,
      delivery:
        action === 'partial_void' &&
        roles.includes('runner') &&
        rule?.enabled !== false &&
        !match.some((x) => !x.allow),
    };
  });
}
export async function authorize(
  tx: Tx,
  user: StaffUserData,
  order: Order,
  action: Action,
  amount: number,
  delivery = false,
  paidOnly = false,
) {
  const r = (await rights(tx, user, order.propertyId, order.outletId, false, paidOnly)).find(
    (r) => r.action === action,
  );
  if (!r || (!r.allowed && !(delivery && r.delivery)))
    throw new ForbiddenException('Transaction privilege unavailable for this outlet.');
  if (!Number.isSafeInteger(amount) || amount < 0 || (r.limit !== null && amount > r.limit))
    throw new ForbiddenException('Transaction exceeds your limit.');
  return r;
}
export async function reloadActor(tx: Tx, id: string): Promise<StaffUserData> {
  const roles = await tx.roleAssignment.findMany({
    where: { userId: id, user: { status: 'active' } },
    select: { propertyId: true, outletId: true, role: true },
  });
  return {
    id,
    roles: roles.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
    propertyId: null,
    name: '',
    email: '',
  };
}
export type Decision = { id: string; reviewer: StaffUserData; reason: string; approve: boolean };
export type Review = {
  id: string;
  requestedBy: string;
  outletId: string;
  orderId: string;
  action: 'cancel' | 'correction' | 'partial_void' | 'void';
  revision: number;
  payload: Record<string, unknown>;
  amountMinor: number;
};
export async function decide(
  tx: Tx,
  d: Decision,
  order: Order,
  requester: string,
  action: string,
  payload: object,
) {
  const [row] = await tx.$queryRaw<
    Review[]
  >`select * from transaction_reviews where id=${d.id} and status='pending' and "orderId"=${order.id} and "requestedBy"=${requester} and action=${action} and payload=${JSON.stringify(payload)}::jsonb for update`;
  if (
    !row ||
    (d.approve &&
      (row.revision !== order.financialRevision || row.amountMinor !== order.totalMinor))
  )
    throw new ConflictException('Request changed. Refresh the queue.');
  const roles = await scopedRoles(tx, d.reviewer, order.propertyId, order.outletId);
  if (
    d.reviewer.id === requester ||
    !roles.some((r) => ['property_admin', 'group_admin'].includes(r))
  )
    throw new ForbiddenException('A different administrator must review.');
  const status = d.approve ? 'approved' : 'rejected';
  await tx.$executeRaw`update transaction_reviews set status=${status},"reviewerId"=${d.reviewer.id},decision=${d.reason},"decidedAt"=now() where id=${d.id}`;
  await tx.auditLog.create({
    data: {
      actorId: d.reviewer.id,
      propertyId: order.propertyId,
      actorType: 'staff',
      action: 'transaction.review.' + status,
      targetId: d.id,
      targetType: 'transaction_review',
      reason: d.reason,
      after: { orderId: order.id, requester, action },
    },
  });
}
export async function queue(
  tx: Tx,
  user: StaffUserData,
  order: Order,
  action: string,
  payload: object,
) {
  const id = randomUUID();
  if (
    !(await tx.$executeRaw`insert into transaction_reviews (id,"orderId","outletId","requestedBy",action,revision,payload,"amountMinor") values (${id},${order.id},${order.outletId},${user.id},${action},${order.financialRevision},${JSON.stringify(payload)}::jsonb,${order.totalMinor}) on conflict do nothing`)
  )
    throw new ConflictException('An administrator already has a request for this order.');
  await tx.auditLog.create({
    data: {
      actorId: user.id,
      propertyId: order.propertyId,
      actorType: 'staff',
      action: 'transaction.review.requested',
      targetId: id,
      targetType: 'transaction_review',
      after: { orderId: order.id, action },
    },
  });
  return { pending: true, reviewId: id };
}
