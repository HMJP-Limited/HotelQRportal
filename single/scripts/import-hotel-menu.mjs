import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import console from 'node:console';
import process from 'node:process';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { z } = require('zod');
const { CreateMenuItemSchema } =
  await import('../apps/api/node_modules/@hotelqr/contracts/dist/index.js');
const { syncProductOutlets } = await import('../apps/api/dist/catalog/catalog-inventory.js');
const { values } = parseArgs({
  options: {
    menu: { type: 'string', default: 'red' },
    'property-id': { type: 'string' },
    apply: { type: 'boolean', default: false },
    'publish-ready': { type: 'boolean', default: false },
    images: { type: 'boolean', default: false },
    'guest-origin': { type: 'string' },
  },
});
const menu = values.menu;
assert(['red', 'blue'].includes(menu), '--menu must be red or blue');
assert(values['property-id'], 'Supply an explicit --property-id');
assert(!values.images || values['guest-origin'], '--images requires --guest-origin');
if (values['guest-origin']) assert.equal(new URL(values['guest-origin']).protocol, 'https:');
const source = JSON.parse(
  await readFile(new URL(`../config/hotel/${menu}-menu.json`, import.meta.url), 'utf8'),
);
assert.equal(source.currency, 'NGN');
const categories = z
  .array(
    z.object({
      code: z.string().startsWith(`tdh-${menu}-`),
      name: z.string().trim().min(1),
      sort_order: z.number().int().nonnegative(),
    }),
  )
  .length(menu === 'red' ? 21 : 17)
  .parse(source.categories);
assert.equal(new Set(categories.map((category) => category.code)).size, categories.length);
const itemSchema = z
  .object({
    sku: z.string().regex(new RegExp(`^TDH-${menu.toUpperCase()}-\\d{3}$`)),
    legacy_code: z.string().regex(/^\d{3}$/),
    name: z.string().min(1),
    category_code: z.string().min(1),
    price_ngn: z.number().positive(),
    price_minor: z.number().int().positive(),
    currency: z.literal('NGN'),
    cost_price_minor: z.null(),
    alcoholic: z.boolean().nullable().default(null),
    item_kind: z.enum(['food', 'beverage', 'packaging', 'add_on', 'fee']).optional(),
    review_required: z.boolean(),
    review_note: z.string(),
    publish_ready: z.boolean(),
    kitchen_station: z.enum(['general', 'bar']),
    dayparts: z.array(z.literal('all_day')),
  })
  .passthrough();
const items = z
  .array(itemSchema)
  .length(menu === 'red' ? 93 : 143)
  .parse(source.items);
assert.equal(new Set(items.map((item) => item.sku)).size, items.length);
assert.equal(new Set(items.map((item) => item.legacy_code)).size, items.length);
for (const item of items) {
  assert.equal(item.price_minor, item.price_ngn * 100);
  assert.equal(item.publish_ready, !item.review_required);
  assert.equal(item.sku, `TDH-${menu.toUpperCase()}-${item.legacy_code}`);
  assert(categories.some((category) => category.code === item.category_code));
  if (['fee', 'packaging', 'add_on'].includes(item.item_kind))
    assert(item.review_required, 'Service, packaging and add-on entries need review');
}
const imageSources = JSON.parse(
  await readFile(new URL('../config/hotel/product-image-sources.json', import.meta.url), 'utf8'),
).images;
for (const image of imageSources.filter((entry) => entry.status === 'ready'))
  assert(
    ['https:', 'http:'].includes(new URL(image.sourceUrl).protocol),
    'Image source pages must use HTTP or HTTPS',
  );
const prisma = new PrismaClient();
try {
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`catalogue-import:${values['property-id']}`}))`;
      const property = await tx.property.findUniqueOrThrow({
        where: { id: values['property-id'] },
      });
      assert.equal(property.baseCurrency, 'NGN');
      const outlets = await tx.outlet.findMany({
        where: { propertyId: property.id, status: 'active' },
      });
      assert(outlets.length, 'The hotel needs at least one active outlet');
      const summary = {
        dataset: source.dataset_id,
        propertyId: property.id,
        propertyName: property.name,
        outlets: outlets.map((outlet) => outlet.nameI18n),
        created: 0,
        existingPreserved: 0,
        published: 0,
        heldForReview: 0,
        imagesAdded: 0,
        apply: values.apply,
      };
      for (const category of categories)
        await tx.menuCategory.upsert({
          where: { propertyId_code: { propertyId: property.id, code: category.code } },
          create: {
            propertyId: property.id,
            code: category.code,
            nameI18n: { en: category.name },
            sortOrder: category.sort_order,
          },
          update: {},
        });
      for (const row of items) {
        const existing = await tx.menuItem.findUnique({
          where: { propertyId_sku: { propertyId: property.id, sku: row.sku } },
        });
        if (existing) {
          summary.existingPreserved++;
          continue;
        }
        const category = await tx.menuCategory.findUniqueOrThrow({
          where: { propertyId_code: { propertyId: property.id, code: row.category_code } },
        });
        const data = CreateMenuItemSchema.parse({
          propertyId: property.id,
          categoryId: category.id,
          sku: row.sku,
          baseNameI18n: { en: row.name },
          basePriceMinor: row.price_minor,
          costPriceMinor: null,
          alcoholic: row.alcoholic,
          reviewRequired: row.review_required,
          reviewNote: row.review_note || null,
          catalogManaged: true,
          catalogOutletId: null,
          kitchenStation: row.kitchen_station,
          stockTracked: false,
          stockUnit:
            row.sku === 'TDH-RED-079' || row.item_kind === 'fee'
              ? 'service'
              : row.sku === 'TDH-RED-081'
                ? 'shot'
                : 'unit',
          isActive: values['publish-ready'] && row.publish_ready && !row.review_required,
        });
        const product = await tx.menuItem.create({
          data: { ...data, sourceData: { datasetId: source.dataset_id, ...row } },
        });
        await syncProductOutlets(tx, product, { createMissing: true });
        if (!product.isActive)
          await tx.outletMenuItem.updateMany({
            where: { menuItemId: product.id },
            data: { isAvailable: false },
          });
        const image = imageSources.find(
          (entry) => entry.sku === row.sku && entry.status === 'ready',
        );
        if (values.images && image) {
          const bytes = await readFile(
            new URL(`../config/hotel/product-images/${row.sku}.webp`, import.meta.url),
          );
          const sha256 = createHash('sha256').update(bytes).digest('hex');
          assert.equal(sha256, image.sha256);
          await tx.productImage.create({
            data: { propertyId: property.id, menuItemId: product.id, sha256, data: bytes },
          });
          await tx.menuItem.update({
            where: { id: product.id },
            data: {
              imageUrl: `${values['guest-origin'].replace(/\/$/, '')}/api/v1/catalog/images/${product.id}/${sha256}.webp`,
              imageSourceUrl: image.sourceUrl,
            },
          });
          summary.imagesAdded++;
        }
        summary.created++;
        if (product.isActive) summary.published++;
        if (product.reviewRequired) summary.heldForReview++;
      }
      if (values.apply && summary.created)
        await tx.auditLog.create({
          data: {
            propertyId: property.id,
            actorType: 'system',
            action: 'catalog.menu.imported',
            targetType: 'property',
            targetId: property.id,
            after: summary,
            reason: `User-provided ${menu} menu; shared catalogue across all active outlets. No stock quantities or product costs were inferred.`,
          },
        });
      if (!values.apply) throw Object.assign(new Error('Dry-run rollback'), { summary });
      return summary;
    },
    { timeout: 120000 },
  );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  if (!values.apply && error.summary) console.log(JSON.stringify(error.summary, null, 2));
  else {
    console.error(error);
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
