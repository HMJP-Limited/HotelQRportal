import { terminalStatement, reviewTerminal } from '../payment/terminal-review.js';
import { accessHealth } from '../staff/access-health.js';
import { accessReview } from '../staff/access-review.js';
import { customGroups, type groupEdit } from '../staff/custom-groups.js';
import { credentials } from './credentials.js';
import { checkDirectorCombination } from '../auth/director-access.js';
import { saveTasks, type TaskEdit } from '../staff/tasks.js';
import {
  operations,
  simulateEntry,
  type Edit as OperationEdit,
  type simulate,
} from '../manager/pos-operations.js';
import { transactionEdit, configureTransactions } from '../manager/transaction-policy.js';
import { configure, policyEdit } from '../order/breakfast-policy.js';
import { breakfastAccess, permissionEdit } from '../order/breakfast-access.js';
import type { z as BreakfastZod } from 'zod';
import { phoneDirectory } from '../auth/staff-signin.js';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { gallery, galleryFields } from '../catalog/gallery.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { hashPassword } from '../auth/password.js';
import {
  createQrPublicRef,
  createQrToken,
  hashQrToken,
  signQrPublicRef,
} from '../session/qr-token.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import type {
  BindOutletMenuItem,
  AssignRole,
  CreateAdminUser,
  CreateMenuItem,
  CreateMenuItemTranslation,
  CreateMenuRecommendation,
  CreateModifierGroup,
  CreateOutlet,
  CreateProperty,
  CreatePromotion,
  CreateRoom,
  CreateTable,
  CurrencyDisplayInput,
  GenerateQrBatch,
  QrExportFormat,
  QrPaperSize,
  QrCard,
  UpdateMenuItem,
  UpdateOutlet,
  UpdateOutletMenuItem,
  UpdateProperty,
  UpdatePromotion,
  UpdateRoom,
  UpdateTable,
  UpdateAllergenPolicy,
  UpdateGuestExperience,
  GuestExperienceConfig,
} from '@hotelqr/contracts';
import { BrandingConfigSchema, GuestExperienceConfigSchema } from '@hotelqr/contracts';
import { buildQrPdf } from './qr-pdf.js';
import { AuditService } from '../audit/audit.service.js';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { streamQrArchive } from './qr-archive.js';
import { QrCardDesignSchema, QrExportFormatSchema, QrPaperSizeSchema } from '@hotelqr/contracts';
import { buildQrSvg, renderQrImage } from './qr-artwork.js';
import { resolveArtworkBrand } from './brand-artwork.js';
import { productAssignedToOutlet, syncProductOutlets } from '../catalog/catalog-inventory.js';

@Injectable()
export class AdminPropertyService {
  constructor(
    private readonly prisma: PrismaClient,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async list(user: StaffUserData) {
    const propertyIds = [
      ...new Set(
        user.roles
          .filter(
            (assignment) =>
              assignment.role === 'property_admin' || assignment.role === 'group_admin',
          )
          .map((assignment) => assignment.propertyId),
      ),
    ];
    const groupAdminPropertyIds = user.roles
      .filter((assignment) => assignment.role === 'group_admin')
      .map((assignment) => assignment.propertyId);
    const anchors = groupAdminPropertyIds.length
      ? await this.prisma.property.findMany({
          where: { id: { in: groupAdminPropertyIds } },
          select: { groupId: true },
        })
      : [];
    const groupIds = [
      ...new Set(anchors.flatMap((property) => (property.groupId ? [property.groupId] : []))),
    ];
    return this.prisma.property.findMany({
      where: {
        OR: [
          { id: { in: propertyIds } },
          ...(groupIds.length ? [{ groupId: { in: groupIds } }] : []),
        ],
      },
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

  async create(data: CreateProperty, actor?: StaffUserData) {
    if (actor) await this.assertGroupCreationScope(data.groupId, actor);
    const experience = data.branding?.guestExperience;
    if (
      experience &&
      (Object.keys(experience.outletOverrides).length || experience.default.featuredMenuItemId)
    ) {
      throw new BadRequestException(
        'Create the hotel, outlets and menu items before configuring their presentation references',
      );
    }
    const sibling = data.groupId
      ? await this.prisma.property.findFirst({
          where: { groupId: data.groupId },
          select: { staffPortalTheme: true, staffAuthTheme: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      : null;
    return this.prisma.property.create({
      data: {
        ...data,
        staffPortalTheme: sibling?.staffPortalTheme ?? 'slate_operations',
        staffAuthTheme: sibling?.staffAuthTheme ?? null,
      } as any,
    });
  }

  private async assertGroupCreationScope(groupId: string | undefined, actor: StaffUserData) {
    const anchors = actor.roles
      .filter((assignment) => assignment.role === 'group_admin')
      .map((assignment) => assignment.propertyId);
    const properties = await this.prisma.property.findMany({
      where: { id: { in: anchors } },
      select: { groupId: true },
    });
    const allowed = new Set(
      properties.flatMap((property) => (property.groupId ? [property.groupId] : [])),
    );
    if ((groupId && !allowed.has(groupId)) || (!groupId && allowed.size > 0)) {
      throw new ForbiddenException('A group admin can only create properties in their own group');
    }
  }

  async update(id: string, data: UpdateProperty, actorId?: string) {
    const before = await this.getById(id);
    if (data.branding) {
      const fields = {
        logo: 'logoUrl',
        logo_dark: 'logoDarkUrl',
        icon: 'iconUrl',
        favicon: 'faviconUrl',
        hero: 'heroImageUrl',
      } as const;
      const managed = await this.prisma.brandAsset.findMany({
        where: { propertyId: id },
        select: { kind: true },
      });
      const previous = before.branding as Record<string, unknown> | null;
      for (const asset of managed) {
        const field = fields[asset.kind as keyof typeof fields];
        if (field && field in data.branding && data.branding[field] !== previous?.[field])
          throw new BadRequestException(
            'Replace or remove uploaded brand assets from Brand Settings.',
          );
      }
    }
    if (data.baseCurrency && data.baseCurrency !== before.baseCurrency) {
      const orderCount = await this.prisma.order.count({ where: { propertyId: id } });
      if (orderCount > 0) {
        throw new BadRequestException(
          'Base currency cannot be changed after the property has accepted orders',
        );
      }
    }
    if (data.branding?.guestExperience)
      await this.validateExperienceReferences(id, data.branding.guestExperience);
    const update = data.branding
      ? {
          ...data,
          branding: { ...(before.branding as Record<string, unknown> | null), ...data.branding },
          brandRevision: { increment: 1 },
        }
      : data;
    const updated = data.branding
      ? await this.prisma.$transaction(async (tx) => {
          const changed = await tx.property.updateMany({
            where: { id, brandRevision: before.brandRevision },
            data: update as any,
          });
          if (changed.count !== 1)
            throw new ConflictException(
              'Brand settings changed. Reload before saving hotel settings.',
            );
          return tx.property.findUniqueOrThrow({ where: { id } });
        })
      : await this.prisma.property.update({ where: { id }, data: update as any });
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: id,
      action: 'admin.property.updated',
      targetType: 'property',
      targetId: id,
      before: {
        name: before.name,
        locale: before.locale,
        mobileCode: before.mobileCode,
        reservationUrl: before.reservationUrl,
        branding: before.branding,
      },
      after: {
        name: updated.name,
        locale: updated.locale,
        mobileCode: updated.mobileCode,
        reservationUrl: updated.reservationUrl,
        branding: updated.branding,
      },
    });
    return updated;
  }

  async updateGuestExperience(id: string, input: UpdateGuestExperience, actorId: string) {
    const before = await this.getById(id);
    if (
      input.expectedUpdatedAt &&
      new Date(input.expectedUpdatedAt).getTime() !== before.updatedAt.getTime()
    ) {
      throw new ConflictException(
        'The hotel settings changed. Reload them before saving your design.',
      );
    }
    if (input.outletId) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: input.outletId, propertyId: id },
        select: { id: true },
      });
      if (!outlet) throw new BadRequestException('The outlet must belong to this hotel');
    }
    const parsed = BrandingConfigSchema.safeParse(before.branding ?? {});
    if (!parsed.success)
      throw new BadRequestException('Correct the hotel branding before saving its guest design');
    const branding = parsed.data;
    const experience = GuestExperienceConfigSchema.parse(branding.guestExperience ?? {});
    const settings = input.settings;
    if (input.outletId) {
      if (settings) {
        const previous = experience.outletOverrides[input.outletId];
        experience.outletOverrides[input.outletId] = {
          ...settings,
          menuSwitcher: settings.menuSwitcher ?? previous?.menuSwitcher,
          defaultMenu: settings.defaultMenu ?? previous?.defaultMenu,
        };
      } else delete experience.outletOverrides[input.outletId];
    } else if (settings) {
      experience.default = {
        ...settings,
        menuSwitcher: settings.menuSwitcher ?? experience.default.menuSwitcher,
        defaultMenu: settings.defaultMenu ?? experience.default.defaultMenu,
      };
    }
    await this.validateExperienceReferences(id, experience);
    const updated = await this.prisma.property
      .update({
        where: { id, updatedAt: before.updatedAt },
        data: { branding: { ...branding, guestExperience: experience } },
      })
      .catch((error: unknown) => this.rethrowPresentationConflict(error));
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: id,
      action: 'admin.guest_experience.updated',
      targetType: 'property',
      targetId: id,
      before: { guestExperience: branding.guestExperience ?? null },
      after: { guestExperience: experience, outletId: input.outletId },
    });
    return updated;
  }

  private async validateExperienceReferences(
    propertyId: string,
    experience: GuestExperienceConfig,
  ) {
    // Parse again after adding an override so the persisted map also obeys its size limit.
    const checked = GuestExperienceConfigSchema.safeParse(experience);
    if (!checked.success) throw new BadRequestException(checked.error.flatten());
    const outletIds = Object.keys(experience.outletOverrides);
    if (outletIds.length) {
      const owned = await this.prisma.outlet.findMany({
        where: { propertyId, id: { in: outletIds } },
        select: { id: true },
      });
      if (owned.length !== outletIds.length)
        throw new BadRequestException(
          'Every design override must belong to an outlet in this hotel',
        );
    }
    const itemIds = [
      ...new Set(
        [experience.default, ...Object.values(experience.outletOverrides)].flatMap((settings) =>
          settings.featuredMenuItemId ? [settings.featuredMenuItemId] : [],
        ),
      ),
    ];
    if (itemIds.length) {
      const owned = await this.prisma.menuItem.findMany({
        where: { propertyId, id: { in: itemIds } },
        select: { id: true },
      });
      if (owned.length !== itemIds.length)
        throw new BadRequestException('Featured menu items must belong to this hotel');
    }
  }

  private rethrowPresentationConflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new ConflictException(
        'The hotel settings changed. Reload them before saving your design.',
      );
    }
    throw error;
  }

  async updateCurrencyDisplay(id: string, input: CurrencyDisplayInput, actorId: string) {
    const property = await this.getById(id);
    const baseRate = input.rates[property.baseCurrency as keyof typeof input.rates];
    if (baseRate !== undefined && Number(baseRate) !== 1) {
      throw new BadRequestException('The base-currency display rate must equal 1');
    }
    const rates = Object.fromEntries(
      Object.entries(input.rates).filter(([currency]) => currency !== property.baseCurrency),
    );
    const currencyDisplay = { rates, updatedAt: new Date().toISOString() };
    const updated = await this.prisma.property.update({
      where: { id },
      data: { currencyDisplay },
    });
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: id,
      action: 'admin.currency_display.updated',
      targetType: 'property',
      targetId: id,
      before: { baseCurrency: property.baseCurrency, currencyDisplay: property.currencyDisplay },
      after: { baseCurrency: property.baseCurrency, currencyDisplay },
    });
    return updated;
  }

  async updateAllergenPolicy(id: string, input: UpdateAllergenPolicy, actorId: string) {
    const property = await this.getById(id);
    const enabled = new Set<string>(input.tags);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { propertyId: id },
      select: {
        sku: true,
        allergenTags: true,
        modifierGroups: { select: { options: { select: { allergenTags: true } } } },
      },
    });
    const incompatible = menuItems.flatMap((item) => {
      const tags = [
        ...item.allergenTags,
        ...item.modifierGroups.flatMap((group) =>
          group.options.flatMap((option) => option.allergenTags),
        ),
      ];
      return tags.some((tag) => !enabled.has(tag)) ? [item.sku] : [];
    });
    if (incompatible.length) {
      throw new BadRequestException({
        error: {
          code: 'ALLERGEN_POLICY_IN_USE',
          message: `Remove allergens outside the new policy from: ${incompatible.slice(0, 10).join(', ')}`,
          details: { skus: incompatible },
        },
      });
    }
    const updated = await this.prisma.property.update({
      where: { id },
      data: {
        allergenStandard: input.standard,
        ...(input.enabled !== undefined ? { allergensEnabled: input.enabled } : {}),
        allergenTags: input.tags,
      },
    });
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: id,
      action: 'admin.allergen_policy.updated',
      targetType: 'property',
      targetId: id,
      before: {
        enabled: property.allergensEnabled,
        standard: property.allergenStandard,
        tags: property.allergenTags,
      },
      after: { enabled: updated.allergensEnabled, standard: input.standard, tags: input.tags },
    });
    return updated;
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

  async getById(id: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id },
      include: { property: true, tables: true },
    });
    if (!outlet) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Outlet not found' },
      });
    }
    return outlet;
  }

  async create(data: CreateOutlet) {
    const property = await this.prisma.property.findUnique({ where: { id: data.propertyId } });
    if (!property) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Property not found' },
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const outlet = await tx.outlet.create({ data: data as any });
      const products = await tx.menuItem.findMany({
        where: { propertyId: data.propertyId, catalogManaged: true, catalogOutletId: null },
      });
      for (const product of products)
        await syncProductOutlets(tx, product, { createMissing: true });
      return outlet;
    });
  }

  async update(id: string, data: UpdateOutlet) {
    const current = await this.getById(id);
    const min = data.minOrderAmount === undefined ? current.minOrderAmount : data.minOrderAmount;
    const max = data.maxOrderAmount === undefined ? current.maxOrderAmount : data.maxOrderAmount;
    if (min !== null && max !== null && min > max) {
      throw new BadRequestException({
        error: { code: 'INVALID_ORDER_LIMITS', message: 'Maximum order is below minimum' },
      });
    }
    return this.prisma.outlet.update({ where: { id }, data: data as any });
  }

  async deactivate(id: string) {
    await this.getById(id);
    return this.prisma.outlet.update({
      where: { id },
      data: { status: 'inactive', isAcceptingOrders: false },
    });
  }
}

@Injectable()
export class AdminLocationService {
  constructor(private readonly prisma: PrismaClient) {}

  listRooms(propertyId: string) {
    return this.prisma.room.findMany({ where: { propertyId }, orderBy: { number: 'asc' } });
  }

  async createRoom(data: CreateRoom) {
    const property = await this.prisma.property.findUnique({ where: { id: data.propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    return this.prisma.room.create({ data });
  }

  private changeRoom(id: string, data?: UpdateRoom) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<unknown[]>`select id from rooms where id=${id} for update`;
      if (!locked.length) throw new NotFoundException('Room not found');
      if (data) {
        const current = await tx.room.findUniqueOrThrow({ where: { id } });
        const unchanged = (['number', 'floor', 'wing', 'section'] as const).every(
          (k) => data[k] === undefined || data[k] === (current[k] ?? ''),
        );
        if (unchanged)
          return tx.room.update({
            where: { id },
            data: { directions: data.directions, mapUrl: data.mapUrl },
          });
      }
      const blocked = await tx.$queryRaw<
        unknown[]
      >`select 1 where exists(select from booking_inventory where room=${id})
        or exists(select from room_stays where "roomId"=${id} and "checkedOutAt" is null)
        or exists(select from hotel_bookings where room=${id} and (state='Confirmed' or (state='Held' and expires>now())))`;
      if (blocked.length)
        throw new ConflictException(
          'Review bookings and manage registered rooms in Booking & Room Management.',
        );
      if (data) return tx.room.update({ where: { id }, data });
      if (await tx.guestSession.count({ where: { roomId: id } }))
        throw new ConflictException({
          error: {
            code: 'ROOM_IN_USE',
            message: 'Room has guest-session history and cannot be deleted',
          },
        });
      return tx.room.delete({ where: { id } });
    });
  }

  async updateRoom(id: string, data: UpdateRoom) {
    return this.changeRoom(id, data);
  }
  async removeRoom(id: string) {
    return this.changeRoom(id);
  }

  listTables(outletId: string) {
    return this.prisma.table.findMany({ where: { outletId }, orderBy: { label: 'asc' } });
  }

  async createTable(data: CreateTable) {
    const outlet = await this.prisma.outlet.findUnique({ where: { id: data.outletId } });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return this.prisma.table.create({ data });
  }

  async updateTable(id: string, data: UpdateTable) {
    const table = await this.prisma.table.findUnique({ where: { id } });
    if (!table) throw new NotFoundException('Table not found');
    return this.prisma.table.update({ where: { id }, data });
  }

  async removeTable(id: string) {
    const sessions = await this.prisma.guestSession.count({ where: { tableId: id } });
    if (sessions > 0) {
      throw new ConflictException({
        error: {
          code: 'TABLE_IN_USE',
          message: 'Table has guest-session history and cannot be deleted',
        },
      });
    }
    return this.prisma.table.delete({ where: { id } });
  }
}

@Injectable()
export class AdminMenuItemService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(propertyId: string) {
    return this.prisma.menuItem.findMany({
      where: { propertyId },
      include: {
        category: true,
        stockBalances: true,
        outletMenuItems: true,
        translations: true,
        modifierGroups: { include: { options: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getById(id: string) {
    const item = await this.prisma.menuItem.findUnique({
      where: { id },
      include: {
        translations: { orderBy: [{ language: 'asc' }, { version: 'desc' }] },
        category: true,
        modifierGroups: { include: { options: true } },
        outletMenuItems: true,
        stockBalances: true,
      },
    });
    if (!item) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Menu item not found' },
      });
    }
    return item;
  }

  async create(data: CreateMenuItem, actorId?: string) {
    const property = await this.prisma.property.findUnique({ where: { id: data.propertyId } });
    if (!property) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Property not found' },
      });
    }
    await this.assertCategory(data.propertyId, data.categoryId ?? null);
    this.assertAllowedAllergens(data.allergenTags, property.allergenTags);
    if (data.reviewRequired && data.isActive)
      throw new BadRequestException('Complete the product review before publishing');
    return this.prisma.$transaction(async (tx) => {
      const { catalogueGroup, ...fields } = data;
      const item = await tx.menuItem.create({
        data: {
          ...fields,
          ...(catalogueGroup
            ? {
                sourceData: {
                  source_group: catalogueGroup === 'other' ? 'personal_care' : catalogueGroup,
                },
              }
            : {}),
        },
      });
      await syncProductOutlets(tx, item, { createMissing: true });
      if (item.stockTracked)
        await tx.stockBalance.upsert({
          where: { menuItemId_locationKey: { menuItemId: item.id, locationKey: 'shared' } },
          create: { propertyId: item.propertyId, menuItemId: item.id },
          update: {},
        });
      await tx.auditLog.create({
        data: {
          propertyId: item.propertyId,
          actorId,
          actorType: 'staff',
          action: 'catalog.product.created',
          targetType: 'menu_item',
          targetId: item.id,
          after: {
            sku: item.sku,
            catalogManaged: item.catalogManaged,
            catalogOutletId: item.catalogOutletId,
          },
        },
      });
      return item;
    });
  }

  async update(id: string, data: UpdateMenuItem, actorId?: string) {
    const item = await this.getById(id);
    if (data.categoryId !== undefined) {
      await this.assertCategory(item.propertyId, data.categoryId ?? null);
    }
    if (data.allergenTags) {
      const property = await this.prisma.property.findUniqueOrThrow({
        where: { id: item.propertyId },
        select: { allergenTags: true },
      });
      this.assertAllowedAllergens(data.allergenTags, property.allergenTags);
    }
    const { expectedRevision, ...changes } = data;
    if ((data.reviewRequired ?? item.reviewRequired) && (data.isActive ?? item.isActive))
      throw new BadRequestException('Complete the product review before publishing');
    return this.prisma.$transaction(async (tx) => {
      if (
        changes.stockTracked === false &&
        (await tx.stockReservation.count({
          where: { propertyId: item.propertyId, status: 'reserved', balance: { menuItemId: id } },
        }))
      )
        throw new ConflictException(
          'Fulfill or cancel open stock reservations before disabling tracking',
        );
      const updated = await tx.menuItem.updateMany({
        where: { id, revision: expectedRevision ?? item.revision },
        data: {
          ...changes,
          ...(changes.imageUrl !== undefined && changes.imageUrl !== item.imageUrl
            ? galleryFields([
                ...(changes.imageUrl
                  ? [{ url: changes.imageUrl, alt: '', sourceUrl: changes.imageSourceUrl ?? null }]
                  : []),
                ...gallery(item).filter(
                  (p) => p.url !== item.imageUrl && p.url !== changes.imageUrl,
                ),
              ])
            : {}),
          revision: { increment: 1 },
        } as any,
      });
      if (updated.count !== 1)
        throw new ConflictException('This product changed. Refresh before saving.');
      const result = await tx.menuItem.findUniqueOrThrow({ where: { id } });
      if (!item.catalogManaged && result.catalogManaged) {
        // Turning on catalogue management must not reinterpret historical outlet
        // prices as defaults. Inheritance is a separate, explicit choice.
        const independent = await tx.outletMenuItem.findMany({
          where: { menuItemId: id, priceSource: 'legacy' },
          select: { id: true, priceMinor: true },
        });
        for (const binding of independent)
          await tx.outletMenuItem.update({
            where: { id: binding.id },
            data: {
              priceSource: 'custom',
              priceOverrideMinor: binding.priceMinor,
              revision: { increment: 1 },
            },
          });
      }
      await syncProductOutlets(tx, result, {
        createMissing:
          (!item.catalogManaged && result.catalogManaged) ||
          item.catalogOutletId !== result.catalogOutletId,
      });
      if (result.stockTracked)
        await tx.stockBalance.upsert({
          where: { menuItemId_locationKey: { menuItemId: id, locationKey: 'shared' } },
          create: { propertyId: item.propertyId, menuItemId: id },
          update: {},
        });
      await tx.auditLog.create({
        data: {
          propertyId: item.propertyId,
          actorId,
          actorType: 'staff',
          action: 'catalog.product.updated',
          targetType: 'menu_item',
          targetId: id,
          before: {
            revision: item.revision,
            costPriceMinor: item.costPriceMinor,
            basePriceMinor: item.basePriceMinor,
            catalogOutletId: item.catalogOutletId,
          },
          after: {
            revision: result.revision,
            changedFields: Object.keys(changes),
            costPriceMinor: result.costPriceMinor,
            basePriceMinor: result.basePriceMinor,
            catalogOutletId: result.catalogOutletId,
          },
        },
      });
      return result;
    });
  }

  async deactivate(id: string, actorId?: string) {
    return this.update(id, { isActive: false }, actorId);
  }

  async addTranslation(menuItemId: string, data: CreateMenuItemTranslation, actorId: string) {
    await this.getById(menuItemId);
    const latest = await this.prisma.menuItemTranslation.findFirst({
      where: { menuItemId, language: data.language },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const approved = data.status === 'approved';
    return this.prisma.menuItemTranslation.create({
      data: {
        menuItemId,
        language: data.language,
        name: data.name,
        description: data.description,
        allergenDisclosure: data.allergenDisclosure,
        reviewedBy: approved ? actorId : undefined,
        reviewedAt: approved ? new Date() : undefined,
        version: (latest?.version ?? 0) + 1,
        status: data.status,
      },
    });
  }

  private async assertCategory(propertyId: string, categoryId: string | null) {
    if (!categoryId) return;
    const category = await this.prisma.menuCategory.findUnique({ where: { id: categoryId } });
    if (!category || category.propertyId !== propertyId || !category.isActive) {
      throw new BadRequestException('Menu category must be active and belong to the property');
    }
  }

  async addModifierGroup(menuItemId: string, data: CreateModifierGroup) {
    const item = await this.getById(menuItemId);
    const property = await this.prisma.property.findUniqueOrThrow({
      where: { id: item.propertyId },
      select: { allergenTags: true },
    });
    this.assertAllowedAllergens(
      data.options.flatMap((option) => option.allergenTags),
      property.allergenTags,
    );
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

  private assertAllowedAllergens(selected: string[], allowed: string[]) {
    const enabled = new Set(allowed);
    const unsupported = [...new Set(selected.filter((tag) => !enabled.has(tag)))];
    if (unsupported.length) {
      throw new BadRequestException({
        error: {
          code: 'ALLERGEN_OUTSIDE_PROPERTY_POLICY',
          message: `Allergens are outside the property's configured standard: ${unsupported.join(', ')}`,
          details: { allergens: unsupported },
        },
      });
    }
  }
}

@Injectable()
export class AdminOutletMenuService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(outletId: string) {
    const entries = await this.prisma.outletMenuItem.findMany({
      where: { outletId },
      include: {
        menuItem: true,
        availability86s: true,
        promotions: { orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }] },
        recommendationsFrom: {
          include: { target: { include: { menuItem: true } } },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { sortOrder: 'asc' },
    });
    return entries.filter((entry) => productAssignedToOutlet(entry.menuItem, outletId));
  }

  async bind(data: BindOutletMenuItem) {
    const [outlet, menuItem] = await Promise.all([
      this.prisma.outlet.findUnique({ where: { id: data.outletId } }),
      this.prisma.menuItem.findUnique({ where: { id: data.menuItemId } }),
    ]);
    if (!outlet || !menuItem) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Outlet or menu item not found' },
      });
    }
    if (outlet.propertyId !== menuItem.propertyId) {
      throw new BadRequestException({
        error: {
          code: 'PROPERTY_MISMATCH',
          message: 'A dish can only be bound to an outlet in the same property',
        },
      });
    }
    if (!productAssignedToOutlet(menuItem, outlet.id))
      throw new BadRequestException('This product is restricted to another outlet');
    return this.prisma.outletMenuItem.create({
      data: {
        ...(menuItem.catalogManaged && data.priceMinor !== menuItem.basePriceMinor
          ? { priceOverrideMinor: data.priceMinor }
          : {}),
        priceSource: 'custom',
        outletId: data.outletId,
        menuItemId: data.menuItemId,
        priceMinor: data.priceMinor,
        currency: data.currency,
        availabilityWindows: data.availabilityWindows,
        sortOrder: data.sortOrder,
        featured: data.featured,
        kitchenStation: data.kitchenStation,
      },
    });
  }

  async update(id: string, data: UpdateOutletMenuItem) {
    const existing = await this.prisma.outletMenuItem.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Outlet menu item not found' },
      });
    }
    const product = await this.prisma.menuItem.findUniqueOrThrow({
      where: { id: existing.menuItemId },
    });
    if (data.isAvailable && !productAssignedToOutlet(product, existing.outletId))
      throw new BadRequestException('This product is restricted to another outlet');
    return this.prisma.outletMenuItem.update({
      where: { id },
      data: {
        ...data,
        ...(data.priceMinor !== undefined
          ? { priceOverrideMinor: data.priceMinor, priceSource: 'custom' }
          : {}),
        revision: { increment: 1 },
      } as any,
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.outletMenuItem.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        error: { code: 'NOT_FOUND', message: 'Outlet menu item not found' },
      });
    }
    const cartReferences = await this.prisma.cartItem.count({
      where: { outletMenuItemId: id },
    });
    if (cartReferences > 0) {
      return this.prisma.outletMenuItem.update({
        where: { id },
        data: { isAvailable: false, revision: { increment: 1 } },
      });
    }
    return this.prisma.outletMenuItem.delete({ where: { id } });
  }

  async createPromotion(outletMenuItemId: string, data: CreatePromotion) {
    const binding = await this.binding(outletMenuItemId);
    this.assertPromotion(binding.priceMinor, data);
    return this.prisma.promotion.create({
      data: {
        outletMenuItemId,
        nameI18n: data.nameI18n,
        priceMinor: data.priceMinor,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
        daysOfWeek: [...new Set(data.daysOfWeek)],
        dailyStart: data.dailyStart,
        dailyEnd: data.dailyEnd,
        priority: data.priority,
        isActive: data.isActive,
      },
    });
  }

  async updatePromotion(id: string, data: UpdatePromotion) {
    const existing = await this.prisma.promotion.findUnique({
      where: { id },
      include: { outletMenuItem: true },
    });
    if (!existing) throw new NotFoundException('Promotion not found');
    const merged = {
      nameI18n: data.nameI18n ?? (existing.nameI18n as Record<string, string>),
      priceMinor: data.priceMinor ?? existing.priceMinor,
      startsAt:
        data.startsAt === undefined
          ? existing.startsAt
          : data.startsAt
            ? new Date(data.startsAt)
            : null,
      endsAt:
        data.endsAt === undefined ? existing.endsAt : data.endsAt ? new Date(data.endsAt) : null,
      daysOfWeek: data.daysOfWeek ?? existing.daysOfWeek,
      dailyStart: data.dailyStart === undefined ? existing.dailyStart : data.dailyStart,
      dailyEnd: data.dailyEnd === undefined ? existing.dailyEnd : data.dailyEnd,
      priority: data.priority ?? existing.priority,
      isActive: data.isActive ?? existing.isActive,
    };
    this.assertPromotion(existing.outletMenuItem.priceMinor, merged);
    return this.prisma.promotion.update({ where: { id }, data: merged });
  }

  async deletePromotion(id: string) {
    const result = await this.prisma.promotion.deleteMany({ where: { id } });
    if (result.count !== 1) throw new NotFoundException('Promotion not found');
    return { deleted: true };
  }

  async createRecommendation(sourceOutletMenuItemId: string, data: CreateMenuRecommendation) {
    const [source, target] = await Promise.all([
      this.binding(sourceOutletMenuItemId),
      this.binding(data.targetOutletMenuItemId),
    ]);
    if (source.id === target.id || source.outletId !== target.outletId) {
      throw new BadRequestException({
        error: {
          code: 'INVALID_RECOMMENDATION',
          message: 'Recommendations must link two different items in the same outlet',
        },
      });
    }
    return this.prisma.menuRecommendation.upsert({
      where: {
        sourceOutletMenuItemId_targetOutletMenuItemId_type: {
          sourceOutletMenuItemId,
          targetOutletMenuItemId: data.targetOutletMenuItemId,
          type: data.type,
        },
      },
      create: { sourceOutletMenuItemId, ...data },
      update: { sortOrder: data.sortOrder, isActive: true },
    });
  }

  async deleteRecommendation(id: string) {
    const result = await this.prisma.menuRecommendation.deleteMany({ where: { id } });
    if (result.count !== 1) throw new NotFoundException('Recommendation not found');
    return { deleted: true };
  }

  private async binding(id: string) {
    const binding = await this.prisma.outletMenuItem.findUnique({ where: { id } });
    if (!binding) throw new NotFoundException('Outlet menu item not found');
    return binding;
  }

  private assertPromotion(
    regularPriceMinor: number,
    data: {
      priceMinor: number;
      startsAt: string | Date | null;
      endsAt: string | Date | null;
      dailyStart: string | null;
      dailyEnd: string | null;
    },
  ) {
    if (data.priceMinor >= regularPriceMinor) {
      throw new BadRequestException({
        error: {
          code: 'INVALID_PROMO_PRICE',
          message: 'Promotional price must be below regular price',
        },
      });
    }
    if ((data.dailyStart === null) !== (data.dailyEnd === null)) {
      throw new BadRequestException('Daily promotion start and end must be provided together');
    }
    const startsAt = data.startsAt ? new Date(data.startsAt).getTime() : null;
    const endsAt = data.endsAt ? new Date(data.endsAt).getTime() : null;
    if (startsAt !== null && endsAt !== null && startsAt >= endsAt) {
      throw new BadRequestException('Promotion end must be after its start');
    }
  }
}

@Injectable()
export class AdminUserService {
  constructor(
    private readonly prisma: PrismaClient,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly directoryPhones?: PhoneEncryptionService,
  ) {}

  async list(user: StaffUserData) {
    const propertyIds = [...new Set(user.roles.map((assignment) => assignment.propertyId))];
    const groupAdminPropertyIds = user.roles
      .filter((assignment) => assignment.role === 'group_admin')
      .map((assignment) => assignment.propertyId);
    if (groupAdminPropertyIds.length) {
      const anchors = await this.prisma.property.findMany({
        where: { id: { in: groupAdminPropertyIds } },
        select: { groupId: true },
      });
      const groupIds = anchors.flatMap((property) => (property.groupId ? [property.groupId] : []));
      if (groupIds.length) {
        const groupedProperties = await this.prisma.property.findMany({
          where: { groupId: { in: groupIds } },
          select: { id: true },
        });
        propertyIds.push(...groupedProperties.map((property) => property.id));
      }
    }
    return this.prisma.user.findMany({
      where: {
        isTestAccount: false,
        OR: [
          { propertyId: { in: [...new Set(propertyIds)] } },
          { roleAssignments: { some: { propertyId: { in: [...new Set(propertyIds)] } } } },
        ],
      },
      select: {
        id: true,
        propertyId: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
        roleAssignments: { where: { propertyId: { in: [...new Set(propertyIds)] } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(data: CreateAdminUser, actor: StaffUserData) {
    const visiblePropertyIds = await this.visiblePropertyIds(actor);
    if (!visiblePropertyIds.includes(data.propertyId)) {
      throw new ForbiddenException('The property is outside your administration scope');
    }
    const property = await this.prisma.property.findUnique({ where: { id: data.propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    const passwordHash = await hashPassword(data.password);
    const created = await this.prisma.user.create({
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
    await this.audit?.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: data.propertyId,
      action: 'admin.user.created',
      targetType: 'user',
      targetId: created.id,
      after: { email: created.email, name: created.name, status: created.status },
    });
    return created;
  }

  async posOperations(
    p: string,
    actor: StaffUserData,
    edit?: OperationEdit,
    demo?: BreakfastZod.infer<typeof simulate>,
  ) {
    if (!this.isGroupAdmin(actor) || !(await this.visiblePropertyIds(actor)).includes(p))
      throw new ForbiddenException();
    return this.prisma.$transaction(async (tx) => {
      if (demo) await simulateEntry(tx, p, actor.id, demo);
      const staff = this.directoryPhones
        ? (await phoneDirectory(tx, this.directoryPhones)).filter(
            (r) => r.propertyId === p && !r.owner,
          )
        : [];
      const missing = staff.filter((r) => !r.ready).length;
      if (edit?.area === 'signin' && edit.settings.mode === 'phone' && (missing || !staff.length))
        throw new BadRequestException('Add a unique phone to every active password account first.');
      return {
        ...(await operations(tx, p, actor.id, edit)),
        phoneCoverage: { missing, total: staff.length },
      };
    });
  }
  async checkStatement(
    p: string,
    actor: StaffUserData,
    rows: BreakfastZod.infer<typeof terminalStatement>,
  ) {
    if (!this.isGroupAdmin(actor) || !(await this.visiblePropertyIds(actor)).includes(p))
      throw new ForbiddenException();
    return this.prisma.$transaction((tx) => reviewTerminal(tx, p, actor.id, rows));
  }
  async transactionSettings(
    propertyId: string,
    actor: StaffUserData,
    edit?: BreakfastZod.infer<typeof transactionEdit>,
  ) {
    if (!this.isGroupAdmin(actor) || !(await this.visiblePropertyIds(actor)).includes(propertyId))
      throw new ForbiddenException();
    return this.prisma.$transaction((tx) => configureTransactions(tx, propertyId, actor.id, edit));
  }
  credentialVault(p: string, actor: StaffUserData, input?: unknown) {
    return credentials(this.prisma, p, actor, input);
  }

  customGroups(p: string, actor: StaffUserData, edit?: BreakfastZod.infer<typeof groupEdit>) {
    return this.prisma.$transaction((tx) => customGroups(tx, p, actor, edit), {
      isolationLevel: 'Serializable',
    });
  }
  staffAccessHealth(actor: StaffUserData, p: string) {
    return this.prisma.$transaction((tx) => accessHealth(tx, actor, p), {
      isolationLevel: 'RepeatableRead',
    });
  }
  reviewStaff(actor: StaffUserData, p: string, id: string) {
    return this.prisma.$transaction((tx) => accessReview(tx, actor, p, id), {
      isolationLevel: 'RepeatableRead',
    });
  }
  savePageAccess(p: string, actor: StaffUserData, edit: TaskEdit) {
    return this.prisma.$transaction((tx) => saveTasks(tx, actor, p, edit));
  }
  async breakfastSettings(
    propertyId: string,
    actor: StaffUserData,
    edit?: BreakfastZod.infer<typeof policyEdit>,
  ) {
    if (
      actor.lockedStation ||
      !actor.roles.some(
        (r) => r.propertyId === propertyId && !r.outletId && r.role === 'group_admin',
      )
    )
      throw new ForbiddenException();
    return this.prisma.$transaction((tx) => configure(tx, propertyId, actor.id, edit));
  }
  // Permission edits end sessions, but are not credential resets. Rotate the
  // public profile ID so the next profile sync drops any offline role snapshot.
  private async refreshPermissions(tx: Prisma.TransactionClient, userId: string) {
    const { authVersion, propertyId } = await tx.user.update({
      where: { id: userId },
      data: { authVersion: { increment: 1 } },
      select: { authVersion: true, propertyId: true },
    });
    await tx.staffRefreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // Never revive a profile previously invalidated by a security action.
    await tx.$executeRaw`
      UPDATE pos_profiles p SET "authVersion"=${authVersion}, id=gen_random_uuid()::text
      FROM staff_devices d JOIN users u ON u."propertyId"=d."propertyId"
      WHERE p."deviceId"=d.id AND p."userId"=u.id AND u.id=${userId}
        AND d."propertyId"=${propertyId} AND d.status='approved' AND d.platform='windows'
        AND p."authVersion"=${authVersion - 1} AND u.status='active' AND u."passwordHash" IS NOT NULL
        AND EXISTS (SELECT 1 FROM role_assignments a WHERE a."userId"=u.id AND a."propertyId"=d."propertyId")`;
  }

  async breakfastPermissions(
    userId: string,
    propertyId: string,
    actor: StaffUserData,
    edit?: BreakfastZod.infer<typeof permissionEdit>,
  ) {
    if (
      actor.lockedStation ||
      !actor.roles.some(
        (r) => r.propertyId === propertyId && !r.outletId && r.role === 'group_admin',
      )
    )
      throw new ForbiddenException();
    await this.assertCanAdministerUser(actor, userId);
    return this.prisma.$transaction(async (tx) => {
      if (edit) await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
      const roles = await tx.roleAssignment.findMany({ where: { userId, propertyId } });
      const assignments = roles.map((r) => r.id).sort();
      const read = async () => {
        const { defaults, rights, overrides, revision, constraints, superAdmin, settings } =
          await breakfastAccess(tx, propertyId, userId, roles);
        return {
          defaults,
          rights,
          overrides,
          revision,
          assignments,
          constraints,
          superAdmin,
          exceptionsAllowed: settings.exceptionsAllowed,
          blocked: settings.blocked,
        };
      };
      const before = await read();
      if (!edit) return before;
      if (
        before.superAdmin ||
        before.revision !== edit.revision ||
        assignments.join(',') !== [...edit.assignments].sort().join(',')
      )
        throw new ConflictException('Access changed. Refresh the employee before editing.');
      const changes = JSON.stringify(edit.overrides);
      await tx.$executeRaw`INSERT INTO breakfast_permissions ("propertyId","userId",overrides,revision,"updatedBy") VALUES (${propertyId},${userId},${changes}::jsonb,1,${actor.id}) ON CONFLICT ("propertyId","userId") DO UPDATE SET overrides=EXCLUDED.overrides,revision=breakfast_permissions.revision+1,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=now()`;
      await this.refreshPermissions(tx, userId);
      const after = await read();
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId,
          action: 'admin.breakfast.permissions',
          targetType: 'user',
          targetId: userId,
          before,
          after,
        },
      });
      return after;
    });
  }

  async assignRole(userId: string, data: AssignRole, actor: StaffUserData) {
    if (data.role === 'front_desk' && data.outletId)
      throw new BadRequestException('Front Desk must be assigned to the property for Reception.');
    if (data.role === 'group_admin' && data.outletId)
      throw new BadRequestException('Hotel super admin access must cover the property');
    await this.assertCanAdministerUser(actor, userId);
    const visiblePropertyIds = await this.visiblePropertyIds(actor);
    if (!visiblePropertyIds.includes(data.propertyId)) {
      throw new ForbiddenException('The role property is outside your administration scope');
    }
    if (['ceo', 'hotel_manager', 'group_admin'].includes(data.role) && !this.isGroupAdmin(actor)) {
      throw new ForbiddenException('Only a Super Admin can grant this role');
    }
    const [user, property, outlet] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId } }),
      this.prisma.property.findUnique({ where: { id: data.propertyId } }),
      data.outletId
        ? this.prisma.outlet.findUnique({ where: { id: data.outletId } })
        : Promise.resolve(null),
    ]);
    if (!user || !property) throw new NotFoundException('User or property not found');
    if (data.outletId && outlet?.propertyId !== data.propertyId) {
      throw new BadRequestException('Role outlet must belong to the selected property');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
      const existing = await tx.roleAssignment.findFirst({
        where: {
          userId,
          propertyId: data.propertyId,
          role: data.role,
          outletId: data.outletId ?? null,
        },
      });
      if (existing) return { assignment: existing, created: false };
      checkDirectorCombination(
        data.role,
        await tx.roleAssignment.findMany({
          where: { userId },
          select: { role: true },
        }),
      );
      const role = await tx.roleAssignment.create({ data: { userId, ...data } });
      if (data.role === 'director') await this.resetDirector(tx, data.propertyId, userId);
      await this.refreshPermissions(tx, userId);
      return { assignment: role, created: true };
    });
    const { assignment } = result;
    if (!result.created) return assignment;
    await this.audit?.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: data.propertyId,
      action: 'admin.role.assigned',
      targetType: 'role_assignment',
      targetId: assignment.id,
      after: { userId, role: data.role, outletId: data.outletId ?? null },
    });
    return assignment;
  }

  // Scope changes invalidate the previous report delivery schedule and target.
  private async resetDirector(tx: Prisma.TransactionClient, propertyId: string, userId: string) {
    await tx.$executeRaw`UPDATE director_settings
      SET assignments=ARRAY[]::text[], config='{}'::jsonb, revision=revision+1, changed=now()
      WHERE property_id=${propertyId} AND user_id=${userId}`;
  }

  private async requireReplacement(
    tx: Prisma.TransactionClient,
    existing: { role: string; userId: string; propertyId: string },
  ) {
    if (existing.role === 'property_admin' || existing.role === 'group_admin') {
      const replacement = await tx.user.count({
        where: {
          id: { not: existing.userId },
          status: 'active',
          roleAssignments: {
            some: {
              propertyId: existing.propertyId,
              role: {
                in:
                  existing.role === 'group_admin'
                    ? ['group_admin']
                    : ['property_admin', 'group_admin'],
              },
              outletId: null,
            },
          },
        },
      });
      if (!replacement) {
        throw new ConflictException(
          'Assign another active administrator before removing this role',
        );
      }
    }
  }

  async editRole(
    userId: string,
    id: string,
    data: {
      propertyId: string;
      role: AssignRole['role'];
      outletId: string | null;
      expected: { role: string; outletId: string | null };
    },
    actor: StaffUserData,
  ) {
    if (!this.isGroupAdmin(actor)) throw new ForbiddenException('Super Admin access required');
    await this.assertCanAdministerUser(actor, userId);
    const { propertyId, role, outletId, expected } = data;
    if (!(await this.visiblePropertyIds(actor)).includes(propertyId))
      throw new ForbiddenException('Property outside your administration scope');
    if (role === 'front_desk' && outletId)
      throw new BadRequestException('Front Desk must be assigned to the property for Reception.');
    if (role === 'group_admin' && outletId)
      throw new BadRequestException('Hotel super admin access must cover the property');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
      const current = await tx.roleAssignment.findFirst({ where: { id, userId, propertyId } });
      if (!current) throw new NotFoundException('Role assignment not found');
      if (current.role !== expected.role || current.outletId !== expected.outletId)
        throw new ConflictException('This assignment has changed. Refresh and try again.');
      if (current.role === role && current.outletId === outletId) return current;
      if (
        outletId &&
        !(await tx.outlet.findFirst({ where: { id: outletId, propertyId }, select: { id: true } }))
      )
        throw new BadRequestException('Choose an outlet at this property');
      if (
        await tx.roleAssignment.findFirst({
          where: { userId, propertyId, role, outletId, id: { not: id } },
        })
      )
        throw new ConflictException('This role and outlet scope are already assigned.');
      checkDirectorCombination(
        role,
        await tx.roleAssignment.findMany({
          where: { userId, id: { not: id } },
          select: { role: true },
        }),
      );
      if (role !== current.role || outletId) await this.requireReplacement(tx, current);
      const updated = await tx.roleAssignment.update({
        where: { id },
        data: { role, outletId, scope: outletId ? 'outlet' : 'property' },
      });
      if (current.role === 'director' || role === 'director')
        await this.resetDirector(tx, propertyId, userId);
      await this.refreshPermissions(tx, userId);
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId,
          action: 'admin.role.updated',
          targetType: 'role_assignment',
          targetId: id,
          before: { userId, role: current.role, outletId: current.outletId },
          after: { userId, role, outletId },
        },
      });
      return updated;
    });
  }

  async removeRole(roleAssignmentId: string, actor: StaffUserData) {
    const existing = await this.prisma.roleAssignment.findUnique({
      where: { id: roleAssignmentId },
    });
    if (!existing) throw new NotFoundException('Role assignment not found');
    await this.assertCanAdministerUser(actor, existing.userId);
    const visiblePropertyIds = await this.visiblePropertyIds(actor);
    if (!visiblePropertyIds.includes(existing.propertyId)) {
      throw new ForbiddenException('The role property is outside your administration scope');
    }
    if (existing.role === 'group_admin' && !this.isGroupAdmin(actor)) {
      throw new ForbiddenException('Only a group administrator can remove group administration');
    }
    const removed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(712833013)`;
      const current = await tx.roleAssignment.findUnique({ where: { id: roleAssignmentId } });
      if (!current || current.role !== existing.role || current.outletId !== existing.outletId)
        throw new ConflictException('This assignment has changed. Refresh and try again.');
      await this.requireReplacement(tx, existing);
      const role = await tx.roleAssignment.delete({ where: { id: roleAssignmentId } });
      if (role.role === 'director')
        await this.resetDirector(tx, existing.propertyId, existing.userId);
      await this.refreshPermissions(tx, existing.userId);
      return role;
    });
    await this.audit?.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: existing.propertyId,
      action: 'admin.role.removed',
      targetType: 'role_assignment',
      targetId: existing.id,
      before: { userId: existing.userId, role: existing.role, outletId: existing.outletId },
    });
    return removed;
  }

  async getRoles(userId: string, actor: StaffUserData) {
    await this.assertCanAdministerUser(actor, userId);
    const visiblePropertyIds = await this.visiblePropertyIds(actor);
    return this.prisma.roleAssignment.findMany({
      where: { userId, propertyId: { in: visiblePropertyIds } },
    });
  }

  private isGroupAdmin(actor: StaffUserData) {
    return actor.roles.some((assignment) => assignment.role === 'group_admin');
  }

  private async assertCanAdministerUser(actor: StaffUserData, userId: string) {
    const [visiblePropertyIds, target] = await Promise.all([
      this.visiblePropertyIds(actor),
      this.prisma.user.findUnique({
        where: { id: userId },
        include: { roleAssignments: true },
      }),
    ]);
    if (!target) throw new NotFoundException('User not found');
    const targetPropertyIds = new Set([
      ...(target.propertyId ? [target.propertyId] : []),
      ...target.roleAssignments.map((assignment) => assignment.propertyId),
    ]);
    if (
      !targetPropertyIds.size ||
      [...targetPropertyIds].some((propertyId) => !visiblePropertyIds.includes(propertyId))
    ) {
      throw new ForbiddenException('The user is outside your administration scope');
    }
    if (
      !this.isGroupAdmin(actor) &&
      target.roleAssignments.some((assignment) =>
        ['group_admin', 'ceo', 'hotel_manager'].includes(assignment.role),
      )
    ) {
      throw new ForbiddenException('Only a group administrator can administer this user');
    }
  }

  private async visiblePropertyIds(actor: StaffUserData) {
    const direct = actor.roles
      .filter(
        (assignment) => assignment.role === 'property_admin' || assignment.role === 'group_admin',
      )
      .map((assignment) => assignment.propertyId);
    const groupAnchors = actor.roles
      .filter((assignment) => assignment.role === 'group_admin')
      .map((assignment) => assignment.propertyId);
    if (!groupAnchors.length) return [...new Set(direct)];
    const anchors = await this.prisma.property.findMany({
      where: { id: { in: groupAnchors } },
      select: { groupId: true },
    });
    const groupIds = anchors.flatMap((property) => (property.groupId ? [property.groupId] : []));
    const grouped = groupIds.length
      ? await this.prisma.property.findMany({
          where: { groupId: { in: groupIds } },
          select: { id: true },
        })
      : [];
    return [...new Set([...direct, ...grouped.map((property) => property.id)])];
  }
}

@Injectable()
export class AdminQrService {
  private activeExports = 0;
  private readonly signingSecret: string;
  private readonly guestOrigin: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @Optional() private readonly audit?: AuditService,
  ) {
    const configuredSecret = this.config.get<string>('qr.signingSecret');
    if (this.config.get<string>('nodeEnv') === 'production' && !configuredSecret) {
      throw new Error('QR_SIGNING_SECRET must be configured in production');
    }
    this.signingSecret =
      configuredSecret ?? 'hotelqr-development-qr-secret-change-before-production';
    this.guestOrigin = (
      this.config.get<string>('hotel.guestOrigin') ?? 'http://hotelqrportal-guest:3000'
    ).replace(/\/$/, '');
  }

  /** Generate or reuse stable QR records for rooms, tables, or a standing outlet. */
  async generateBatch(input: GenerateQrBatch, actorId?: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: input.outletId },
      include: { property: { include: { rooms: true } }, tables: true },
    });
    if (!outlet) {
      throw new NotFoundException({ error: { code: 'NOT_FOUND', message: 'Outlet not found' } });
    }

    const selected = new Set(input.targetIds ?? []);
    let targets: Array<{ roomId: string | null; tableId: string | null; label: string }>;
    if (input.type === 'room') {
      targets = outlet.property.rooms
        .filter((room) => selected.size === 0 || selected.has(room.id))
        .map((room) => ({ roomId: room.id, tableId: null, label: `Room ${room.number}` }));
    } else if (input.type === 'table') {
      targets = outlet.tables
        .filter((table) => selected.size === 0 || selected.has(table.id))
        .map((table) => ({ roomId: null, tableId: table.id, label: `Table ${table.label}` }));
    } else {
      if (selected.size > 0) {
        throw new BadRequestException({
          error: { code: 'INVALID_TARGETS', message: 'Outlet QR codes do not accept targetIds' },
        });
      }
      targets = [{ roomId: null, tableId: null, label: this.localisedName(outlet.nameI18n) }];
    }

    if (input.targetIds && targets.length !== selected.size) {
      throw new BadRequestException({
        error: {
          code: 'TARGET_SCOPE_MISMATCH',
          message: 'One or more targets do not belong to the selected outlet/property',
        },
      });
    }

    const cards: QrCard[] = [];
    for (const target of targets) {
      let token = await this.prisma.qrToken.findFirst({
        where: {
          outletId: outlet.id,
          roomId: target.roomId,
          tableId: target.tableId,
          status: 'active',
        },
      });
      if (!token) {
        token = await this.prisma.qrToken.create({
          data: {
            outletId: outlet.id,
            roomId: target.roomId,
            tableId: target.tableId,
            publicRef: createQrPublicRef(),
            tokenHash: hashQrToken(createQrToken()),
            placement: input.placement,
          },
        });
      } else if (token.placement !== input.placement) {
        token = await this.prisma.qrToken.update({
          where: { id: token.id },
          data: { placement: input.placement },
        });
      }

      cards.push(this.toCard(token, target.label, input.type));
    }

    const tokenIds = cards.map((card) => card.id).join(',');
    const response = {
      outletId: outlet.id,
      generated: cards.length,
      cards,
      pdfPath: `/api/v1/admin/qr/pdf?outletId=${encodeURIComponent(outlet.id)}&tokenIds=${encodeURIComponent(tokenIds)}`,
    };
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: outlet.propertyId,
      action: 'admin.qr.generated',
      targetType: 'outlet',
      targetId: outlet.id,
      after: {
        type: input.type,
        placement: input.placement,
        tokenIds: cards.map((card) => card.id),
      },
    });
    return response;
  }

  async renderPdf(outletId: unknown, tokenIds: string[], paperSize: QrPaperSize = 'a4') {
    return this.renderExport(outletId, tokenIds, 'pdf', paperSize);
  }

  async renderExport(
    outletId: unknown,
    tokenIds: string[],
    format: QrExportFormat,
    paperSize: QrPaperSize = 'a4',
  ) {
    const { stream, ...metadata } = await this.streamExport(outletId, tokenIds, format, paperSize);
    const chunks: Buffer[] = [];
    for await (const chunk of stream)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return { ...metadata, bytes: chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks) };
  }

  async streamExport(
    outletId: unknown,
    tokenIds: string[],
    format: QrExportFormat,
    paperSize: QrPaperSize = 'a4',
  ) {
    if (
      typeof outletId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(outletId)
    ) {
      throw new BadRequestException({
        error: { code: 'INVALID_OUTLET', message: 'A valid outlet ID is required' },
      });
    }
    QrExportFormatSchema.parse(format);
    QrPaperSizeSchema.parse(paperSize);
    if (
      tokenIds.length === 0 ||
      tokenIds.length > 500 ||
      new Set(tokenIds).size !== tokenIds.length
    ) {
      throw new BadRequestException({
        error: { code: 'INVALID_BATCH', message: 'Select between 1 and 500 QR cards' },
      });
    }
    const records = await this.prisma.qrToken.findMany({
      where: { id: { in: tokenIds }, outletId, status: 'active', revokedAt: null },
      include: { outlet: { include: { property: true } }, room: true, table: true },
    });
    if (records.length !== new Set(tokenIds).size) {
      throw new NotFoundException({
        error: { code: 'QR_NOT_FOUND', message: 'A QR card is missing, revoked, or out of scope' },
      });
    }

    const first = records[0];
    if (!first) throw new ConflictException('QR batch is empty');
    if (this.activeExports >= 1)
      throw new ServiceUnavailableException('QR exports are busy. Please try again shortly.');
    const design = QrCardDesignSchema.parse(first.outlet.property.qrCardDesign);
    const brand = await resolveArtworkBrand(this.prisma, first.outlet.property);
    const byId = new Map(records.map((record) => [record.id, record]));
    const cards = tokenIds
      .map((id) => byId.get(id)!)
      .map((record) => ({
        label: record.room
          ? `Room ${record.room.number}`
          : record.table
            ? `Table ${record.table.label}`
            : this.localisedName(record.outlet.nameI18n),
        outletName: this.localisedName(record.outlet.nameI18n),
        placement: record.placement as GenerateQrBatch['placement'],
        url: this.signedUrl(record.publicRef),
        type: record.roomId
          ? ('room' as const)
          : record.tableId
            ? ('table' as const)
            : ('outlet' as const),
      }));
    this.activeExports++;
    let started = false,
      released = false;
    const release = () => {
      if (!released) {
        released = true;
        this.activeExports--;
      }
    };
    const produce = async function* () {
      started = true;
      try {
        if (format === 'pdf') {
          const data = await buildQrPdf(cards, brand, design, paperSize);
          yield Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        } else {
          yield* streamQrArchive(cards, format, async (card) => {
            const svg = await buildQrSvg(card, brand, design);
            return format === 'svg' ? Buffer.from(svg) : renderQrImage(svg, format);
          });
        }
      } finally {
        release();
      }
    };
    const stream = Readable.from(produce(), { objectMode: false, highWaterMark: 64 * 1024 });
    // A disconnected client may destroy the stream before the generator starts.
    stream.once('close', () => {
      if (!started) release();
    });
    const fileBase = `hotelqr-${outletId.slice(0, 8)}-${design}-${cards.length}-cards`;
    return {
      stream,
      fileName: format === 'pdf' ? `${fileBase}-${paperSize}.pdf` : `${fileBase}-${format}.zip`,
      design,
      contentType: format === 'pdf' ? 'application/pdf' : 'application/zip',
    };
  }

  /** Rotate every resolution row while keeping all printed URLs unchanged. */
  async rotateOutletTokens(outletId: string, actorId?: string) {
    const outlet = await this.prisma.outlet.findUnique({ where: { id: outletId } });
    if (!outlet) throw new NotFoundException('Outlet not found');
    const active = await this.prisma.qrToken.findMany({
      where: { outletId, status: 'active' },
    });
    if (active.length === 0) {
      throw new NotFoundException({
        error: { code: 'QR_NOT_FOUND', message: 'No active QR cards found for outlet' },
      });
    }

    const rotatedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const current of active) {
        await tx.qrToken.update({
          where: { id: current.id },
          data: { status: 'rotated', rotatedAt },
        });
        await tx.qrToken.create({
          data: {
            outletId: current.outletId,
            roomId: current.roomId,
            tableId: current.tableId,
            publicRef: current.publicRef,
            tokenHash: hashQrToken(createQrToken()),
            placement: current.placement,
            rotatedFromId: current.id,
          },
        });
      }
    });

    const response = {
      outletId,
      rotated: active.length,
      printedUrlsUnchanged: true,
      rotatedAt: rotatedAt.toISOString(),
    };
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: outlet.propertyId,
      action: 'admin.qr.rotated',
      targetType: 'outlet',
      targetId: outletId,
      before: { tokenIds: active.map((token) => token.id) },
      after: { rotated: active.length, printedUrlsUnchanged: true },
    });
    return response;
  }

  async revoke(tokenId: string, actorId?: string) {
    const existing = await this.prisma.qrToken.findUnique({
      where: { id: tokenId },
      include: { outlet: true },
    });
    if (!existing || existing.status !== 'active') {
      throw new NotFoundException({
        error: { code: 'QR_NOT_FOUND', message: 'Active QR card not found' },
      });
    }
    const revoked = await this.prisma.qrToken.update({
      where: { id: tokenId },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    await this.audit?.log({
      actorId,
      actorType: 'staff',
      propertyId: existing.outlet.propertyId,
      action: 'admin.qr.revoked',
      targetType: 'qr_token',
      targetId: tokenId,
      before: { status: 'active', outletId: existing.outletId },
      after: { status: 'revoked' },
    });
    return revoked;
  }

  private toCard(
    token: { id: string; publicRef: string; placement: string },
    label: string,
    type: GenerateQrBatch['type'],
  ): QrCard {
    return {
      id: token.id,
      label,
      type,
      placement: token.placement as GenerateQrBatch['placement'],
      publicRef: token.publicRef,
      url: this.signedUrl(token.publicRef),
    };
  }

  private signedUrl(publicRef: string) {
    return `${this.guestOrigin}/r/${signQrPublicRef(publicRef, this.signingSecret)}`;
  }

  private localisedName(value: unknown) {
    const names = value as Record<string, string>;
    return names.en ?? names['en-NG'] ?? Object.values(names)[0] ?? 'Hotel outlet';
  }
}

@Injectable()
export class AdminPrivacyService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly phones: PhoneEncryptionService,
  ) {}

  async listConsents(propertyId: string, limit = 200, cursor?: string) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new BadRequestException('Limit must be between 1 and 500');
    }
    return this.prisma.consentRecord.findMany({
      where: {
        OR: [
          { guestSession: { outlet: { propertyId } } },
          { userId: { in: await this.propertyUserIds(propertyId) } },
        ],
      },
      select: {
        id: true,
        guestSessionId: true,
        userId: true,
        scope: true,
        granted: true,
        version: true,
        createdAt: true,
        withdrawnAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
  }

  async exportDsar(userId: string, actor: StaffUserData) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        propertyId: true,
        email: true,
        name: true,
        status: true,
        staffPhoneEnc: true,
        ssoSubject: true,
        createdAt: true,
        roleAssignments: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAdminister(actor, user);
    const [
      auditLogs,
      orderEvents,
      operationalAssignments,
      deliveryExceptions,
      staffShifts,
      consentRecords,
    ] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { OR: [{ actorId: userId }, { targetType: 'user', targetId: userId }] },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.orderEvent.findMany({
        where: { actorId: userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.managerActionRequest.findMany({
        where: { OR: [{ requestedBy: userId }, { approvedBy: userId }] },
        orderBy: { requestedAt: 'asc' },
      }),
      this.prisma.deliveryException.findMany({
        where: { createdBy: userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.staffShift.findMany({
        where: { OR: [{ userId }, { createdBy: userId }] },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.consentRecord.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    ]);
    const { staffPhoneEnc, ...subject } = user;
    const exportBundle = {
      generatedAt: new Date().toISOString(),
      subject: {
        ...subject,
        phoneNumber: staffPhoneEnc ? this.phones.decrypt(staffPhoneEnc) : null,
      },
      activity: {
        auditLogs,
        orderEvents,
        managerActions: operationalAssignments,
        deliveryExceptions,
        staffShifts,
        consentRecords,
      },
      exclusions: [
        'Password hashes, MFA secrets, and encryption keys are security credentials and are not exported.',
        'Payment card data is held by the configured payment service provider.',
      ],
    };
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: user.propertyId ?? user.roleAssignments[0]?.propertyId,
      action: 'privacy.dsar.exported',
      targetType: 'user',
      targetId: userId,
      after: {
        recordCounts: {
          auditLogs: auditLogs.length,
          orderEvents: orderEvents.length,
          managerActions: operationalAssignments.length,
          deliveryExceptions: deliveryExceptions.length,
          staffShifts: staffShifts.length,
          consentRecords: consentRecords.length,
        },
      },
    });
    return exportBundle;
  }

  async eraseDsar(userId: string, reason: string, actor: StaffUserData) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: true },
    });
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAdminister(actor, user);
    if (actor.id === userId) {
      throw new BadRequestException('Administrators cannot erase their own active account');
    }
    if (!reason?.trim()) throw new BadRequestException('An erasure decision reason is required');
    if (user.status === 'erased') return { success: true, status: 'already_erased' };
    const pseudonym = `erased:${createHash('sha256').update(userId).digest('hex').slice(0, 24)}`;
    const propertyId = user.propertyId ?? user.roleAssignments[0]?.propertyId;

    await this.prisma.$transaction(async (tx) => {
      await Promise.all([
        tx.orderEvent.updateMany({ where: { actorId: userId }, data: { actorId: pseudonym } }),
        tx.availability86.updateMany({
          where: { createdBy: userId },
          data: { createdBy: pseudonym },
        }),
        tx.menuItemTranslation.updateMany({
          where: { reviewedBy: userId },
          data: { reviewedBy: pseudonym },
        }),
        tx.order.updateMany({
          where: { claimedByStaff: userId },
          data: { claimedByStaff: pseudonym },
        }),
        tx.orderAttribution.updateMany({
          where: { staffId: userId },
          data: { staffId: pseudonym },
        }),
        tx.order.updateMany({
          where: { createdByStaff: userId },
          data: { createdByStaff: pseudonym },
        }),
        tx.managerActionRequest.updateMany({
          where: { requestedBy: userId },
          data: { requestedBy: pseudonym },
        }),
        tx.deliveryException.updateMany({
          where: { createdBy: userId },
          data: { createdBy: pseudonym },
        }),
        tx.staffShift.updateMany({
          where: { createdBy: userId },
          data: { createdBy: pseudonym },
        }),
        tx.managerActionRequest.updateMany({
          where: { approvedBy: userId },
          data: { approvedBy: pseudonym },
        }),
        tx.consentRecord.updateMany({ where: { userId }, data: { userId: pseudonym } }),
      ]);
      await tx.roleAssignment.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: {
          propertyId: null,
          name: 'Erased staff user',
          staffPhoneEnc: null,
          email: `${pseudonym.replace(':', '-')}@privacy.invalid`,
          passwordHash: null,
          ssoSubject: null,
          mfaSecret: null,
          status: 'erased',
        },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action: 'privacy.dsar.erased',
      targetType: 'user',
      targetId: pseudonym,
      after: { pseudonym },
      reason: reason.trim(),
    });
    return { success: true, status: 'erased', pseudonym };
  }

  private async propertyUserIds(propertyId: string) {
    const users = await this.prisma.user.findMany({
      where: {
        OR: [{ propertyId }, { roleAssignments: { some: { propertyId } } }],
      },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  private assertCanAdminister(
    actor: StaffUserData,
    target: {
      propertyId: string | null;
      roleAssignments: Array<{ propertyId: string; role: string }>;
    },
  ) {
    if (actor.roles.some((role) => role.role === 'group_admin')) return;
    if (target.roleAssignments.some((role) => role.role === 'group_admin')) {
      throw new ForbiddenException('Only a group administrator can administer this subject');
    }
    const actorProperties = new Set(
      actor.roles.filter((role) => role.role === 'property_admin').map((role) => role.propertyId),
    );
    const targetProperties = new Set([
      ...(target.propertyId ? [target.propertyId] : []),
      ...target.roleAssignments.map((role) => role.propertyId),
    ]);
    if (!targetProperties.size || [...targetProperties].some((id) => !actorProperties.has(id))) {
      throw new ForbiddenException('The subject is outside your property administration scope');
    }
  }
}
