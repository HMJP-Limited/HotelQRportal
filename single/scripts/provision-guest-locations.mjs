import assert from 'node:assert/strict';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';

// Run with the API's installed dependencies, built services and environment.
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { ConfigService } = require('@nestjs/config');
const { z } = require('zod');
const { PDFDocument } = require('pdf-lib');
const {
  CreateOutletSchema,
  CreateRoomSchema,
  CreateTableSchema,
  QrPlacementSchema,
  QrPaperSizeSchema,
} = await import('../apps/api/node_modules/@hotelqr/contracts/dist/index.js');
const { AdminQrService } = await import('../apps/api/dist/admin/admin.services.js');
const { AuditService } = await import('../apps/api/dist/audit/audit.service.js');
const { buildQrPdf } = await import('../apps/api/dist/admin/qr-pdf.js');
const { buildQrSvg, renderQrImage } = await import('../apps/api/dist/admin/qr-artwork.js');
const { default: configuration } = await import('../apps/api/dist/config/configuration.js');

const { values } = parseArgs({
  options: {
    'property-id': { type: 'string' },
    apply: { type: 'boolean', default: false },
    output: { type: 'string' },
    'paper-size': { type: 'string', default: 'a4' },
  },
});
assert(values['property-id'], 'An explicit --property-id is required');
assert(!values.apply || values.output, '--apply requires an export --output directory');
const paperSize = QrPaperSizeSchema.parse(values['paper-size']);
const manifest = z
  .object({
    groups: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          type: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar']),
          destinationType: z.enum(['room', 'table']),
          placement: QrPlacementSchema,
          locations: z.array(z.string().trim().min(1).max(48)).min(1).max(500),
        }),
      )
      .min(1),
  })
  .parse(
    JSON.parse(await readFile(new URL('../config/hotel/guest-locations.json', import.meta.url))),
  );
assert.equal(new Set(manifest.groups.map((group) => group.name)).size, manifest.groups.length);
for (const group of manifest.groups) {
  assert.equal(
    new Set(group.locations).size,
    group.locations.length,
    `Duplicate ${group.name} location`,
  );
  assert.equal(group.destinationType === 'room', group.type === 'in_room_dining');
  CreateOutletSchema.parse({
    propertyId: values['property-id'],
    nameI18n: { en: group.name },
    type: group.type,
  });
  for (const location of group.locations) {
    if (group.destinationType === 'room') {
      CreateRoomSchema.parse({ propertyId: values['property-id'], number: location });
    } else {
      CreateTableSchema.parse({ outletId: values['property-id'], label: location });
    }
  }
}

const prisma = new PrismaClient();
try {
  const result = await prisma.$transaction(
    async (tx) => {
      // Serialize this provisioner per property, including simultaneous retries.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${values['property-id']}))`;
      const property = await tx.property.findUniqueOrThrow({
        where: { id: values['property-id'] },
      });
      assert.equal(property.status, 'active', 'Property must be active');
      const outlets = await tx.outlet.findMany({ where: { propertyId: property.id } });
      const audit = new AuditService(tx);
      const qr = new AdminQrService(tx, new ConfigService(configuration()), audit);
      const groups = [];
      for (const group of manifest.groups) {
        const matches = outlets.filter((outlet) =>
          Object.values(outlet.nameI18n).some((name) => name.trim() === group.name),
        );
        assert(matches.length < 2, `Ambiguous existing outlet: ${group.name}`);
        let outlet = matches[0];
        if (outlet) {
          assert.equal(outlet.type, group.type, `Existing ${group.name} type differs`);
          assert.equal(outlet.status, 'active', `Existing ${group.name} is inactive`);
        }
        if (!values.apply) {
          groups.push({
            name: group.name,
            locations: group.locations.length,
            existingOutlet: Boolean(outlet),
          });
          continue;
        }
        outlet ??= await tx.outlet.create({
          data: CreateOutletSchema.parse({
            propertyId: property.id,
            nameI18n: { en: group.name },
            type: group.type,
          }),
        });
        const destinations = [];
        for (const label of group.locations) {
          const destination =
            group.destinationType === 'room'
              ? await tx.room.upsert({
                  where: { propertyId_number: { propertyId: property.id, number: label } },
                  create: { propertyId: property.id, number: label },
                  update: {},
                })
              : await tx.table.upsert({
                  where: { outletId_label: { outletId: outlet.id, label } },
                  create: { outletId: outlet.id, label },
                  update: {},
                });
          const existingCards = await tx.qrToken.count({
            where: {
              outletId: outlet.id,
              status: 'active',
              roomId: group.destinationType === 'room' ? destination.id : null,
              tableId: group.destinationType === 'table' ? destination.id : null,
            },
          });
          assert(existingCards < 2, `Multiple active QR codes for ${group.name} ${label}`);
          destinations.push(destination);
        }
        const batch = await qr.generateBatch({
          outletId: outlet.id,
          type: group.destinationType,
          placement: group.placement,
          targetIds: destinations.map((destination) => destination.id),
        });
        assert.equal(batch.generated, group.locations.length);
        // Keep the requested numeric order in exports, independent of DB ordering.
        const cards = group.locations.map((label) => {
          const displayLabel = `${group.destinationType === 'room' ? 'Room' : 'Table'} ${label}`;
          const card = batch.cards.find((candidate) => candidate.label === displayLabel);
          assert(card, `Missing ${group.name} ${displayLabel}`);
          const destination = destinations.find(
            (candidate) => (candidate.number ?? candidate.label) === label,
          );
          return { ...card, destinationId: destination.id };
        });
        groups.push({ ...group, outletId: outlet.id, pdfPath: batch.pdfPath, cards });
      }
      if (values.apply) {
        await audit.log({
          actorType: 'system',
          propertyId: property.id,
          action: 'hotel.locations.provisioned',
          targetType: 'property',
          targetId: property.id,
          after: {
            groups: groups.map((group) => ({
              name: group.name,
              outletId: group.outletId,
              count: group.cards.length,
            })),
          },
        });
      }
      return { propertyId: property.id, propertyName: property.name, groups };
    },
    { timeout: 60_000 },
  );

  if (values.apply) {
    const output = resolve(values.output);
    await mkdir(output, { recursive: true, mode: 0o700 });
    const combined = await PDFDocument.create();
    const property = await prisma.property.findUniqueOrThrow({ where: { id: result.propertyId } });
    const { resolveArtworkBrand } = await import('../apps/api/dist/admin/brand-artwork.js');
    const brand = await resolveArtworkBrand(prisma, property);
    result.activeDesign = property.qrCardDesign;
    result.paperSize = paperSize;
    const rows = [['Group', 'Location', 'Type', 'Placement', 'URL']];
    for (const group of result.groups) {
      const directory = resolve(output, group.name.toLowerCase().replaceAll(' ', '-'));
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const bytes = await buildQrPdf(
        group.cards.map((card) => ({
          label: card.label,
          outletName: group.name,
          placement: card.placement,
          url: card.url,
          type: group.destinationType,
        })),
        brand,
        property.qrCardDesign,
        paperSize,
      );
      const ordered = await PDFDocument.load(bytes);
      for (const card of group.cards) {
        const file = card.label.toLowerCase().replaceAll(' ', '-');
        const svg = await buildQrSvg(
          { ...card, outletName: group.name, type: group.destinationType },
          brand,
          property.qrCardDesign,
        );
        for (const format of ['png', 'jpeg'])
          await writeFile(
            resolve(directory, `${file}.${format}`),
            await renderQrImage(svg, format),
            {
              mode: 0o600,
            },
          );
        await writeFile(resolve(directory, `${file}.svg`), svg, { mode: 0o600 });
        rows.push([group.name, card.label, group.type, card.placement, card.url]);
      }
      await writeFile(resolve(directory, 'qr-cards.pdf'), await ordered.save(), { mode: 0o600 });
      for (const page of await combined.copyPages(ordered, ordered.getPageIndices()))
        combined.addPage(page);
    }
    assert.equal(combined.getPageCount(), rows.length - 1);
    await writeFile(resolve(output, 'all-qr-cards.pdf'), await combined.save(), { mode: 0o600 });
    await writeFile(resolve(output, 'manifest.json'), JSON.stringify(result, null, 2) + '\n', {
      mode: 0o600,
    });
    await writeFile(
      resolve(output, 'locations.csv'),
      rows
        .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
        .join('\n') + '\n',
      { mode: 0o600 },
    );
  }
  console.log(
    JSON.stringify(
      {
        applied: values.apply,
        propertyId: result.propertyId,
        propertyName: result.propertyName,
        groups: result.groups.map((group) => ({
          name: group.name,
          locations: group.cards?.length ?? group.locations,
        })),
        totalLocations: manifest.groups.reduce((count, group) => count + group.locations.length, 0),
      },
      null,
      2,
    ),
  );
} finally {
  await prisma.$disconnect();
}
