import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { CreateMenuItemSchema } from '@hotelqr/contracts';
import { AdminMenuItemService, AdminOutletService } from '../admin/admin.services.js';
import { CatalogService } from './catalog.service.js';
import {
  canSellProduct,
  reserveOrderStock,
  settleOrderStock,
  expireUnpaidStock,
} from './catalog-inventory.js';
import { MenuService } from '../menu/menu.service.js';

const prisma = new PrismaClient();
const service = new CatalogService(
  prisma,
  new ConfigService({ hotel: { guestOrigin: 'https://order.example.test' } }),
);
const products = new AdminMenuItemService(prisma);
let propertyId: string, foreignId: string, itemId: string, outletA: string, outletB: string;
const actor = randomUUID();

async function binding(outletId: string) {
  return prisma.outletMenuItem.findUniqueOrThrow({
    where: { outletId_menuItemId: { outletId, menuItemId: itemId } },
  });
}
async function makeOrder(outletId: string, quantity = 1) {
  const product = await binding(outletId);
  return prisma.order.create({
    data: {
      propertyId,
      outletId,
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
          outletMenuItemId: product.id,
          menuItemSnapshot: { name: 'Test product' },
          quantity,
          unitPriceMinor: 100000,
          linePriceMinor: 100000 * quantity,
          status: 'pending',
        },
      },
    },
    include: { items: true },
  });
}
async function reserve(orderId: string) {
  for (let i = 0; ; i++) {
    try {
      return await prisma.$transaction((tx) => reserveOrderStock(tx, orderId), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2034' ||
        i === 4
      )
        throw error;
    }
  }
}
async function adjust(quantity: number, locationKey = 'shared') {
  const balance = await prisma.stockBalance.findUnique({
    where: { menuItemId_locationKey: { menuItemId: itemId, locationKey } },
  });
  return service.adjust(
    itemId,
    {
      locationKey,
      kind: 'adjustment',
      quantity,
      reason: 'Inventory integration count',
      expectedRevision: balance?.revision ?? 0,
      idempotencyKey: randomUUID(),
    },
    actor,
  );
}

describe.sequential('Shared product catalogue and inventory', () => {
  beforeAll(async () => {
    const property = await prisma.property.create({ data: { name: 'Catalogue acceptance' } });
    propertyId = property.id;
    const foreign = await prisma.property.create({ data: { name: 'Unrelated catalogue' } });
    foreignId = foreign.id;
    const a = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
    });
    outletA = a.id;
    const b = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Pool' }, type: 'pool_bar' },
    });
    outletB = b.id;
    const item = await products.create(
      CreateMenuItemSchema.parse({
        propertyId,
        sku: randomUUID(),
        baseNameI18n: { en: 'Shared drink' },
        basePriceMinor: 100000,
      }),
      actor,
    );
    itemId = item.id;
  });
  afterAll(() => prisma.$disconnect());
  it('assigns all outlets, including future outlets, without duplicating product records', async () => {
    expect(await prisma.outletMenuItem.count({ where: { menuItemId: itemId } })).toBe(2);
    const third = await new AdminOutletService(prisma).create({
      propertyId,
      nameI18n: { en: 'Lobby' },
      type: 'lobby_bar',
    } as never);
    expect(
      await prisma.outletMenuItem.findUnique({
        where: { outletId_menuItemId: { outletId: third.id, menuItemId: itemId } },
      }),
    ).toMatchObject({ priceMinor: 100000 });
  });
  it('keeps outlet price overrides when shared prices and product details change', async () => {
    const b = await binding(outletB);
    await service.outletSettings(
      itemId,
      {
        outletId: outletB,
        priceOverrideMinor: 140000,
        stockMode: 'shared',
        expectedRevision: b.revision,
      },
      actor,
    );
    const item = await products.getById(itemId);
    await products.update(
      itemId,
      {
        basePriceMinor: 120000,
        costPriceMinor: 60000,
        packageSize: '330 ml',
        expectedRevision: item.revision,
      },
      actor,
    );
    expect(await binding(outletA)).toMatchObject({ priceMinor: 120000, priceOverrideMinor: null });
    expect(await binding(outletB)).toMatchObject({
      priceMinor: 140000,
      priceOverrideMinor: 140000,
    });
    await expect(
      products.update(itemId, { brand: 'Stale edit', expectedRevision: item.revision }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('restricts an entry to one outlet and rejects foreign outlet assignments', async () => {
    const foreign = await prisma.outlet.create({
      data: { propertyId: foreignId, nameI18n: { en: 'Foreign' }, type: 'restaurant' },
    });
    await expect(products.update(itemId, { catalogOutletId: foreign.id })).rejects.toMatchObject({
      status: 400,
    });
    const item = await products.update(itemId, { catalogOutletId: outletA });
    expect(canSellProduct(item, outletB)).toBe(false);
    expect(await binding(outletB)).toMatchObject({ isAvailable: true });
    await expect(
      service.outletSettings(
        itemId,
        { outletId: outletB, priceOverrideMinor: null, stockMode: 'outlet', expectedRevision: 0 },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await products.update(itemId, { catalogOutletId: null });
  });
  it('blocks publishing unresolved entries and permits clearing missing costs', async () => {
    await expect(
      products.update(itemId, { reviewRequired: true, isActive: true }),
    ).rejects.toMatchObject({ status: 400 });
    await products.update(itemId, {
      reviewRequired: true,
      reviewNote: 'Confirm variant',
      isActive: false,
      costPriceMinor: null,
    });
    expect(await binding(outletA)).toMatchObject({ isAvailable: true });
    expect(canSellProduct(await products.getById(itemId), outletA)).toBe(false);
    await products.update(itemId, { reviewRequired: false, reviewNote: null, isActive: true });
  });
  it('records opening stock exactly once and rejects reused identifiers with different inputs', async () => {
    const input = {
      locationKey: 'shared',
      kind: 'receipt' as const,
      quantity: 5,
      reason: 'Opening stock count',
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
    };
    const one = await service.adjust(itemId, input, actor);
    const two = await service.adjust(itemId, input, actor);
    expect(one).toMatchObject({ onHand: 5, reserved: 0 });
    expect(two.onHand).toBe(5);
    await expect(service.adjust(itemId, { ...input, quantity: 6 }, actor)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      service.adjust(itemId, { ...input, quantity: -1, idempotencyKey: randomUUID() }, actor),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('prevents competing outlets from overselling the same stock', async () => {
    await adjust(-4);
    const [a, b] = await Promise.all([makeOrder(outletA), makeOrder(outletB)]);
    const results = await Promise.allSettled([reserve(a.id), reserve(b.id)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const balance = await prisma.stockBalance.findUniqueOrThrow({
      where: { menuItemId_locationKey: { menuItemId: itemId, locationKey: 'shared' } },
    });
    expect(balance).toMatchObject({ onHand: 1, reserved: 1 });
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed?.status === 'rejected' && failed.reason.status).toBe(409);
    const winner = results[0].status === 'fulfilled' ? a : b;
    await prisma.$transaction((tx) => settleOrderStock(tx, winner.id, 'release', actor));
    await prisma.$transaction((tx) => settleOrderStock(tx, winner.id, 'release', actor));
    expect((await service.stock(itemId))[0]).toMatchObject({ onHand: 1, reserved: 0 });
  });
  it('deducts stock once on fulfillment and does not restock a financial refund', async () => {
    const order = await makeOrder(outletA);
    await reserve(order.id);
    await reserve(order.id);
    await expect(adjust(-1)).rejects.toMatchObject({ status: 409 });
    await prisma.$transaction((tx) => settleOrderStock(tx, order.id, 'fulfill', actor));
    await prisma.$transaction((tx) => settleOrderStock(tx, order.id, 'fulfill', actor));
    await prisma.$transaction((tx) => settleOrderStock(tx, order.id, 'release', actor));
    expect((await service.stock(itemId))[0]).toMatchObject({ onHand: 0, reserved: 0 });
  });
  it('uses independent outlet stock and retains the original pool for existing reservations', async () => {
    const b = await binding(outletB);
    await service.outletSettings(
      itemId,
      {
        outletId: outletB,
        priceOverrideMinor: null,
        stockMode: 'outlet',
        expectedRevision: b.revision,
      },
      actor,
    );
    await adjust(3, outletB);
    const order = await makeOrder(outletB, 2);
    await reserve(order.id);
    const current = await binding(outletB);
    await service.outletSettings(
      itemId,
      {
        outletId: outletB,
        priceOverrideMinor: null,
        stockMode: 'shared',
        expectedRevision: current.revision,
      },
      actor,
    );
    await prisma.$transaction((tx) => settleOrderStock(tx, order.id, 'fulfill', actor));
    expect(
      await prisma.stockBalance.findUnique({
        where: { menuItemId_locationKey: { menuItemId: itemId, locationKey: outletB } },
      }),
    ).toMatchObject({ onHand: 1, reserved: 0 });
    expect(
      await prisma.stockBalance.findUnique({
        where: { menuItemId_locationKey: { menuItemId: itemId, locationKey: 'shared' } },
      }),
    ).toMatchObject({ onHand: 0, reserved: 0 });
  });
  it('shows sold-out stock and enforces outlet restrictions in the real guest menu', async () => {
    const menus = new MenuService(
      prisma,
      new ConfigService({
        hotel: {
          guestLanguages: ['en'],
          defaultLanguage: 'en',
          guestOrigin: 'https://order.example.test',
        },
      }),
    );
    const session = {
      id: randomUUID(),
      propertyId,
      outletId: outletA,
      roomId: null,
      tableId: null,
      deviceLanguage: 'en',
      displayCurrency: null,
    };
    const menu = await menus.getOutletMenu(session as never, 'en');
    expect(menu.items.find((entry) => entry.menuItemId === itemId)?.available).toBe(false);
    expect(menu.items.find((entry) => entry.menuItemId === itemId)?.description).toBe('330 ml');
    await products.update(itemId, { catalogOutletId: outletA });
    const b = await binding(outletB);
    await prisma.outletMenuItem.update({ where: { id: b.id }, data: { isAvailable: true } });
    const foreignMenu = await menus.getOutletMenu({ ...session, outletId: outletB } as never, 'en');
    expect(foreignMenu.items.some((entry) => entry.menuItemId === itemId)).toBe(false);
    await expect(
      menus.getMenuItemDetail({ ...session, outletId: outletB } as never, b.id, 'en'),
    ).rejects.toMatchObject({ status: 404 });
    await products.update(itemId, { catalogOutletId: null });
  });
  it('expires abandoned unfunded holds while preserving unresolved PSP payments', async () => {
    await adjust(4);
    const abandoned = await makeOrder(outletA),
      pending = await makeOrder(outletB);
    const old = new Date(Date.now() - 3600000);
    await prisma.order.updateMany({
      where: { id: { in: [abandoned.id, pending.id] } },
      data: { status: 'cart_pending', paymentMethod: 'card', placedAt: old },
    });
    await reserve(abandoned.id);
    await reserve(pending.id);
    await prisma.stockReservation.updateMany({
      where: { orderId: { in: [abandoned.id, pending.id] } },
      data: { createdAt: old },
    });
    await prisma.payment.create({
      data: {
        orderId: pending.id,
        idempotencyKey: randomUUID(),
        amountMinor: 100000,
        currency: 'NGN',
        method: 'card',
        provider: 'paystack',
        status: 'pending',
      },
    });
    expect(await expireUnpaidStock(prisma)).toBeGreaterThanOrEqual(1);
    expect(await prisma.order.findUnique({ where: { id: abandoned.id } })).toMatchObject({
      status: 'cancelled',
    });
    expect(await prisma.order.findUnique({ where: { id: pending.id } })).toMatchObject({
      status: 'cart_pending',
    });
    await prisma.$transaction((tx) => settleOrderStock(tx, pending.id, 'release'));
  });
  it('stores normalized replaceable images, rejects unsafe content and stale image saves', async () => {
    const image = await sharp({
      create: { width: 24, height: 24, channels: 3, background: '#224466' },
    })
      .png()
      .toBuffer();
    const item = await products.getById(itemId);
    const saved = await service.uploadImage(
      itemId,
      {
        data: image.toString('base64'),
        expectedRevision: item.revision,
        sourceUrl: 'https://example.test/product',
      },
      actor,
    );
    expect(saved.imageUrl).toMatch(/\/catalog\/images\/.*\/[a-f0-9]{64}\.webp$/);
    const hash = saved.imageUrl.split('/').at(-1)!.slice(0, -5);
    expect((await sharp(await service.image(itemId, hash)).metadata()).format).toBe('webp');
    await expect(
      service.uploadImage(
        itemId,
        { data: image.toString('base64'), expectedRevision: item.revision },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.uploadImage(
        itemId,
        {
          data: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64'),
          expectedRevision: saved.revision,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      prisma.stockMovement.updateMany({ where: { propertyId }, data: { reason: 'Tamper' } }),
    ).rejects.toThrow(/append-only/);
  });
});
