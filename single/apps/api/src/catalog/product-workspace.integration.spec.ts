import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import {
  CreateMenuItemSchema,
  ProductWorkspaceUpdateSchema,
  type ProductWorkspaceProduct,
} from '@hotelqr/contracts';
import {
  AdminMenuItemService,
  AdminOutletService,
  AdminOutletMenuService,
} from '../admin/admin.services.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ProductWorkspaceService } from './product-workspace.service.js';
import { canSellProduct, reserveOrderStock, settleOrderStock } from './catalog-inventory.js';
import { MenuService } from '../menu/menu.service.js';
import { CatalogService } from './catalog.service.js';

const prisma = new PrismaClient();
const service = new ProductWorkspaceService(prisma);
const products = new AdminMenuItemService(prisma);
const actor = (propertyId: string, role = 'property_admin'): StaffUserData => ({
  id: randomUUID(),
  email: 'workspace@example.test',
  name: 'Workspace test',
  propertyId,
  roles: [{ propertyId, role }],
});
async function fixture(managed = true) {
  const property = await prisma.property.create({ data: { name: 'Product Studio integration' } });
  const outlets = await Promise.all(
    ['Restaurant', 'Rooms', 'Pool'].map((name) =>
      prisma.outlet.create({
        data: { propertyId: property.id, nameI18n: { en: name }, type: 'restaurant' },
      }),
    ),
  );
  const item = await products.create(
    CreateMenuItemSchema.parse({
      propertyId: property.id,
      sku: randomUUID(),
      baseNameI18n: { en: 'Malta Guinness' },
      catalogManaged: managed,
      basePriceMinor: managed ? 100000 : null,
      stockTracked: true,
    }),
  );
  if (!managed)
    for (const [index, outlet] of outlets.entries())
      await prisma.outletMenuItem.create({
        data: {
          menuItemId: item.id,
          outletId: outlet.id,
          priceMinor: 120000 + index * 10000,
          currency: 'NGN',
          availabilityWindows: ['all_day'],
        },
      });
  return { property, outlets, item, actor: actor(property.id) };
}
async function patch(id: string): Promise<ProductWorkspaceProduct> {
  const item = await products.getById(id);
  return {
    menuItemId: id,
    expectedRevision: item.revision,
    outlets: item.outletMenuItems.map((binding) => ({
      outletId: binding.outletId,
      expectedRevision: binding.revision,
    })),
  };
}
async function binding(menuItemId: string, outletId: string) {
  return prisma.outletMenuItem.findUniqueOrThrow({
    where: { outletId_menuItemId: { menuItemId, outletId } },
  });
}
afterAll(() => prisma.$disconnect());

describe.sequential('Product Studio and Bulk Pricing preservation', () => {
  it('preserves independent availability, routing, windows, currency and revisions on shared metadata saves', async () => {
    const f = await fixture();
    const before = await prisma.outletMenuItem.update({
      where: { id: (await binding(f.item.id, f.outlets[0].id)).id },
      data: {
        isAvailable: false,
        kitchenStation: 'bar',
        availabilityWindows: ['dinner'],
        featured: true,
        sortOrder: 17,
        currency: 'USD',
        priceMinor: 1000,
      },
    });
    await products.update(f.item.id, { brand: 'Guinness', expectedRevision: f.item.revision });
    expect(await binding(f.item.id, f.outlets[0].id)).toEqual(before);
    await products.update(f.item.id, { isActive: false });
    await products.update(f.item.id, { isActive: true });
    expect(await binding(f.item.id, f.outlets[0].id)).toEqual(before);
    const removed = await binding(f.item.id, f.outlets[2].id);
    await prisma.outletMenuItem.delete({ where: { id: removed.id } });
    await products.update(f.item.id, { packageSize: '330 ml' });
    expect(
      await prisma.outletMenuItem.count({
        where: { menuItemId: f.item.id, outletId: removed.outletId },
      }),
    ).toBe(0);
  });

  it('updates inherited default prices atomically while preserving custom prices, foreign currencies and stock', async () => {
    const f = await fixture();
    await prisma.outletMenuItem.update({
      where: { id: (await binding(f.item.id, f.outlets[1].id)).id },
      data: { priceOverrideMinor: 180000, priceMinor: 180000, isAvailable: false },
    });
    await prisma.outletMenuItem.update({
      where: { id: (await binding(f.item.id, f.outlets[2].id)).id },
      data: { currency: 'USD', priceMinor: 1200 },
    });
    const inventory = await prisma.stockBalance.findMany({ where: { menuItemId: f.item.id } });
    const beforeCustom = await binding(f.item.id, f.outlets[1].id),
      beforeForeign = await binding(f.item.id, f.outlets[2].id);
    const result = await service.update(
      {
        propertyId: f.property.id,
        products: [{ ...(await patch(f.item.id)), basePriceMinor: 150000 }],
      },
      f.actor,
    );
    expect(result.updatedProducts).toBe(1);
    expect(await binding(f.item.id, f.outlets[0].id)).toMatchObject({
      priceMinor: 150000,
      revision: 1,
    });
    expect(await binding(f.item.id, f.outlets[1].id)).toEqual(beforeCustom);
    expect(await binding(f.item.id, f.outlets[2].id)).toEqual(beforeForeign);
    expect(await prisma.stockBalance.findMany({ where: { menuItemId: f.item.id } })).toEqual(
      inventory,
    );
    expect(await service.history(f.item.id, f.actor)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'catalog.workspace.updated',
          before: expect.objectContaining({ basePriceMinor: 100000 }),
          after: expect.objectContaining({ basePriceMinor: 150000 }),
        }),
      ]),
    );
  });

  it('rejects stale default-impact reviews even when only a legacy outlet editor changed', async () => {
    const f = await fixture(),
      before = await patch(f.item.id);
    const current = await binding(f.item.id, f.outlets[0].id);
    await prisma.outletMenuItem.update({
      where: { id: current.id },
      data: { priceMinor: 150000, priceOverrideMinor: 150000, revision: { increment: 1 } },
    });
    await expect(
      service.update(
        { propertyId: f.property.id, products: [{ ...before, basePriceMinor: 160000 }] },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect((await products.getById(f.item.id)).basePriceMinor).toBe(100000);
    await expect(
      service.update(
        {
          propertyId: f.property.id,
          products: [
            { menuItemId: f.item.id, expectedRevision: f.item.revision, basePriceMinor: 160000 },
          ],
        },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rolls back every product when a later bulk edit conflicts', async () => {
    const f = await fixture();
    const second = await products.create(
      CreateMenuItemSchema.parse({
        propertyId: f.property.id,
        sku: randomUUID(),
        baseNameI18n: { en: 'Water' },
        basePriceMinor: 50000,
      }),
    );
    const patches = [await patch(f.item.id), await patch(second.id)].sort((a, b) =>
      a.menuItemId.localeCompare(b.menuItemId),
    );
    patches[0].basePriceMinor = 200000;
    patches[1].basePriceMinor = 250000;
    patches[1].expectedRevision += 1;
    const before = await prisma.menuItem.findMany({
      where: { propertyId: f.property.id },
      include: { outletMenuItems: true },
    });
    await expect(
      service.update({ propertyId: f.property.id, products: patches }, f.actor),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await prisma.menuItem.findMany({
        where: { propertyId: f.property.id },
        include: { outletMenuItems: true },
      }),
    ).toEqual(before);
    expect(
      await prisma.auditLog.count({
        where: { propertyId: f.property.id, action: 'catalog.workspace.updated' },
      }),
    ).toBe(0);
  });

  it('detects an outlet removal made after a Studio review when a cart retains the binding', async () => {
    const f = await fixture(),
      draft = await patch(f.item.id);
    const current = await binding(f.item.id, f.outlets[0].id);
    const session = await prisma.guestSession.create({
      data: { outletId: current.outletId, qrToken: randomUUID(), signedTokenHash: randomUUID() },
    });
    await prisma.cart.create({
      data: {
        guestSessionId: session.id,
        outletId: current.outletId,
        items: {
          create: {
            outletMenuItemId: current.id,
            quantity: 1,
            selectedModifiers: [],
            unitPriceMinor: current.priceMinor,
            linePriceMinor: current.priceMinor,
          },
        },
      },
    });
    await new AdminOutletMenuService(prisma).remove(current.id);
    expect(await binding(f.item.id, current.outletId)).toMatchObject({
      isAvailable: false,
      revision: current.revision + 1,
    });
    await expect(
      service.update(
        { propertyId: f.property.id, products: [{ ...draft, basePriceMinor: 170000 }] },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect((await products.getById(f.item.id)).basePriceMinor).toBe(100000);
  });

  it('keeps legacy products and their historical independent prices until inheritance is explicitly selected', async () => {
    const f = await fixture(false);
    const before = await prisma.outletMenuItem.findMany({ where: { menuItemId: f.item.id } });
    await service.update(
      {
        propertyId: f.property.id,
        products: [{ ...(await patch(f.item.id)), basePriceMinor: 150000 }],
      },
      f.actor,
    );
    expect((await products.getById(f.item.id)).catalogManaged).toBe(false);
    expect(await prisma.outletMenuItem.findMany({ where: { menuItemId: f.item.id } })).toEqual(
      before,
    );
    const next = await patch(f.item.id);
    next.outlets = next.outlets!.map((entry) =>
      entry.outletId === f.outlets[0].id ? { ...entry, priceMode: 'default' } : entry,
    );
    await service.update({ propertyId: f.property.id, products: [next] }, f.actor);
    await products.update(f.item.id, { basePriceMinor: 160000 });
    expect(await binding(f.item.id, f.outlets[0].id)).toMatchObject({
      priceSource: 'default',
      priceMinor: 160000,
    });
    expect(await binding(f.item.id, f.outlets[1].id)).toMatchObject({
      priceSource: 'legacy',
      priceMinor: 130000,
    });
  });

  it('preserves legacy prices when old product controls enable catalogue management', async () => {
    const f = await fixture(false);
    await products.update(f.item.id, { catalogManaged: true, basePriceMinor: 150000 });
    expect(await binding(f.item.id, f.outlets[0].id)).toMatchObject({
      priceSource: 'custom',
      priceMinor: 120000,
      priceOverrideMinor: 120000,
    });
    expect(await binding(f.item.id, f.outlets[1].id)).toMatchObject({
      priceSource: 'custom',
      priceMinor: 130000,
    });
  });

  it('unlists selected outlets without deleting bindings or changing pause states, and denies guest access', async () => {
    const f = await fixture();
    const kept = await binding(f.item.id, f.outlets[1].id);
    const result = await service.update(
      {
        propertyId: f.property.id,
        products: [{ ...(await patch(f.item.id)), assignedOutletIds: [f.outlets[0].id] }],
      },
      f.actor,
    );
    expect(await binding(f.item.id, f.outlets[1].id)).toEqual(kept);
    expect(canSellProduct(result.products[0], f.outlets[1].id)).toBe(false);
    expect(canSellProduct(result.products[0], f.outlets[0].id)).toBe(true);
    expect(await new AdminOutletMenuService(prisma).list(f.outlets[1].id)).toHaveLength(0);
    await expect(
      new MenuService(
        prisma,
        new ConfigService({
          hotel: {
            guestLanguages: ['en'],
            defaultLanguage: 'en',
            guestOrigin: 'https://order.example.test',
          },
        }),
      ).getMenuItemDetail(
        {
          id: randomUUID(),
          propertyId: f.property.id,
          outletId: f.outlets[1].id,
          roomId: null,
          tableId: null,
          deviceLanguage: 'en',
          displayCurrency: null,
        },
        kept.id,
        'en',
      ),
    ).rejects.toMatchObject({ status: 404 });
    const newOutlet = await new AdminOutletService(prisma).create({
      propertyId: f.property.id,
      nameI18n: { en: 'New bar' },
      type: 'lobby_bar',
    } as never);
    expect(
      await prisma.outletMenuItem.count({
        where: { menuItemId: f.item.id, outletId: newOutlet.id },
      }),
    ).toBe(0);
    await service.update(
      {
        propertyId: f.property.id,
        products: [{ ...(await patch(f.item.id)), assignedOutletIds: [] }],
      },
      f.actor,
    );
    expect(canSellProduct(await products.getById(f.item.id), f.outlets[0].id)).toBe(false);
    expect(await prisma.outletMenuItem.count({ where: { menuItemId: f.item.id } })).toBe(3);
    await service.update(
      {
        propertyId: f.property.id,
        products: [
          { ...(await patch(f.item.id)), assignedOutletIds: f.outlets.map((outlet) => outlet.id) },
        ],
      },
      f.actor,
    );
    expect(await binding(f.item.id, f.outlets[1].id)).toEqual(kept);
    expect(canSellProduct(await products.getById(f.item.id), f.outlets[1].id)).toBe(true);
    expect(await new AdminOutletMenuService(prisma).list(f.outlets[1].id)).toHaveLength(1);
  });

  it('creates a selected outlet with an explicit price while retaining existing inventory and reservation location', async () => {
    const f = await fixture();
    const original = await binding(f.item.id, f.outlets[0].id);
    const shared = await prisma.stockBalance.update({
      where: { menuItemId_locationKey: { menuItemId: f.item.id, locationKey: 'shared' } },
      data: { onHand: 10 },
    });
    const order = await prisma.order.create({
      data: {
        propertyId: f.property.id,
        outletId: f.outlets[0].id,
        number: randomUUID(),
        status: 'placed',
        currency: 'NGN',
        subtotalMinor: 100000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 100000,
        paymentMethod: 'cash',
        idempotencyKey: randomUUID(),
        items: {
          create: {
            outletMenuItemId: original.id,
            menuItemSnapshot: { name: 'Malta Guinness' },
            quantity: 1,
            unitPriceMinor: 100000,
            linePriceMinor: 100000,
            status: 'pending',
          },
        },
      },
      include: { items: true },
    });
    await prisma.$transaction((tx) => reserveOrderStock(tx, order.id));
    const frozenOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true },
    });
    const beforeStock = await prisma.stockBalance.findUniqueOrThrow({ where: { id: shared.id } });
    const edit = await patch(f.item.id);
    edit.outlets = edit.outlets!.map((entry) =>
      entry.outletId === f.outlets[0].id
        ? { ...entry, stockMode: 'outlet', priceMode: 'custom', priceMinor: 180000 }
        : entry,
    );
    await service.update({ propertyId: f.property.id, products: [edit] }, f.actor);
    expect(await prisma.stockBalance.findUniqueOrThrow({ where: { id: shared.id } })).toEqual(
      beforeStock,
    );
    expect(
      await prisma.stockBalance.findUniqueOrThrow({
        where: { menuItemId_locationKey: { menuItemId: f.item.id, locationKey: f.outlets[0].id } },
      }),
    ).toMatchObject({ onHand: 0, reserved: 0 });
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } }),
    ).toEqual(frozenOrder);
    await prisma.$transaction((tx) => settleOrderStock(tx, order.id, 'fulfill'));
    expect(await prisma.stockBalance.findUniqueOrThrow({ where: { id: shared.id } })).toMatchObject(
      { onHand: 9, reserved: 0 },
    );
    const added = await prisma.outlet.create({
      data: { propertyId: f.property.id, nameI18n: { en: 'Terrace' }, type: 'restaurant' },
    });
    const addPatch = await patch(f.item.id);
    addPatch.assignedOutletIds = [...f.outlets.map((o) => o.id), added.id];
    addPatch.outlets!.push({
      outletId: added.id,
      expectedRevision: null,
      priceMode: 'custom',
      priceMinor: 190000,
      kitchenStation: 'bar',
      availabilityWindows: ['dinner'],
    });
    await service.update({ propertyId: f.property.id, products: [addPatch] }, f.actor);
    expect(await binding(f.item.id, added.id)).toMatchObject({
      priceMinor: 190000,
      priceSource: 'custom',
      kitchenStation: 'bar',
      availabilityWindows: ['dinner'],
    });
  });

  it('rejects foreign outlets, unauthorized groups, cross-hotel products and foreign-currency inheritance', async () => {
    const f = await fixture(),
      other = await fixture();
    await expect(
      service.update(
        { propertyId: f.property.id, products: [await patch(f.item.id)] },
        actor(f.property.id, 'manager'),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.update(
        { propertyId: f.property.id, products: [await patch(f.item.id)] },
        actor(other.property.id),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.update(
        { propertyId: f.property.id, products: [await patch(other.item.id)] },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.history(f.item.id, other.actor)).rejects.toMatchObject({ status: 403 });
    await expect(
      service.update(
        {
          propertyId: f.property.id,
          products: [{ ...(await patch(f.item.id)), assignedOutletIds: [other.outlets[0].id] }],
        },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    const current = await binding(f.item.id, f.outlets[0].id);
    await prisma.outletMenuItem.update({ where: { id: current.id }, data: { currency: 'USD' } });
    await expect(
      service.update(
        {
          propertyId: f.property.id,
          products: [
            {
              menuItemId: f.item.id,
              expectedRevision: f.item.revision,
              outlets: [
                {
                  outletId: current.outletId,
                  expectedRevision: current.revision,
                  priceMode: 'default',
                },
              ],
            },
          ],
        },
        f.actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('preserves revisions and history for a no-op save and serializes competing price updates', async () => {
    const f = await fixture(),
      unchanged = await patch(f.item.id);
    expect(
      (await service.update({ propertyId: f.property.id, products: [unchanged] }, f.actor))
        .updatedProducts,
    ).toBe(0);
    expect((await products.getById(f.item.id)).revision).toBe(f.item.revision);
    const results = await Promise.allSettled(
      [150000, 170000].map((basePriceMinor) =>
        service.update(
          { propertyId: f.property.id, products: [{ ...unchanged, basePriceMinor }] },
          f.actor,
        ),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed?.status === 'rejected' && failed.reason.status).toBe(409);
    expect(
      await prisma.auditLog.count({
        where: { propertyId: f.property.id, action: 'catalog.workspace.updated' },
      }),
    ).toBe(1);
  });

  it('validates duplicate products, ambiguous prices and duplicate outlet assignments before writing', () => {
    const id = randomUUID(),
      outletId = randomUUID();
    const input = {
      propertyId: randomUUID(),
      products: [
        {
          menuItemId: id,
          expectedRevision: 0,
          outlets: [{ outletId, expectedRevision: 0, priceMode: 'custom' as const }],
        },
      ],
    };
    expect(ProductWorkspaceUpdateSchema.safeParse(input).success).toBe(false);
    expect(
      ProductWorkspaceUpdateSchema.safeParse({
        ...input,
        products: [
          { menuItemId: id, expectedRevision: 0 },
          { menuItemId: id, expectedRevision: 0 },
        ],
      }).success,
    ).toBe(false);
    expect(
      ProductWorkspaceUpdateSchema.safeParse({
        ...input,
        products: [
          { menuItemId: id, expectedRevision: 0, assignedOutletIds: [outletId, outletId] },
        ],
      }).success,
    ).toBe(false);
  });

  it('does not inherit a stale master price when an old override editor races a bulk price change', async () => {
    const f = await fixture();
    const outlet = await binding(f.item.id, f.outlets[0].id);
    await prisma.outletMenuItem.update({
      where: { id: outlet.id },
      data: { priceMinor: 130000, priceOverrideMinor: 130000, priceSource: 'custom' },
    });
    const old = new CatalogService(prisma, new ConfigService());
    const draft = await patch(f.item.id);
    const results = await Promise.allSettled([
      old.outletSettings(
        f.item.id,
        {
          outletId: outlet.outletId,
          expectedRevision: outlet.revision,
          priceOverrideMinor: null,
          stockMode: 'shared',
        },
        f.actor.id,
      ),
      service.update(
        { propertyId: f.property.id, products: [{ ...draft, basePriceMinor: 170000 }] },
        f.actor,
      ),
    ]);
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
    for (const result of results)
      if (result.status === 'rejected') expect(result.reason.status).toBe(409);
    const currentProduct = await products.getById(f.item.id),
      currentOutlet = await binding(f.item.id, outlet.outletId);
    if (currentOutlet.priceSource === 'default')
      expect(currentOutlet.priceMinor).toBe(currentProduct.basePriceMinor);
    else expect(currentOutlet.priceMinor).toBe(130000);
  });
});
