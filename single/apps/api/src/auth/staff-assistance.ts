import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { sessionDeadline } from './staff-timeouts.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const key = () => randomBytes(32).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
type Grant = {
  id: string;
  property_id: string;
  admin_id: string;
  staff_id: string;
  admin_version: number;
  staff_version: number;
  family: string;
  expires: Date;
};
function deny(): never {
  throw new ForbiddenException('Staff assistance is unavailable for this account.');
}
async function identities(
  db: Prisma.TransactionClient,
  propertyId: string,
  actor: string,
  target: string,
) {
  const get = (id: string) =>
    db.user.findFirst({ where: { id, status: 'active' }, include: { roleAssignments: true } });
  const admin = await get(actor),
    staff = await get(target);
  if (
    !admin ||
    !staff ||
    actor === target ||
    staff.propertyId !== propertyId ||
    !admin.roleAssignments.some(
      (r) => r.propertyId === propertyId && r.role === 'group_admin' && !r.outletId,
    ) ||
    staff.roleAssignments.some((r) => r.role === 'group_admin') ||
    !staff.roleAssignments.some((r) => r.propertyId === propertyId)
  )
    deny();
  return { admin, staff };
}
async function log(db: Prisma.TransactionClient, g: Grant, event: string, reason?: string) {
  await db.auditLog.create({
    data: {
      propertyId: g.property_id,
      actorId: g.admin_id,
      actorType: 'staff',
      action: 'assistance.' + event,
      targetType: 'staff',
      targetId: g.staff_id,
      reason,
      after: { session: g.id, expires: g.expires.toISOString(), readOnly: true },
    },
  });
}
export async function beginAssistance(
  db: PrismaClient,
  actor: StaffUserData,
  property: string,
  target: string,
  reason: string,
) {
  if (
    actor.lockedStation ||
    !actor.familyId ||
    !actor.roles.some((r) => r.role === 'group_admin' && !r.outletId && r.propertyId === property)
  )
    deny();
  const family = actor.familyId,
    code = key(),
    id = randomUUID();
  return db.$transaction(async (tx) => {
    await sessionDeadline(tx, actor.id, family);
    const { admin, staff } = await identities(tx, property, actor.id, target);
    await tx.$executeRaw`DELETE FROM staff_assistance WHERE expires<=now() OR admin_id=${actor.id}`;
    const [g] = await tx.$queryRaw<
      Grant[]
    >`INSERT INTO staff_assistance(id,property_id,admin_id,staff_id,admin_version,staff_version,family,digest,expires)
   VALUES(${id},${property},${actor.id},${target},${admin.authVersion},${staff.authVersion},${family},${hash(code)},now()+interval '45 seconds') RETURNING *`;
    await log(tx, g!, 'requested', reason);
    return { code };
  });
}

async function resolve(db: Prisma.TransactionClient, g?: Grant) {
  if (!g) throw new UnauthorizedException('Assistance has expired.');
  const { admin, staff } = await identities(db, g.property_id, g.admin_id, g.staff_id);
  if (admin.authVersion !== g.admin_version || staff.authVersion !== g.staff_version) deny();
  await sessionDeadline(db, admin.id, g.family);
  return {
    admin: admin.name,
    expires: g.expires,
    user: {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      propertyId: g.property_id,
      roles: staff.roleAssignments
        .filter((r) => r.propertyId === g.property_id)
        .map(({ propertyId, outletId, role }) => ({
          propertyId,
          outletId: outletId ?? undefined,
          role,
        })),
    },
  };
}
export async function claimAssistance(db: PrismaClient, code: string) {
  const token = 'assist_' + key();
  return db.$transaction(async (tx) => {
    const [g] = await tx.$queryRaw<
      Grant[]
    >`UPDATE staff_assistance SET claimed=true,digest=${hash(token)},expires=now()+interval '10 minutes' WHERE digest=${hash(code)} AND NOT claimed AND expires>now() RETURNING *`;
    const data = await resolve(tx, g);
    await log(tx, g!, 'started');
    return { ...data, token };
  });
}
// Use the registered Fastify route, never a user-controlled URL prefix.
const views = new Set(
  [
    'outlets',
    'hotel-information/:propertyId',
    'outlet/:id/waiter-board',
    'outlet/:id/kds',
    'outlet/:id/kitchens',
    'outlet/:id/ready-queue',
    'assisted-orders/outlets',
    'assisted-orders/outlets/:id',
    'assisted-orders/history/:propertyId',
    'assisted-orders/stats/:propertyId',
    'assisted-orders/all/:propertyId',
    'outlets/:outletId/manual-payments',
    'outlets/:outletId/manual-payments/method',
    'outlets/:outletId/till',
    'outlets/:outletId/checks',
    'pos-operations/:property/tickets',
    'breakfast/:propertyId',
    'breakfast/:propertyId/access',
    'mobile/inbox/incoming/:propertyId',
    'mobile/inbox/incoming/:propertyId/:orderId',
  ].map((v) => '/api/v1/staff/' + v),
);
export async function assistanceActor(
  db: PrismaClient,
  token: string,
  method: string,
  route: string,
) {
  if (method !== 'GET' || !views.has(route))
    throw new ForbiddenException('Read-only staff assistance. This action is unavailable.');
  const [g] = await db.$queryRaw<
    Grant[]
  >`SELECT * FROM staff_assistance WHERE digest=${hash(token)} AND claimed AND expires>now()`;
  return (await resolve(db, g)).user;
}
export async function endAssistance(db: PrismaClient, token: string) {
  return db.$transaction(async (tx) => {
    const [g] = await tx.$queryRaw<
      Grant[]
    >`DELETE FROM staff_assistance WHERE digest=${hash(token)} AND claimed RETURNING *`;
    if (g) await log(tx, g, 'ended');
    return { ended: true };
  });
}
