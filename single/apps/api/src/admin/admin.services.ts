import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../auth/password.js';
import { createQrToken, hashQrToken } from '../session/qr-token.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

@Injectable()
export class AdminPropertyService {
  private readonly logger = new Logger(AdminPropertyService.name);
  constructor(private readonly prisma: PrismaClient) {}

  async list(user: StaffUserData) {
    const isGroupAdmin = user.roles.some((assignment) => assignment.role === 'group_admin');
    const propertyIds = [...new Set(user.roles.map((assignment) => assignment.propertyId))];
    return this.prisma.property.findMany({
      where: isGroupAdmin ? {} : { id: { in: propertyIds } },
      include: { outlets: true, _count: { select: { rooms: true, menuItems: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getById(id: string) {
    const property = await this.prisma.property.findUnique({
      where: { id },
      include: { outlets: true, rooms: true, firsProviderConfig: true },
    });
    if (!property)
      throw new NotFoundException({ error: { code: 'NOT_FOUND', message: 'Property not found' } });
    return property;
  }

  async create(data: {
    name: string;
    baseCurrency?: string;
    timeZone?: string;
    locale?: string;
    taxConfig?: any;
    serviceChargePolicy?: any;
    gratuityPolicy?: any;
    branding?: any;
  }) {
    return this.prisma.property.create({ data });
  }

  async update(id: string, data: Record<string, unknown>) {
    return this.prisma.property.update({ where: { id }, data });
  }
}

@Injectable()
export class AdminOutletService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(propertyId: string) {
    return this.prisma.outlet.findMany({
      where: { propertyId },
      include: { _count: { select: { outletMenuItems: true, tables: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: {
    propertyId: string;
    nameI18n: Record<string, string>;
    type: string;
    daypartConfig?: any;
    leadTimeMinutes?: number;
  }) {
    return this.prisma.outlet.create({ data: data as any });
  }

  async update(id: string, data: Record<string, unknown>) {
    return this.prisma.outlet.update({ where: { id }, data });
  }
}

@Injectable()
export class AdminMenuItemService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(propertyId: string) {
    return this.prisma.menuItem.findMany({
      where: { propertyId },
      include: { translations: true, modifierGroups: { include: { options: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: {
    propertyId: string;
    sku: string;
    baseNameI18n: Record<string, string>;
    baseDescI18n: Record<string, string>;
    allergenTags: string[];
    dietaryTags: string[];
    imageUrl?: string;
    costPriceMinor?: number;
  }) {
    return this.prisma.menuItem.create({ data: data as any });
  }

  async update(id: string, data: Record<string, unknown>) {
    return this.prisma.menuItem.update({ where: { id }, data });
  }

  async addTranslation(
    menuItemId: string,
    data: {
      language: string;
      name: string;
      description?: string;
      allergenDisclosure?: string;
      reviewedBy?: string;
    },
  ) {
    return this.prisma.menuItemTranslation.create({
      data: {
        menuItemId,
        language: data.language,
        name: data.name,
        description: data.description,
        allergenDisclosure: data.allergenDisclosure,
        reviewedBy: data.reviewedBy,
        reviewedAt: data.reviewedBy ? new Date() : undefined,
        status: data.reviewedBy ? 'approved' : 'pending',
      },
    });
  }

  async addModifierGroup(
    menuItemId: string,
    data: {
      nameI18n: Record<string, string>;
      type: string;
      min?: number;
      max?: number;
      options: {
        nameI18n: Record<string, string>;
        priceDeltaMinor: number;
        allergenTags?: string[];
      }[];
    },
  ) {
    return this.prisma.modifierGroup.create({
      data: {
        menuItemId,
        nameI18n: data.nameI18n as any,
        type: data.type,
        min: data.min ?? 0,
        max: data.max,
        options: {
          create: data.options.map((opt) => ({
            nameI18n: opt.nameI18n as any,
            priceDeltaMinor: opt.priceDeltaMinor,
            allergenTags: opt.allergenTags ?? [],
          })),
        },
      },
      include: { options: true },
    });
  }
}

@Injectable()
export class AdminOutletMenuService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(outletId: string) {
    return this.prisma.outletMenuItem.findMany({
      where: { outletId },
      include: { menuItem: true, availability86s: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async bind(data: {
    outletId: string;
    menuItemId: string;
    priceMinor: number;
    currency?: string;
    availabilityWindows?: any;
    sortOrder?: number;
    featured?: boolean;
  }) {
    return this.prisma.outletMenuItem.create({
      data: {
        outletId: data.outletId,
        menuItemId: data.menuItemId,
        priceMinor: data.priceMinor,
        currency: data.currency ?? 'NGN',
        availabilityWindows: data.availabilityWindows,
        sortOrder: data.sortOrder ?? 0,
        featured: data.featured ?? false,
      },
    });
  }

  async update(id: string, data: Record<string, unknown>) {
    return this.prisma.outletMenuItem.update({ where: { id }, data });
  }

  async remove(id: string) {
    return this.prisma.outletMenuItem.delete({ where: { id } });
  }
}

@Injectable()
export class AdminUserService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(user: StaffUserData) {
    const isGroupAdmin = user.roles.some((assignment) => assignment.role === 'group_admin');
    const propertyIds = [...new Set(user.roles.map((assignment) => assignment.propertyId))];
    return this.prisma.user.findMany({
      where: isGroupAdmin ? {} : { propertyId: { in: propertyIds } },
      select: {
        id: true,
        propertyId: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
        roleAssignments: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: { email: string; name: string; propertyId?: string; password: string }) {
    const passwordHash = await hashPassword(data.password);
    return this.prisma.user.create({
      data: {
        email: data.email,
        name: data.name,
        propertyId: data.propertyId,
        passwordHash,
      },
      select: {
        id: true,
        propertyId: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async assignRole(
    userId: string,
    data: {
      propertyId: string;
      role: string;
      outletId?: string;
      scope?: string;
    },
  ) {
    return this.prisma.roleAssignment.create({
      data: { userId, ...data },
    });
  }

  async removeRole(roleAssignmentId: string) {
    return this.prisma.roleAssignment.delete({ where: { id: roleAssignmentId } });
  }

  async getRoles(userId: string) {
    return this.prisma.roleAssignment.findMany({ where: { userId } });
  }
}

@Injectable()
export class AdminQrService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Generate QR tokens for rooms or tables in an outlet (FR-AC-005). */
  async generateBatch(outletId: string, type: 'room' | 'table') {
    if (type === 'room') {
      const outlet = await this.prisma.outlet.findUnique({
        where: { id: outletId },
        include: { property: { include: { rooms: true } } },
      });
      if (!outlet)
        throw new NotFoundException({ error: { code: 'NOT_FOUND', message: 'Outlet not found' } });

      const results = [];
      for (const room of outlet.property.rooms) {
        const token = createQrToken();
        await this.prisma.room.update({
          where: { id: room.id },
          data: { qrToken: hashQrToken(token) },
        });
        results.push({ roomId: room.id, number: room.number, qrToken: token });
      }
      return { type: 'room', generated: results.length, tokens: results };
    }

    // Tables
    const tables = await this.prisma.table.findMany({ where: { outletId } });
    const results = [];
    for (const table of tables) {
      const token = createQrToken();
      await this.prisma.table.update({
        where: { id: table.id },
        data: { qrToken: hashQrToken(token) },
      });
      results.push({ tableId: table.id, label: table.label, qrToken: token });
    }
    return { type: 'table', generated: results.length, tokens: results };
  }

  /** Rotate the outlet-level QR token (FR-AC-006). */
  async rotateOutletToken(outletId: string) {
    const newToken = createQrToken();
    await this.prisma.outlet.update({
      where: { id: outletId },
      data: { qrToken: hashQrToken(newToken) },
    });
    return { outletId, newToken };
  }
}

@Injectable()
export class AdminPrivacyService {
  constructor(private readonly prisma: PrismaClient) {}

  async exportDsar(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const auditLogs = await this.prisma.auditLog.findMany({
      where: { actorId: userId },
    });

    return {
      user,
      auditLogs,
    };
  }

  async eraseDsar(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Pseudonymise audit rows
    await this.prisma.auditLog.updateMany({
      where: { actorId: userId },
      data: { actorId: 'REDACTED', ip: 'REDACTED', userAgent: 'REDACTED' },
    });

    // Anonymize user info
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        name: 'Redacted User',
        email: `redacted-${userId}@hotelqr.invalid`,
        passwordHash: null,
      },
    });

    // Remove roles
    await this.prisma.roleAssignment.deleteMany({
      where: { userId },
    });

    return { success: true };
  }
}
