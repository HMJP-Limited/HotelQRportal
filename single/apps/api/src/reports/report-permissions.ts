import { myTasks } from '../staff/tasks.js';
function shared(actor: StaffUserData, id: string, pack: string) {
  const key = ['finance', 'payments'].includes(pack)
    ? 'reports.finance'
    : ['operations', 'products'].includes(pack)
      ? 'reports.operations'
      : undefined;
  return (
    !!key &&
    !!actor.grants?.some((g) => g.propertyId === id && !g.outletId && g.tasks.includes(key))
  );
}
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient, type ReportRun, type ReportRecipient } from '@prisma/client';
import type { ReportPack } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
@Injectable()
export class ReportPermissions {
  constructor(private readonly db: PrismaClient) {}
  async actor(userId: string): Promise<StaffUserData> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        propertyId: true,
        roleAssignments: { select: { role: true, propertyId: true, outletId: true } },
      },
    });
    if (!user || user.status !== 'active')
      throw new ForbiddenException('Report account is inactive');
    const actor = {
      ...user,
      roles: user.roleAssignments.map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
    };
    return { ...actor, grants: await myTasks(this.db, actor) };
  }
  async ownerProperties(actor: StaffUserData) {
    const owners = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!owners.length) throw new ForbiddenException('Only hotel owners can manage reports');
    return [...(await resolveStaffTenantScope(this.db, owners)).propertyIds];
  }
  async owner(actor: StaffUserData, propertyId: string) {
    if (!(await this.ownerProperties(actor)).includes(propertyId))
      throw new NotFoundException('Report property not found');
  }
  async ownerFor(actor: StaffUserData, propertyId: string) {
    try {
      await this.owner(actor, propertyId);
      return true;
    } catch {
      return false;
    }
  }
  rolePacks(actor: StaffUserData, propertyId: string): ReportPack[] {
    if (actor.roles.some((r) => r.role === 'group_admin' && !r.outletId))
      return [
        'management',
        'operations',
        'finance',
        'payments',
        'products',
        'access',
        'reliability',
      ];
    if (actor.roles.some((r) => r.propertyId === propertyId && r.role === 'property_admin'))
      return ['operations', 'finance', 'payments', 'products'];
    const packs: ReportPack[] = [];
    if (
      actor.roles.some((r) => r.propertyId === propertyId && r.role === 'manager') ||
      shared(actor, propertyId, 'operations')
    )
      packs.push('operations', 'products');
    if (shared(actor, propertyId, 'finance')) packs.push('finance', 'payments');
    return packs;
  }
  async recipientScope(
    actor: StaffUserData,
    recipient: Pick<ReportRecipient, 'propertyId' | 'packs' | 'outletIds' | 'revokedAt'>,
    pack: string,
    outletIds: string[],
  ) {
    if (
      recipient.revokedAt ||
      !recipient.packs.includes(pack) ||
      !this.rolePacks(actor, recipient.propertyId).includes(pack as ReportPack)
    )
      throw new ForbiddenException('Report permission has been revoked');
    if (await this.ownerFor(actor, recipient.propertyId)) return;
    const roles = actor.roles.filter(
      (r) =>
        r.propertyId === recipient.propertyId && ['manager', 'property_admin'].includes(r.role),
    );
    const fullRole = roles.some((r) => !r.outletId) || shared(actor, recipient.propertyId, pack);
    const roleOutlets = roles.flatMap((r) => (r.outletId ? [r.outletId] : []));
    if (!outletIds.length) {
      if (recipient.outletIds.length || !fullRole)
        throw new ForbiddenException('Property-wide report access is not granted');
    } else if (
      outletIds.some(
        (id) =>
          (recipient.outletIds.length && !recipient.outletIds.includes(id)) ||
          (!fullRole && !roleOutlets.includes(id)),
      )
    )
      throw new ForbiddenException('Report outlet scope is not granted');
  }
  async view(
    actor: StaffUserData,
    run: Pick<ReportRun, 'propertyId' | 'pack' | 'outletIds' | 'ownerId'>,
  ) {
    if (await this.ownerFor(actor, run.propertyId)) return;
    const recipient = await this.db.reportRecipient.findUnique({
      where: { propertyId_userId: { propertyId: run.propertyId, userId: actor.id } },
    });
    if (!recipient) throw new ForbiddenException('Report access has not been granted');
    await this.recipientScope(actor, recipient, run.pack, run.outletIds);
  }
  async outlets(propertyId: string, ids: string[]) {
    if (
      ids.length &&
      (await this.db.outlet.count({ where: { propertyId, id: { in: ids } } })) !== ids.length
    )
      throw new NotFoundException('Report outlet not found');
  }
}
