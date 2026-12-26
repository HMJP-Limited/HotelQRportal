import { displayPolicy } from './display-policy.js';
import type { DeskPolicy } from '@hotelqr/contracts';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { StaffPortalThemeSchema, type StaffAppearance } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';

@Injectable()
export class StaffAppearanceService {
  constructor(private readonly prisma: PrismaClient) {}

  async currentPolicy(actor: StaffUserData, id: string) {
    const policy = await this.policy(actor, id);
    const person = actor.roles.some((r) => r.propertyId === id && r.role === 'manager')
      ? await this.prisma.user.findUnique({ where: { id: actor.id }, select: { jobTitle: true } })
      : null;
    return { policy, supervisor: /\bsupervisor\b/i.test(person?.jobTitle ?? '') };
  }

  policy(actor: StaffUserData, id: string, input?: DeskPolicy) {
    return displayPolicy(this.prisma, actor, id, input);
  }

  async read(actor: StaffUserData): Promise<StaffAppearance> {
    const scope = await resolveStaffTenantScope(this.prisma, actor.roles);
    if (!scope.propertyIds.size) throw new ForbiddenException('A hotel assignment is required');
    const property = await this.prisma.property.findFirst({
      where: { id: { in: [...scope.propertyIds] } },
      select: { staffPortalTheme: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!property) throw new ForbiddenException('A hotel assignment is required');
    return { theme: StaffPortalThemeSchema.parse(property.staffPortalTheme) };
  }

  async update(actor: StaffUserData, input: StaffAppearance): Promise<StaffAppearance> {
    // Check inside the service as well as at the HTTP boundary. Never promote
    // an outlet-scoped assignment or include the actor's ordinary staff roles.
    const owners = actor.roles.filter((role) => role.role === 'group_admin' && !role.outletId);
    if (!owners.length)
      throw new ForbiddenException('Only the hotel super admin can change the theme');
    const theme = StaffPortalThemeSchema.parse(input.theme);
    const scope = await resolveStaffTenantScope(this.prisma, owners);
    return this.prisma.$transaction(async (tx) => {
      const properties = await tx.property.findMany({
        where: { id: { in: [...scope.propertyIds] } },
        select: { id: true, staffPortalTheme: true },
      });
      if (!properties.length) throw new ForbiddenException('A hotel assignment is required');
      for (const property of properties) {
        if (property.staffPortalTheme === theme) continue;
        await tx.property.update({ where: { id: property.id }, data: { staffPortalTheme: theme } });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId: property.id,
            action: 'staff_portal.theme_changed',
            targetType: 'Property',
            targetId: property.id,
            before: { theme: property.staffPortalTheme },
            after: { theme },
          },
        });
      }
      return { theme };
    });
  }
}
