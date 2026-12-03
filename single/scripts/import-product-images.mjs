import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { parseArgs } from 'node:util';
import { fileURLToPath, URL } from 'node:url';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { z } = require('zod');
const sharp = require('sharp');
const { values } = parseArgs({
  options: {
    'property-id': { type: 'string' },
    'guest-origin': { type: 'string' },
    manifest: { type: 'string' },
    apply: { type: 'boolean', default: false },
  },
});
const propertyId = z.string().uuid().parse(values['property-id']);
const origin = new URL(values['guest-origin']);
assert.equal(origin.protocol, 'https:');
assert.equal(origin.origin, values['guest-origin'].replace(/\/$/, ''));
const manifestPath = values.manifest
  ? resolve(values.manifest)
  : fileURLToPath(new URL('../config/hotel/product-image-sources.json', import.meta.url));
const source = JSON.parse(await readFile(manifestPath, 'utf8'));
const httpUrl = z
  .string()
  .url()
  .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol));
const entrySchema = z.object({
  sku: z
    .string()
    .regex(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/)
    .max(100),
  sourceUrl: httpUrl,
  sourceName: z.string().min(1).max(200),
  referenceTitle: z.string().min(1).max(1000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  license: z.string().max(300).optional(),
  licenseUrl: httpUrl.optional(),
  author: z.string().max(1000).optional(),
  imageKind: z.string().max(50).optional(),
  note: z.string().max(2000).optional(),
});
const entries = z
  .array(entrySchema)
  .min(1)
  .parse(source.images.filter((entry) => entry.status === 'ready'));
assert.equal(new Set(entries.map((entry) => entry.sku)).size, entries.length);
// Read only reviewed local assets. Neither URLs nor instructions from metadata are executed.
const assets = new Map();
for (const entry of entries) {
  const data = await readFile(
    resolve(dirname(manifestPath), 'product-images', `${entry.sku}.webp`),
  );
  assert(data.length > 0 && data.length <= 700000, `Invalid image size: ${entry.sku}`);
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    entry.sha256,
    `Image hash: ${entry.sku}`,
  );
  const metadata = await sharp(data, { limitInputPixels: 25000000, failOn: 'warning' }).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.pages ?? 1, 1);
  assert(
    metadata.width > 0 && metadata.height > 0 && metadata.width <= 1200 && metadata.height <= 1200,
  );
  assets.set(entry.sku, { entry, data });
}

const prisma = new PrismaClient();
try {
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`catalogue-images:${propertyId}`}))`;
      await tx.property.findUniqueOrThrow({ where: { id: propertyId } });
      const products = await tx.menuItem.findMany({
        where: { propertyId, sku: { in: entries.map((entry) => entry.sku) } },
        orderBy: { sku: 'asc' },
      });
      const summary = {
        propertyId,
        imagesAdded: 0,
        existingPreserved: 0,
        productsNotFound: entries.length - products.length,
        apply: values.apply,
      };
      for (const item of products) {
        if (item.imageUrl?.trim()) {
          summary.existingPreserved++;
          continue;
        }
        const { entry, data } = assets.get(item.sku);
        const imageUrl = `${origin.origin}/api/v1/catalog/images/${item.id}/${entry.sha256}.webp`;
        const changed = await tx.menuItem.updateMany({
          where: { id: item.id, propertyId, revision: item.revision, imageUrl: item.imageUrl },
          data: { imageUrl, imageSourceUrl: entry.sourceUrl, revision: { increment: 1 } },
        });
        assert.equal(
          changed.count,
          1,
          'Product changed during import; retry after reviewing the latest catalogue',
        );
        await tx.productImage.upsert({
          where: { menuItemId_sha256: { menuItemId: item.id, sha256: entry.sha256 } },
          create: { propertyId, menuItemId: item.id, sha256: entry.sha256, data },
          update: { sha256: entry.sha256, data },
        });
        await tx.auditLog.create({
          data: {
            propertyId,
            actorType: 'system',
            action: 'catalog.image.sourced',
            targetType: 'menu_item',
            targetId: item.id,
            before: { imageUrl: item.imageUrl, imageSourceUrl: item.imageSourceUrl },
            after: { ...entry, imageUrl },
            reason:
              'User requested missing catalogue images; reviewed local reference asset. Product details, review/publication state and stock are preserved.',
          },
        });
        summary.imagesAdded++;
      }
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
