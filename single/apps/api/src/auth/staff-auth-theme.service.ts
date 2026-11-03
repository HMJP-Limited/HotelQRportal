import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import {
  StaffAuthThemeSchema,
  type StaffAuthAppearance,
  type StaffAuthTheme,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';

@Injectable()
export class StaffAuthThemeService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  private fallback(): StaffAuthTheme {
    const parsed = StaffAuthThemeSchema.safeParse(this.config.get('staff.authTheme'));
    return parsed.success ? parsed.data : 'aura';
  }

  async publicTheme(): Promise<StaffAuthTheme> {
    const propertyId =
      this.config.get<string>('staff.authPropertyId') ||
      this.config.get<string>('sso.defaultPropertyId');
    // An anonymous request in a shared deployment has no authenticated tenant.
    // Only an explicitly bound property or the single-hotel owner can anchor it.
    if (!propertyId && this.config.get<string>('deploymentMode') !== 'single')
      return this.fallback();
    const property = await this.prisma.property.findFirst({
      where: propertyId
        ? { id: propertyId, status: 'active' }
        : {
            status: 'active',
            roleAssignments: {
              some: { role: 'group_admin', outletId: null, user: { status: 'active' } },
            },
          },
      select: { staffAuthTheme: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return property?.staffAuthTheme
      ? StaffAuthThemeSchema.parse(property.staffAuthTheme)
      : this.fallback();
  }

  private async scope(actor: StaffUserData) {
    const owners = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!owners.length)
      throw new ForbiddenException('Only the hotel super admin can manage authentication themes');
    const scope = await resolveStaffTenantScope(this.prisma, owners);
    if (!scope.propertyIds.size) throw new ForbiddenException('A hotel assignment is required');
    return [...scope.propertyIds];
  }

  async read(actor: StaffUserData): Promise<StaffAuthAppearance> {
    const ids = await this.scope(actor);
    const property = await this.prisma.property.findFirst({
      where: { id: { in: ids } },
      select: { staffAuthTheme: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!property) throw new ForbiddenException('A hotel assignment is required');
    return {
      theme: property.staffAuthTheme
        ? StaffAuthThemeSchema.parse(property.staffAuthTheme)
        : this.fallback(),
    };
  }

  async update(actor: StaffUserData, input: StaffAuthAppearance): Promise<StaffAuthAppearance> {
    const ids = await this.scope(actor);
    const theme = StaffAuthThemeSchema.parse(input.theme);
    return this.prisma.$transaction(async (tx) => {
      const properties = await tx.property.findMany({
        where: { id: { in: ids } },
        select: { id: true, staffAuthTheme: true },
      });
      if (!properties.length) throw new ForbiddenException('A hotel assignment is required');
      for (const property of properties) {
        if (property.staffAuthTheme === theme) continue;
        await tx.property.update({ where: { id: property.id }, data: { staffAuthTheme: theme } });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorType: 'staff',
            propertyId: property.id,
            action: 'staff_auth.theme_changed',
            targetType: 'Property',
            targetId: property.id,
            before: { theme: property.staffAuthTheme ?? this.fallback() },
            after: { theme },
          },
        });
      }
      return { theme };
    });
  }
}
