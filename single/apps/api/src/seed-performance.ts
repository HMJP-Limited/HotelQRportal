import { PrismaClient } from '@prisma/client';
import {
  createQrPublicRef,
  createQrToken,
  hashQrToken,
  signQrPublicRef,
} from './session/qr-token.js';

const prisma = new PrismaClient();

async function seed() {
  const signingSecret = process.env.QR_SIGNING_SECRET;
  if (!signingSecret) throw new Error('QR_SIGNING_SECRET is required');
  const guestOrigin = (process.env.GUEST_ORIGIN ?? 'http://hotelqrportal-guest:3000').replace(
    /\/$/,
    '',
  );

  let property = await prisma.property.findFirst({ where: { groupId: 'performance-fixture' } });
  if (!property) {
    property = await prisma.property.create({
      data: {
        name: 'Performance Fixture Hotel',
        groupId: 'performance-fixture',
        timeZone: 'Africa/Lagos',
      },
    });
  }
  let outlet = await prisma.outlet.findFirst({
    where: { propertyId: property.id, type: 'lobby_bar' },
  });
  if (!outlet) {
    outlet = await prisma.outlet.create({
      data: {
        propertyId: property.id,
        nameI18n: { en: 'Palm Court', pcm: 'Palm Court' },
        type: 'lobby_bar',
        daypartConfig: [
          { daypart: 'breakfast', start: '06:00', end: '11:00' },
          { daypart: 'lunch', start: '11:00', end: '15:00' },
          { daypart: 'dinner', start: '15:00', end: '22:00' },
          { daypart: 'late_night', start: '22:00', end: '06:00' },
        ],
      },
    });
  }

  const dishes = [
    ['PERF-JOLLOF', 'Smoky jollof rice', 'Long-grain rice, tomato, peppers and garden herbs'],
    ['PERF-SUYA', 'Grilled vegetable suya', 'Charred seasonal vegetables with a warm suya spice'],
    ['PERF-ZOBO', 'Chilled zobo', 'Hibiscus, pineapple and ginger over ice'],
  ] as const;
  for (const [sku, name, description] of dishes) {
    const item = await prisma.menuItem.upsert({
      where: { propertyId_sku: { propertyId: property.id, sku } },
      create: {
        propertyId: property.id,
        sku,
        baseNameI18n: { en: name },
        baseDescI18n: { en: description },
        allergenTags: [],
        dietaryTags: ['vegan'],
      },
      update: {},
    });
    await prisma.outletMenuItem.upsert({
      where: { outletId_menuItemId: { outletId: outlet.id, menuItemId: item.id } },
      create: {
        outletId: outlet.id,
        menuItemId: item.id,
        priceMinor: sku === 'PERF-ZOBO' ? 450_000 : 1_250_000,
        availabilityWindows: ['all_day'],
      },
      update: {},
    });
  }

  let qr = await prisma.qrToken.findFirst({
    where: { outletId: outlet.id, roomId: null, tableId: null, status: 'active' },
  });
  if (!qr) {
    qr = await prisma.qrToken.create({
      data: {
        outletId: outlet.id,
        publicRef: createQrPublicRef(),
        tokenHash: hashQrToken(createQrToken()),
        placement: 'table_tent',
      },
    });
  }
  console.log(`${guestOrigin}/r/${signQrPublicRef(qr.publicRef, signingSecret)}`);
}

seed()
  .catch((error: unknown) => {
    console.error('Performance fixture failed', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
