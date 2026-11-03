import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const sharp = require('sharp');
const databaseUrl = process.env.HOTELQR_IMPORT_TEST_DATABASE_URL;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_tests?$/);
}
const hash = (data) => createHash('sha256').update(data).digest('hex');
const cwd = fileURLToPath(new URL('../', import.meta.url));
test(
  'photo import validates files, rolls back previews and preserves admin images and product data',
  {
    skip: !databaseUrl,
  },
  async () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const folder = await mkdtemp(join(tmpdir(), 'hotelqr-photo-import-'));
    try {
      await mkdir(join(folder, 'product-images'));
      const data = await sharp({
        create: { width: 24, height: 24, channels: 3, background: '#24543a' },
      })
        .webp()
        .toBuffer();
      const oldData = await sharp({
        create: { width: 24, height: 24, channels: 3, background: '#834631' },
      })
        .webp()
        .toBuffer();
      const images = ['PHOTO-EXISTING', 'PHOTO-MISSING'].map((sku) => ({
        sku,
        status: 'ready',
        sha256: hash(data),
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
        sourceName: 'Test source',
        referenceTitle: 'Fixture reference',
        license: 'CC0',
        imageKind: 'dish_reference',
      }));
      const manifest = join(folder, 'images.json');
      await writeFile(manifest, JSON.stringify({ images }));
      for (const image of images)
        await writeFile(join(folder, 'product-images', `${image.sku}.webp`), data);
      const hotel = await prisma.property.create({ data: { name: 'Photo import acceptance' } });
      const other = await prisma.property.create({ data: { name: 'Other photo import hotel' } });
      const make = (propertyId, sku) =>
        prisma.menuItem.create({
          data: {
            propertyId,
            sku,
            baseNameI18n: { en: 'Admin approved product' },
            baseDescI18n: { en: 'Keep this description' },
            allergenTags: ['milk'],
            dietaryTags: [],
            costPriceMinor: 12345,
            basePriceMinor: 45678,
            reviewRequired: true,
            reviewNote: 'Confirm the variant',
            isActive: false,
            stockTracked: true,
          },
        });
      const existing = await make(hotel.id, 'PHOTO-EXISTING');
      const missing = await make(hotel.id, 'PHOTO-MISSING');
      const foreign = await make(other.id, 'PHOTO-MISSING');
      await prisma.menuItem.update({
        where: { id: existing.id },
        data: {
          imageUrl: `https://order.example.test/api/v1/catalog/images/${existing.id}/${hash(oldData)}.webp`,
          imageSourceUrl: 'https://hotel.example.test/original-photo',
          revision: 3,
        },
      });
      await prisma.productImage.create({
        data: {
          propertyId: hotel.id,
          menuItemId: existing.id,
          sha256: hash(oldData),
          data: oldData,
        },
      });
      await prisma.stockBalance.create({
        data: {
          propertyId: hotel.id,
          menuItemId: missing.id,
          locationKey: 'shared',
          onHand: 12,
          reserved: 2,
        },
      });
      const before = await prisma.menuItem.findUniqueOrThrow({ where: { id: existing.id } });
      const stock = await prisma.stockBalance.findMany({ where: { propertyId: hotel.id } });
      function run(flags = []) {
        return spawnSync(
          process.execPath,
          [
            'scripts/import-product-images.mjs',
            '--property-id',
            hotel.id,
            '--guest-origin',
            'https://order.example.test',
            '--manifest',
            manifest,
            ...flags,
          ],
          {
            cwd,
            env: { ...process.env, DATABASE_URL: databaseUrl },
            encoding: 'utf8',
          },
        );
      }
      const preview = run();
      assert.equal(preview.status, 0, preview.stderr);
      assert.equal(JSON.parse(preview.stdout).imagesAdded, 1);
      assert.equal(
        (await prisma.menuItem.findUniqueOrThrow({ where: { id: missing.id } })).imageUrl,
        null,
      );
      assert.equal(await prisma.auditLog.count({ where: { propertyId: hotel.id } }), 0);
      await writeFile(join(folder, 'product-images', 'PHOTO-MISSING.webp'), oldData);
      assert.notEqual(run(['--apply']).status, 0);
      assert.equal(await prisma.auditLog.count({ where: { propertyId: hotel.id } }), 0);
      await writeFile(join(folder, 'product-images', 'PHOTO-MISSING.webp'), data);
      const applied = run(['--apply']);
      assert.equal(applied.status, 0, applied.stderr);
      assert.deepEqual(JSON.parse(applied.stdout), {
        propertyId: hotel.id,
        imagesAdded: 1,
        existingPreserved: 1,
        productsNotFound: 0,
        apply: true,
      });
      assert.deepEqual(
        await prisma.menuItem.findUniqueOrThrow({ where: { id: existing.id } }),
        before,
      );
      const added = await prisma.menuItem.findUniqueOrThrow({ where: { id: missing.id } });
      const { imageUrl, imageSourceUrl, revision, ...rest } = added;
      assert.deepEqual(
        rest,
        Object.fromEntries(
          Object.entries(missing).filter(
            ([key]) => !['imageUrl', 'imageSourceUrl', 'revision'].includes(key),
          ),
        ),
      );
      assert(imageUrl.endsWith(`/${hash(data)}.webp`));
      assert.equal(imageSourceUrl, images[1].sourceUrl);
      assert.equal(revision, missing.revision + 1);
      assert.equal(
        (await prisma.productImage.findUniqueOrThrow({ where: { menuItemId: existing.id } }))
          .sha256,
        hash(oldData),
      );
      assert.equal(
        (await prisma.productImage.findUniqueOrThrow({ where: { menuItemId: missing.id } })).sha256,
        hash(data),
      );
      assert.deepEqual(
        await prisma.stockBalance.findMany({ where: { propertyId: hotel.id } }),
        stock,
      );
      assert.equal(
        (await prisma.menuItem.findUniqueOrThrow({ where: { id: foreign.id } })).imageUrl,
        null,
      );
      assert.equal(
        await prisma.auditLog.count({
          where: { propertyId: hotel.id, action: 'catalog.image.sourced' },
        }),
        1,
      );
      const retry = run(['--apply']);
      assert.equal(retry.status, 0, retry.stderr);
      assert.equal(JSON.parse(retry.stdout).imagesAdded, 0);
      assert.equal(JSON.parse(retry.stdout).existingPreserved, 2);
      assert.equal(await prisma.auditLog.count({ where: { propertyId: hotel.id } }), 1);
    } finally {
      await prisma.$disconnect();
      await rm(folder, { recursive: true, force: true });
    }
  },
);
