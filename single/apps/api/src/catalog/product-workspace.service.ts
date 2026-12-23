import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient, type MenuItem, type OutletMenuItem } from '@prisma/client';
import {
  ProductWorkspaceUpdateSchema,
  type ProductWorkspaceUpdate,
  type ProductWorkspaceProduct,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { productAssignedToOutlet, productPriceMode } from './catalog-inventory.js';

const conflict = () =>
  new ConflictException({
    error: {
      code: 'PRODUCT_WORKSPACE_CONFLICT',
      message:
        'A product or outlet changed. Reload the latest values and review your changes again.',
    },
  });
const include = {
  category: true,
  stockBalances: true,
  outletMenuItems: true,
  translations: true,
  modifierGroups: { include: { options: true } },
} as const;
const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
function snapshot(item: MenuItem, outlets: OutletMenuItem[]) {
  return {
    revision: item.revision,
    basePriceMinor: item.basePriceMinor,
    costPriceMinor: item.costPriceMinor,
    catalogAssignmentMode: item.catalogAssignmentMode,
    catalogOutletIds: item.catalogOutletIds,
    outlets: outlets.map((entry) => ({
      id: entry.id,
      outletId: entry.outletId,
      revision: entry.revision,
      priceMinor: entry.priceMinor,
      currency: entry.currency,
      priceSource: entry.priceSource,
      priceOverrideMinor: entry.priceOverrideMinor,
      isAvailable: entry.isAvailable,
      stockMode: entry.stockMode,
      kitchenStation: entry.kitchenStation,
      availabilityWindows: entry.availabilityWindows,
      sortOrder: entry.sortOrder,
      featured: entry.featured,
    })),
  };
}

@Injectable()
export class ProductWorkspaceService {
  constructor(private readonly prisma: PrismaClient) {}

  private async authorize(propertyId: string, actor: StaffUserData) {
    const roles = actor.roles.filter(
      (role) => ['property_admin', 'group_admin'].includes(role.role) && !role.outletId,
    );
    if (!roles.length)
      throw new ForbiddenException('Product management requires hotel administrator access.');
    const scope = await resolveStaffTenantScope(this.prisma, roles);
    if (!scope.propertyIds.has(propertyId))
      throw new ForbiddenException('This hotel is outside your product management access.');
  }

  async history(id: string, actor: StaffUserData) {
    const item = await this.prisma.menuItem.findUnique({
      where: { id },
      select: { propertyId: true },
    });
    if (!item) throw new NotFoundException('Product not found');
    await this.authorize(item.propertyId, actor);
    return this.prisma.auditLog.findMany({
      where: {
        propertyId: item.propertyId,
        targetType: 'menu_item',
        targetId: id,
        action: { startsWith: 'catalog.' },
      },
      select: { id: true, createdAt: true, actorId: true, action: true, before: true, after: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
  }

  async update(
    raw: ProductWorkspaceUpdate,
    actor: StaffUserData,
    costs?: ReadonlyMap<string, number | null>,
    beforeCommit?: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    const input = ProductWorkspaceUpdateSchema.parse(raw);
    await this.authorize(input.propertyId, actor);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const property = await tx.property.findUnique({
            where: { id: input.propertyId },
            select: { baseCurrency: true },
          });
          if (!property) throw new NotFoundException('Hotel not found');
          let updatedProducts = 0;
          for (const patch of [...input.products].sort((a, b) =>
            a.menuItemId.localeCompare(b.menuItemId),
          )) {
            if (
              await this.updateProduct(
                tx,
                input.propertyId,
                property.baseCurrency,
                patch,
                actor.id,
                costs?.get(patch.menuItemId),
              )
            )
              updatedProducts++;
          }
          const products = await tx.menuItem.findMany({
            where: {
              propertyId: input.propertyId,
              id: { in: input.products.map((item) => item.menuItemId) },
            },
            include,
            orderBy: { createdAt: 'desc' },
          });
          await beforeCommit?.(tx);
          return { products, updatedProducts };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10000,
          timeout: 30000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2034', 'P2002'].includes(error.code)
      )
        throw conflict();
      throw error;
    }
  }

  private async updateProduct(
    tx: Prisma.TransactionClient,
    propertyId: string,
    currency: string,
    patch: ProductWorkspaceProduct,
    actorId: string,
    costPriceMinor?: number | null,
  ) {
    const item = await tx.menuItem.findFirst({
      where: { id: patch.menuItemId, propertyId },
      include: { outletMenuItems: true },
    });
    if (!item) throw new NotFoundException('Product not found in this hotel');
    if (item.revision !== patch.expectedRevision) throw conflict();
    const bindings = item.outletMenuItems;
    const edits = new Map((patch.outlets ?? []).map((entry) => [entry.outletId, entry]));
    const existing = new Map(bindings.map((entry) => [entry.outletId, entry]));
    // Product-wide edits must carry the revisions shown in the review, including
    // bindings changed through older outlet-specific APIs.
    if (patch.basePriceMinor !== undefined || patch.assignedOutletIds !== undefined) {
      if (bindings.some((entry) => edits.get(entry.outletId)?.expectedRevision !== entry.revision))
        throw conflict();
    }
    for (const [outletId, edit] of edits) {
      const current = existing.get(outletId);
      if (current ? edit.expectedRevision !== current.revision : edit.expectedRevision !== null)
        throw conflict();
    }
    const desired =
      patch.assignedOutletIds === undefined ? undefined : [...patch.assignedOutletIds].sort();
    const touchedIds = [...new Set([...(desired ?? []), ...edits.keys()])];
    const outlets = await tx.outlet.findMany({
      where: { propertyId, id: { in: touchedIds } },
      select: { id: true, status: true },
    });
    const outletMap = new Map(outlets.map((outlet) => [outlet.id, outlet]));
    if (touchedIds.some((id) => !outletMap.has(id)))
      throw new BadRequestException('Every outlet must belong to this hotel');
    const nextItem = {
      ...item,
      ...(patch.basePriceMinor !== undefined ? { basePriceMinor: patch.basePriceMinor } : {}),
      ...(desired !== undefined
        ? { catalogAssignmentMode: 'selected', catalogOutletIds: desired }
        : {}),
    };
    for (const id of desired ?? []) {
      if (!existing.has(id) && !edits.has(id))
        throw new BadRequestException(
          'Choose a price and review the new outlet assignment before saving',
        );
    }
    const before = snapshot(item, bindings);
    let changed = false;
    for (const [outletId, edit] of [...edits].sort(([a], [b]) => a.localeCompare(b))) {
      const binding = existing.get(outletId);
      const assigned = productAssignedToOutlet(nextItem, outletId);
      if (!binding) {
        if (!assigned)
          throw new BadRequestException(
            'Assign the product to this outlet before creating its menu entry',
          );
        if (outletMap.get(outletId)?.status !== 'active')
          throw new BadRequestException('New assignments require an active outlet');
        if (!edit.priceMode)
          throw new BadRequestException('Choose a price mode for the new outlet');
        const price = edit.priceMode === 'custom' ? edit.priceMinor : nextItem.basePriceMinor;
        if (price === null || price === undefined)
          throw new BadRequestException('Set a default price or enter a custom outlet price');
        const created = await tx.outletMenuItem.create({
          data: {
            outletId,
            menuItemId: item.id,
            priceMinor: price,
            currency,
            priceSource: edit.priceMode,
            priceOverrideMinor: edit.priceMode === 'custom' ? price : null,
            isAvailable: edit.isAvailable ?? true,
            stockMode: edit.stockMode ?? 'shared',
            kitchenStation: edit.kitchenStation ?? item.kitchenStation,
            availabilityWindows: edit.availabilityWindows ?? ['all_day'],
            sortOrder: edit.sortOrder ?? 0,
            featured: edit.featured ?? false,
          },
        });
        if (created.stockMode === 'outlet')
          await this.ensureStock(tx, propertyId, item.id, outletId);
        changed = true;
        continue;
      }
      if (edit.isAvailable === true && !assigned)
        throw new BadRequestException('An unassigned outlet cannot be made available');
      if (
        binding.supplyLocation &&
        edit.stockMode !== undefined &&
        edit.stockMode !== binding.stockMode
      )
        throw new BadRequestException(
          'Restore the default stock source in Store & Inventory before switching stock mode.',
        );
      const data: Prisma.OutletMenuItemUpdateManyMutationInput = {};
      for (const key of [
        'isAvailable',
        'stockMode',
        'kitchenStation',
        'availabilityWindows',
        'featured',
        'sortOrder',
      ] as const) {
        const value = edit[key];
        if (value !== undefined && !equal(value, binding[key]))
          Object.assign(data, { [key]: value });
      }
      if (edit.priceMode !== undefined) {
        if (edit.priceMode === 'default' && binding.currency !== currency)
          throw new BadRequestException(
            'Only outlets priced in the hotel base currency can inherit its default price',
          );
        const price = edit.priceMode === 'custom' ? edit.priceMinor : nextItem.basePriceMinor;
        if (price === null || price === undefined)
          throw new BadRequestException('Set a product default price before inheriting it');
        const override = edit.priceMode === 'custom' ? price : null;
        if (binding.priceSource !== edit.priceMode) data.priceSource = edit.priceMode;
        if (binding.priceOverrideMinor !== override) data.priceOverrideMinor = override;
        if (binding.priceMinor !== price) data.priceMinor = price;
      } else if (
        patch.basePriceMinor !== undefined &&
        binding.currency === currency &&
        productPriceMode(item, binding) === 'default' &&
        binding.priceMinor !== patch.basePriceMinor
      ) {
        data.priceMinor = patch.basePriceMinor;
      }
      if (!Object.keys(data).length) continue;
      const result = await tx.outletMenuItem.updateMany({
        where: { id: binding.id, revision: binding.revision },
        data: { ...data, revision: { increment: 1 } },
      });
      if (result.count !== 1) throw conflict();
      if (edit.stockMode === 'outlet' && binding.stockMode !== 'outlet')
        await this.ensureStock(tx, propertyId, item.id, outletId);
      changed = true;
    }
    const productData: Prisma.MenuItemUpdateManyMutationInput = {};
    if (costPriceMinor !== undefined && costPriceMinor !== item.costPriceMinor)
      productData.costPriceMinor = costPriceMinor;
    if (patch.basePriceMinor !== undefined && patch.basePriceMinor !== item.basePriceMinor)
      productData.basePriceMinor = patch.basePriceMinor;
    if (
      desired !== undefined &&
      (item.catalogAssignmentMode !== 'selected' ||
        !equal([...item.catalogOutletIds].sort(), desired))
    ) {
      productData.catalogAssignmentMode = 'selected';
      productData.catalogOutletIds = desired;
    }
    if (!changed && !Object.keys(productData).length) return false;
    const productResult = await tx.menuItem.updateMany({
      where: { id: item.id, propertyId, revision: item.revision },
      data: { ...productData, revision: { increment: 1 } },
    });
    if (productResult.count !== 1) throw conflict();
    const after = await tx.menuItem.findUniqueOrThrow({
      where: { id: item.id },
      include: { outletMenuItems: true },
    });
    await tx.auditLog.create({
      data: {
        propertyId,
        actorId,
        actorType: 'staff',
        action: 'catalog.workspace.updated',
        targetType: 'menu_item',
        targetId: item.id,
        before,
        after: snapshot(after, after.outletMenuItems),
      },
    });
    return true;
  }

  private ensureStock(
    tx: Prisma.TransactionClient,
    propertyId: string,
    menuItemId: string,
    outletId: string,
  ) {
    return tx.stockBalance.upsert({
      where: { menuItemId_locationKey: { menuItemId, locationKey: outletId } },
      create: { propertyId, menuItemId, locationKey: outletId },
      update: {},
    });
  }
}
