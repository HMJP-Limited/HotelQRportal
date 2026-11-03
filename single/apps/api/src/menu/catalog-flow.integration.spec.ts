import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { EU14_ALLERGENS } from '@hotelqr/contracts';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import {
  AdminOutletMenuService,
  AdminPropertyService,
  AdminQrService,
} from '../admin/admin.services.js';
import { CartService } from '../cart/cart.service.js';
import { PricingService } from '../cart/pricing.service.js';
import { MenuService } from './menu.service.js';
import { SessionService } from '../session/session.service.js';
import { StaffService } from '../staff/staff.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const signingSecret = `integration-qr-secret-${randomUUID()}-${randomUUID()}`;
const config = new ConfigService({
  nodeEnv: 'test',
  qr: { signingSecret },
  hotel: {
    guestOrigin: 'https://order.integration.invalid',
    guestLanguages: ['en', 'pcm'],
  },
});

let propertyA: string;
let propertyB: string;
let outletA: string;
let outletB: string;
let bindingA: string;
let bindingB: string;
let session: GuestSessionData;
let printedUrl: string;

describe('M-1 catalog → QR → signed session → menu acceptance', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const [a, b] = await Promise.all([
      prisma.property.create({
        data: {
          name: `Integration Hotel A ${marker}`,
          timeZone: 'Africa/Lagos',
          reservationUrl: 'https://booking.integration.invalid/hotel-a',
          branding: {
            primaryColor: '#155e45',
            primaryForegroundColor: '#ffffff',
            accentColor: '#b8832f',
            surfaceColor: '#f3f1e9',
            logoUrl: null,
            heroImageUrl: null,
          },
        },
      }),
      prisma.property.create({
        data: { name: `Integration Hotel B ${marker}`, timeZone: 'Europe/London' },
      }),
    ]);
    propertyA = a.id;
    propertyB = b.id;
    const [oa, ob] = await Promise.all([
      prisma.outlet.create({
        data: {
          propertyId: a.id,
          nameI18n: { en: 'Palm Restaurant', pcm: 'Palm Food Place' },
          type: 'lobby_bar',
          daypartConfig: [{ daypart: 'all_day', start: '00:00', end: '00:00' }],
        },
      }),
      prisma.outlet.create({
        data: {
          propertyId: b.id,
          nameI18n: { en: 'Other Hotel Restaurant' },
          type: 'restaurant',
        },
      }),
    ]);
    outletA = oa.id;
    outletB = ob.id;

    const [itemA, itemB] = await Promise.all([
      prisma.menuItem.create({
        data: {
          propertyId: a.id,
          sku: `JOLLOF-${marker}`,
          baseNameI18n: { en: 'Jollof rice' },
          baseDescI18n: { en: 'Smoky party jollof' },
          allergenTags: ['peanuts'],
          dietaryTags: ['vegan'],
          translations: {
            create: {
              language: 'pcm',
              name: 'Party jollof',
              description: 'Jollof wey get correct smoke',
              allergenDisclosure: 'E get groundnut',
              status: 'approved',
              reviewedBy: 'integration-reviewer',
              reviewedAt: new Date(),
            },
          },
        },
      }),
      prisma.menuItem.create({
        data: {
          propertyId: b.id,
          sku: `PRIVATE-${marker}`,
          baseNameI18n: { en: 'Other hotel private dish' },
          baseDescI18n: { en: 'Must never cross the boundary' },
          allergenTags: [],
          dietaryTags: [],
        },
      }),
    ]);
    const [ba, bb] = await Promise.all([
      prisma.outletMenuItem.create({
        data: {
          outletId: oa.id,
          menuItemId: itemA.id,
          priceMinor: 1_250_000,
          availabilityWindows: ['all_day'],
        },
      }),
      prisma.outletMenuItem.create({
        data: {
          outletId: ob.id,
          menuItemId: itemB.id,
          priceMinor: 900_000,
          availabilityWindows: ['all_day'],
        },
      }),
    ]);
    bindingA = ba.id;
    bindingB = bb.id;

    const qrService = new AdminQrService(prisma, config);
    const batch = await qrService.generateBatch({
      outletId: oa.id,
      type: 'outlet',
      placement: 'table_tent',
    });
    printedUrl = batch.cards[0]!.url;
    const signedRef = new URL(printedUrl).pathname.split('/').pop()!;
    const created = await new SessionService(prisma, config).createSession(
      { qrToken: signedRef },
      'pcm,en;q=0.8',
    );
    session = {
      id: created.guestSessionId,
      propertyId: created.propertyId,
      outletId: created.outletId,
      roomId: created.roomId,
      tableId: created.tableId,
      deviceLanguage: created.language,
      displayCurrency: created.context.displayCurrency,
    };
  });

  it('FR-GS-001/003 binds the signed QR to the right property/outlet and language', () => {
    expect(session.propertyId).toBe(propertyA);
    expect(session.outletId).toBe(outletA);
    expect(session.deviceLanguage).toBe('pcm');
    expect(session).toMatchObject({ propertyId: propertyA });
  });

  it('V1 persists an enabled display currency without changing base menu amounts', async () => {
    const admin = new AdminPropertyService(prisma);
    await admin.update(propertyA, {
      branding: {
        logoUrl: 'https://assets.integration.invalid/logo.png',
        heroImageUrl: null,
        primaryColor: '#155e45',
        primaryForegroundColor: '#ffffff',
        accentColor: '#b8832f',
        surfaceColor: '#f3f1e9',
      },
    });
    await admin.updateCurrencyDisplay(propertyA, { rates: { USD: '0.00063' } }, 'integration');
    const sessionService = new SessionService(prisma, config);
    const context = await sessionService.updateCurrency(session.id, 'USD');
    session.displayCurrency = context.displayCurrency;
    expect(context).toMatchObject({
      baseCurrency: 'NGN',
      displayCurrency: 'USD',
      displayRate: '0.00063',
      reservationHandoffAvailable: true,
      branding: { logoUrl: 'https://assets.integration.invalid/logo.png' },
    });
    const menu = await new MenuService(prisma, config).getOutletMenu(session, 'en');
    expect(menu.context.displayCurrency).toBe('USD');
    expect(menu.items[0]?.regularPriceMinor).toBe('1250000');
  });

  it('FR-CM-001/004/006 returns only reviewed, localized data from that outlet', async () => {
    const menu = await new MenuService(prisma, config).getOutletMenu(session, 'pcm');
    expect(menu.outletName).toBe('Palm Food Place');
    expect(menu.allergenPolicy).toEqual({ standard: 'eu14', tags: EU14_ALLERGENS });
    expect(menu.items).toHaveLength(1);
    expect(menu.items[0]).toMatchObject({
      id: bindingA,
      name: 'Party jollof',
      allergenDisclosure: 'E get groundnut',
      allergenTags: ['peanuts'],
      dietaryTags: ['vegan'],
    });
    expect(JSON.stringify(menu)).not.toContain('Other hotel private dish');
  });

  it('FR-CM-005 applies allergen exclusion and dietary matching', async () => {
    const service = new MenuService(prisma, config);
    expect((await service.getOutletMenu(session, 'en', ['peanuts'])).items).toHaveLength(0);
    expect((await service.getOutletMenu(session, 'en', [], ['vegan'])).items).toHaveLength(1);
    expect((await service.getOutletMenu(session, 'en', [], ['halal'])).items).toHaveLength(0);
  });

  it('NFR-SEC-007 rejects cross-property item-detail lookup', async () => {
    await expect(
      new MenuService(prisma, config).getMenuItemDetail(session, bindingB, 'en'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('V1 resolves active promotional pricing and outlet-scoped cross-sells end to end', async () => {
    const targetItem = await prisma.menuItem.create({
      data: {
        propertyId: propertyA,
        sku: `DRINK-${marker}`,
        baseNameI18n: { en: 'Chapman', pcm: 'Chapman' },
        baseDescI18n: { en: 'Chilled fruit drink' },
        allergenTags: [],
        dietaryTags: ['vegan'],
      },
    });
    const target = await prisma.outletMenuItem.create({
      data: {
        outletId: outletA,
        menuItemId: targetItem.id,
        priceMinor: 400_000,
        availabilityWindows: ['all_day'],
      },
    });
    const admin = new AdminOutletMenuService(prisma);
    const promotion = await admin.createPromotion(bindingA, {
      nameI18n: { en: 'Lunch special', pcm: 'Afternoon special' },
      priceMinor: 1_000_000,
      startsAt: null,
      endsAt: null,
      daysOfWeek: [],
      dailyStart: null,
      dailyEnd: null,
      priority: 1,
      isActive: true,
    });
    await admin.createRecommendation(bindingA, {
      targetOutletMenuItemId: target.id,
      type: 'cross_sell',
      sortOrder: 0,
    });
    await expect(
      admin.createRecommendation(bindingA, {
        targetOutletMenuItemId: bindingB,
        type: 'upsell',
        sortOrder: 0,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const service = new MenuService(prisma, config);
    const menu = await service.getOutletMenu(session, 'en');
    expect(menu.items.find((item) => item.id === bindingA)).toMatchObject({
      priceMinor: '1000000',
      regularPriceMinor: '1250000',
      promotion: { id: promotion.id, name: 'Lunch special' },
    });
    const detail = await service.getMenuItemDetail(session, bindingA, 'en');
    expect(detail.recommendations).toMatchObject([
      {
        type: 'cross_sell',
        item: { id: target.id, name: 'Chapman', priceMinor: '400000' },
      },
    ]);

    const cart = await new CartService(prisma, new PricingService(config)).addItem(
      session.id,
      outletA,
      {
        outletMenuItemId: bindingA,
        quantity: 1,
        selectedModifiers: [],
        notes: null,
        allergenAcknowledgements: [],
      },
    );
    expect(cart.items[0]).toMatchObject({ unitPriceMinor: '1000000', linePriceMinor: '1000000' });
  });

  it('V1 assigns kitchen stations and applies only bounded daypart overrides', async () => {
    const admin = new AdminOutletMenuService(prisma);
    await admin.update(bindingA, { kitchenStation: 'hot' });
    const staff = new StaffService(
      prisma,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
    await staff.setDaypartOverride(
      outletA,
      'dinner',
      new Date(Date.now() + 60 * 60_000).toISOString(),
    );
    const detail = await new MenuService(prisma, config).getMenuItemDetail(session, bindingA, 'en');
    const menu = await new MenuService(prisma, config).getOutletMenu(session, 'en');
    expect(detail.kitchenStation).toBe('hot');
    expect(menu.daypart).toBe('dinner');
    await staff.clearDaypartOverride(outletA);
    await expect(
      prisma.outlet.findUniqueOrThrow({ where: { id: outletA } }),
    ).resolves.toMatchObject({
      daypartOverride: null,
      daypartOverrideUntil: null,
    });
  });

  it('FR-AC-005 emits a real PDF and FR-AC-006 keeps the printed URL valid after rotation', async () => {
    const qrService = new AdminQrService(prisma, config);
    const activeBefore = await prisma.qrToken.findFirstOrThrow({
      where: { outletId: outletA, status: 'active' },
    });
    await expect(qrService.renderPdf([outletA], [activeBefore.id])).rejects.toMatchObject({
      status: 400,
    });
    const pdf = await qrService.renderPdf(outletA, [activeBefore.id]);
    expect(Buffer.from(pdf.bytes).subarray(0, 5).toString()).toBe('%PDF-');

    await qrService.rotateOutletTokens(outletA);
    const activeAfter = await prisma.qrToken.findFirstOrThrow({
      where: { outletId: outletA, status: 'active' },
    });
    expect(activeAfter.id).not.toBe(activeBefore.id);
    expect(activeAfter.publicRef).toBe(activeBefore.publicRef);

    const signedRef = new URL(printedUrl).pathname.split('/').pop()!;
    const rotatedSession = await new SessionService(prisma, config).createSession(
      { qrToken: signedRef },
      'en',
    );
    expect(rotatedSession.outletId).toBe(outletA);
  });

  afterAll(async () => {
    const outletIds = [outletA, outletB].filter((id): id is string => Boolean(id));
    const propertyIds = [propertyA, propertyB].filter((id): id is string => Boolean(id));

    if (outletIds.length === 0 || propertyIds.length === 0) {
      await prisma.$disconnect();
      return;
    }
    await prisma.cartItem.deleteMany({
      where: { cart: { guestSession: { outletId: { in: outletIds } } } },
    });
    await prisma.cart.deleteMany({
      where: { guestSession: { outletId: { in: outletIds } } },
    });
    await prisma.consentRecord.deleteMany({
      where: { guestSession: { outletId: { in: outletIds } } },
    });
    await prisma.guestSession.deleteMany({ where: { outletId: { in: outletIds } } });
    await prisma.qrToken.deleteMany({ where: { outletId: { in: outletIds } } });
    await prisma.outletMenuItem.deleteMany({ where: { outletId: { in: outletIds } } });
    const items = await prisma.menuItem.findMany({
      where: { propertyId: { in: propertyIds } },
      select: { id: true },
    });
    await prisma.menuItemTranslation.deleteMany({
      where: { menuItemId: { in: items.map((item) => item.id) } },
    });
    await prisma.menuItem.deleteMany({ where: { id: { in: items.map((item) => item.id) } } });
    await prisma.outlet.deleteMany({ where: { id: { in: outletIds } } });
    await prisma.property.deleteMany({ where: { id: { in: propertyIds } } });
    await prisma.$disconnect();
  });
});
