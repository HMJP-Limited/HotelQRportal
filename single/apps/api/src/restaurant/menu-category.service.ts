import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { CreateMenuCategory, UpdateMenuCategory } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

@Injectable()
export class MenuCategoryService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async list(propertyId: string, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, propertyId, [
      'manager',
      'property_admin',
      'group_admin',
    ]);
    return this.prisma.menuCategory.findMany({
      where: { propertyId },
      include: { _count: { select: { items: true, children: true } } },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
  }

  async create(input: CreateMenuCategory, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, input.propertyId, ['property_admin', 'group_admin']);
    await this.assertParent(input.propertyId, input.parentId ?? null);
    try {
      const category = await this.prisma.menuCategory.create({
        data: {
          ...input,
          code: input.code.toLowerCase(),
          parentId: input.parentId ?? null,
          descriptionI18n: input.descriptionI18n ?? undefined,
        },
      });
      await this.audit.log({
        actorId: actor.id,
        actorType: 'staff',
        propertyId: input.propertyId,
        action: 'menu_category.created',
        targetType: 'menu_category',
        targetId: category.id,
        after: category,
      });
      return category;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Category code already exists');
      throw error;
    }
  }

  async update(id: string, input: UpdateMenuCategory, actor: StaffUserData) {
    const existing = await this.requireCategory(id);
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    if (input.parentId === id) throw new BadRequestException('A category cannot contain itself');
    if (input.parentId !== undefined) {
      await this.assertParent(existing.propertyId, input.parentId ?? null);
      await this.assertNoCycle(id, input.parentId ?? null);
    }
    if (input.isActive === false) {
      const activeChildren = await this.prisma.menuCategory.count({
        where: { parentId: id, isActive: true },
      });
      if (activeChildren) {
        throw new ConflictException('Deactivate or move child categories first');
      }
    }
    try {
      const updated = await this.prisma.menuCategory.update({
        where: { id },
        data: {
          ...input,
          ...(input.code ? { code: input.code.toLowerCase() } : {}),
          descriptionI18n: input.descriptionI18n === null ? undefined : input.descriptionI18n,
        },
      });
      await this.audit.log({
        actorId: actor.id,
        actorType: 'staff',
        propertyId: existing.propertyId,
        action: 'menu_category.updated',
        targetType: 'menu_category',
        targetId: id,
        before: existing,
        after: updated,
      });
      return updated;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Category code already exists');
      throw error;
    }
  }

  private async assertParent(propertyId: string, parentId: string | null) {
    if (!parentId) return;
    const parent = await this.prisma.menuCategory.findUnique({ where: { id: parentId } });
    if (!parent || parent.propertyId !== propertyId || !parent.isActive) {
      throw new BadRequestException('Parent category must be active and belong to the property');
    }
  }

  private async assertNoCycle(categoryId: string, parentId: string | null) {
    let cursor = parentId;
    const visited = new Set<string>();
    while (cursor) {
      if (cursor === categoryId)
        throw new BadRequestException('Category hierarchy contains a cycle');
      if (visited.has(cursor))
        throw new BadRequestException('Category hierarchy is already invalid');
      visited.add(cursor);
      const parent = await this.prisma.menuCategory.findUnique({
        where: { id: cursor },
        select: { parentId: true },
      });
      cursor = parent?.parentId ?? null;
    }
  }

  private async requireCategory(id: string) {
    const category = await this.prisma.menuCategory.findUnique({ where: { id } });
    if (!category) throw new NotFoundException('Menu category not found');
    return category;
  }

  private async assertPropertyAccess(actor: StaffUserData, propertyId: string, roles: string[]) {
    if (actor.roles.some((role) => role.propertyId === propertyId && roles.includes(role.role)))
      return;
    const anchors = actor.roles
      .filter((role) => role.role === 'group_admin')
      .map((role) => role.propertyId);
    if (!roles.includes('group_admin') || !anchors.length) {
      throw new ForbiddenException('Category is outside the assigned property scope');
    }
    const properties = await this.prisma.property.findMany({
      where: { id: { in: [...anchors, propertyId] } },
      select: { id: true, groupId: true },
    });
    const target = properties.find((property) => property.id === propertyId);
    if (
      !target?.groupId ||
      !properties.some(
        (property) => anchors.includes(property.id) && property.groupId === target.groupId,
      )
    ) {
      throw new ForbiddenException('Category is outside the assigned property scope');
    }
  }
}
