import assert from 'node:assert/strict';
import console from 'node:console';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { z } = require('zod');
const { UpdatePropertySchema } =
  await import('../apps/api/node_modules/@hotelqr/contracts/dist/index.js');
const { AuditService } = await import('../apps/api/dist/audit/audit.service.js');
const { values } = parseArgs({
  options: { 'property-id': { type: 'string' }, apply: { type: 'boolean', default: false } },
});
assert(values['property-id'], 'An explicit --property-id is required');
const profile = JSON.parse(
  await readFile(new URL('../config/hotel/hotel-profile.json', import.meta.url)),
);
const details = z
  .object({
    shortName: z.string().min(1),
    legalName: z.string().min(1),
    tagline: z.string().min(1),
    websiteUrl: z.string().url(),
    telephone: z.string().regex(/^\+\d{8,15}$/),
    email: z.string().email(),
    whatsappUrl: z.string().url(),
    instagramUrl: z.string().url(),
    mapUrl: z.string().url(),
    address: z.object({
      streetAddress: z.string().min(1),
      city: z.string().min(1),
      region: z.string().min(1),
      postalCode: z.string().min(1),
      countryCode: z.literal('NG'),
    }),
    wordmarkUrl: z.string().url(),
    lightWordmarkUrl: z.string().url(),
    sources: z.array(z.string().url()).min(1),
    verifiedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .parse(profile.hotelProfile);
const update = UpdatePropertySchema.parse({
  name: profile.name,
  baseCurrency: profile.baseCurrency,
  locale: profile.locale,
  timeZone: profile.timeZone,
  reservationUrl: profile.reservationUrl,
  branding: profile.branding,
});
const prisma = new PrismaClient();
try {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${values['property-id']}))`;
    await tx.$queryRaw`SELECT id FROM properties WHERE id = ${values['property-id']} FOR UPDATE`;
    const before = await tx.property.findUniqueOrThrow({ where: { id: values['property-id'] } });
    assert.equal(before.status, 'active');
    if (!values.apply) return { beforeName: before.name, afterName: update.name, applied: false };
    const after = await tx.property.update({
      where: { id: before.id },
      data: {
        ...update,
        branding: {
          ...before.branding,
          ...update.branding,
          ...(before.brandRevision > 0 ? before.branding : {}),
          hotelProfile: details,
        },
        brandRevision: { increment: 1 },
      },
    });
    await new AuditService(tx).log({
      actorType: 'system',
      propertyId: before.id,
      action: 'hotel.profile.configured',
      targetType: 'property',
      targetId: before.id,
      before: {
        name: before.name,
        branding: before.branding,
        reservationUrl: before.reservationUrl,
        baseCurrency: before.baseCurrency,
        locale: before.locale,
        timeZone: before.timeZone,
      },
      after: {
        name: after.name,
        branding: after.branding,
        reservationUrl: after.reservationUrl,
        baseCurrency: after.baseCurrency,
        locale: after.locale,
        timeZone: after.timeZone,
      },
      reason:
        'Hotel details and brand assets verified against the official hotel website on 2026-10-29',
    });
    return { beforeName: before.name, afterName: after.name, applied: true };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await prisma.$disconnect();
}
