import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const databaseUrl = process.env.HOTELQR_IMPORT_TEST_DATABASE_URL;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_tests?$/);
}
const cwd = fileURLToPath(new URL('../', import.meta.url));
function run(propertyId, menu, flags = []) {
  const result = spawnSync(
    process.execPath,
    ['scripts/import-hotel-menu.mjs', '--property-id', propertyId, '--menu', menu, ...flags],
    { cwd, env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test(
  'blue menu rolls back previews, adds shared drafts and preserves existing admin edits',
  {
    skip: !databaseUrl,
  },
  async () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      const property = await prisma.property.create({ data: { name: 'Blue menu import test' } });
      for (const name of [
        'Rooms',
        'Restaurant',
        'Inner Bar',
        'Outside Pool Bar',
        'Pool Bar Inside',
        'Palm Court',
      ])
        await prisma.outlet.create({
          data: { propertyId: property.id, nameI18n: { en: name }, type: 'restaurant' },
        });
      const where = { propertyId: property.id };
      assert.equal(run(property.id, 'red', ['--apply']).created, 93);
      const red = await prisma.menuItem.findFirstOrThrow({ where });
      await prisma.menuItem.update({
        where: { id: red.id },
        data: { brand: 'Admin edited', costPriceMinor: 65025 },
      });
      const preview = run(property.id, 'blue');
      assert.equal(preview.created, 143);
      assert.equal(preview.heldForReview, 37);
      assert.equal(preview.published, 0);
      assert.equal(await prisma.menuItem.count({ where }), 93);
      assert.equal(await prisma.menuCategory.count({ where }), 21);
      assert.equal(
        await prisma.auditLog.count({ where: { ...where, action: 'catalog.menu.imported' } }),
        1,
      );

      const applied = run(property.id, 'blue', [
        '--apply',
        '--images',
        '--guest-origin',
        'https://order.example.test',
      ]);
      assert.equal(applied.created, 143);
      const manifest = JSON.parse(
        await readFile(
          new URL('../config/hotel/product-image-sources.json', import.meta.url),
          'utf8',
        ),
      );
      const ready = new Set(
        manifest.images
          .filter((i) => i.status === 'ready' && i.sku.startsWith('TDH-BLUE-'))
          .map((i) => i.sku),
      );
      assert.equal(applied.imagesAdded, ready.size);
      const blue = await prisma.menuItem.findMany({
        where: { ...where, sku: { startsWith: 'TDH-BLUE-' } },
      });
      assert.equal(blue.length, 143);
      assert.equal(await prisma.menuItem.count({ where }), 236);
      assert.equal(await prisma.menuCategory.count({ where }), 38);
      const source = JSON.parse(
        await readFile(new URL('../config/hotel/blue-menu.json', import.meta.url), 'utf8'),
      );
      for (const row of source.items) {
        const product = blue.find((item) => item.sku === row.sku);
        assert(product);
        assert.equal(product.basePriceMinor, row.price_minor);
        assert.equal(product.reviewRequired, row.review_required);
        assert.equal(product.reviewNote, row.review_note || null);
        assert.equal(product.isActive, false);
        assert.equal(product.costPriceMinor, null);
        assert.equal(product.alcoholic, row.alcoholic ?? null);
        if (ready.has(row.sku))
          assert(
            product.imageUrl?.startsWith(
              'https://order.example.test/api/v1/catalog/images/' + product.id + '/',
            ),
          );
        else assert.equal(product.imageUrl, null);
        assert.equal(product.stockTracked, false);
        assert.equal(product.catalogManaged, true);
        assert.equal(product.catalogOutletId, null);
        assert.equal(product.sourceData.datasetId, source.dataset_id);
        assert.equal(product.sourceData.item_kind, row.item_kind);
      }
      assert.equal(blue.filter((item) => item.baseNameI18n.en === 'Oatmeal').length, 2);
      const bindings = await prisma.outletMenuItem.findMany({
        where: { menuItem: { ...where, sku: { startsWith: 'TDH-BLUE-' } } },
      });
      assert.equal(bindings.length, 858);
      assert(
        bindings.every(
          (binding) =>
            !binding.isAvailable &&
            binding.stockMode === 'shared' &&
            binding.priceOverrideMinor === null,
        ),
      );
      assert.equal(await prisma.stockBalance.count({ where }), 0);
      assert.equal(await prisma.productImage.count({ where }), ready.size);
      assert.equal(
        await prisma.auditLog.count({ where: { ...where, action: 'catalog.menu.imported' } }),
        2,
      );
      assert.equal(
        (await prisma.menuItem.findUniqueOrThrow({ where: { id: red.id } })).costPriceMinor,
        65025,
      );

      const edited = blue[0];
      const binding = bindings.find((entry) => entry.menuItemId === edited.id);
      await prisma.menuItem.update({
        where: { id: edited.id },
        data: {
          baseNameI18n: { en: 'Kitchen approved name' },
          costPriceMinor: 100123,
          catalogOutletId: binding.outletId,
        },
      });
      await prisma.outletMenuItem.update({
        where: { id: binding.id },
        data: { priceOverrideMinor: 987600, priceMinor: 987600 },
      });
      const retry = run(property.id, 'blue', ['--apply', '--publish-ready']);
      assert.equal(retry.created, 0);
      assert.equal(retry.existingPreserved, 143);
      assert.equal(await prisma.menuItem.count({ where: { ...where, isActive: true } }), 0);
      const retained = await prisma.menuItem.findUniqueOrThrow({ where: { id: edited.id } });
      assert.equal(retained.costPriceMinor, 100123);
      assert.equal(retained.baseNameI18n.en, 'Kitchen approved name');
      assert.equal(retained.catalogOutletId, binding.outletId);
      assert.equal(
        (await prisma.outletMenuItem.findUniqueOrThrow({ where: { id: binding.id } })).priceMinor,
        987600,
      );
      assert.equal(
        await prisma.auditLog.count({ where: { ...where, action: 'catalog.menu.imported' } }),
        2,
      );

      const other = await prisma.property.create({ data: { name: 'Separate import test hotel' } });
      await prisma.outlet.create({
        data: { propertyId: other.id, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
      });
      const published = run(other.id, 'blue', ['--apply', '--publish-ready']);
      assert.equal(published.created, 143);
      assert.equal(published.published, 106);
      assert.equal(published.heldForReview, 37);
      assert.equal(
        await prisma.menuItem.count({
          where: { propertyId: other.id, reviewRequired: true, isActive: true },
        }),
        0,
      );
      assert.equal(
        (await prisma.menuItem.findUniqueOrThrow({ where: { id: edited.id } })).costPriceMinor,
        100123,
      );
    } finally {
      await prisma.$disconnect();
    }
  },
);
