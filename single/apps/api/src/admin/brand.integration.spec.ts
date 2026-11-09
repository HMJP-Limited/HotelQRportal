import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import sharp from 'sharp';
import { unzipSync, strFromU8 } from 'fflate';
import { BrandIdentitySchema } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { BrandService } from './brand.service.js';
import { QrDesignService } from './qr-design.service.js';
import { resolveArtworkBrand } from './brand-artwork.js';
import { AdminPropertyService } from './admin.services.js';
import { resolvePropertyContext } from '../common/property-context.js';

const prisma = new PrismaClient();
const service = new BrandService(
  prisma,
  new QrDesignService(prisma),
  new ConfigService({ hotel: { guestOrigin: 'https://order.example.invalid' } }),
);
let propertyId: string, foreignId: string, actor: StaffUserData, png: Buffer;
const palette = {
  primaryColor: '#153e35',
  primaryForegroundColor: '#ffffff',
  accentColor: '#ba924f',
  surfaceColor: '#f5f3eb',
};
async function current() {
  return service.read(propertyId, actor);
}
async function upload(kind: 'logo' | 'logo_dark' | 'hero' | 'icon' = 'logo', bytes = png) {
  const before = await current();
  return service.upload(
    propertyId,
    kind,
    {
      expectedRevision: before.revision,
      data: bytes.toString('base64'),
      fileName: 'our-hotel.png',
    },
    actor,
  );
}

describe.sequential('property brand kit, uploaded QR logos and image validation', () => {
  beforeAll(async () => {
    if (!/(_test|_tests)(?:\?|$)/.test(new URL(process.env.DATABASE_URL!).pathname))
      throw new Error('Use an isolated test database');
    propertyId = (
      await prisma.property.create({
        data: {
          name: 'Brand acceptance hotel',
          branding: {
            hotelProfile: { websiteUrl: 'https://example.invalid', tagline: 'A considered stay.' },
            customMetadata: { preserve: true },
          },
        },
      })
    ).id;
    foreignId = (await prisma.property.create({ data: { name: 'Foreign property' } })).id;
    actor = {
      id: randomUUID(),
      name: 'Brand admin',
      email: 'brand@example.invalid',
      propertyId,
      roles: [{ role: 'property_admin', propertyId }],
    };
    png = await sharp({ create: { width: 600, height: 200, channels: 4, background: '#e400d4' } })
      .png()
      .toBuffer();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  it('loads safe defaults without modifying existing metadata or QR design', async () => {
    const value = await current();
    expect(value.identity).toMatchObject({
      displayName: 'Brand acceptance hotel',
      tagline: 'A considered stay.',
    });
    expect(value.assets).toEqual([]);
    expect(value.revision).toBe(0);
  });
  it('requires property-wide administrator scope for reads, edits, images and kit downloads', async () => {
    for (const roles of [
      [{ role: 'waiter', propertyId }],
      [{ role: 'property_admin', propertyId: foreignId }],
      [{ role: 'property_admin', propertyId, outletId: randomUUID() }],
    ]) {
      const denied = { ...actor, roles };
      await expect(service.read(propertyId, denied)).rejects.toMatchObject({ status: 403 });
      await expect(
        service.upload(
          propertyId,
          'logo',
          { expectedRevision: 0, fileName: 'logo.png', data: png.toString('base64') },
          denied,
        ),
      ).rejects.toMatchObject({ status: 403 });
      await expect(service.kit(propertyId, denied)).rejects.toMatchObject({ status: 403 });
    }
  });
  it('saves brand identity and accessible colours while preserving hotel metadata', async () => {
    const input = {
      expectedRevision: 0,
      identity: BrandIdentitySchema.parse({
        displayName: 'Our Hotel',
        authLogoWidth: 240,
        tagline: '<script>not markup</script>',
        websiteUrl: 'https://our.example.invalid',
      }),
      palette,
    };
    const result = await service.update(propertyId, input, actor);
    expect(result.revision).toBe(1);
    expect(result.identity.displayName).toBe('Our Hotel');
    expect((await service.read(propertyId, actor)).identity.authLogoWidth).toBe(240);
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    expect(property.branding).toMatchObject({
      customMetadata: { preserve: true },
      hotelProfile: { tagline: 'A considered stay.' },
    });
    expect(resolvePropertyContext(property).branding.brandKit?.displayName).toBe('Our Hotel');
    await expect(
      service.update(
        propertyId,
        {
          ...input,
          expectedRevision: 1,
          palette: { ...palette, primaryForegroundColor: palette.primaryColor },
        },
        actor,
      ),
    ).rejects.toBeTruthy();
  });
  it('stores lossless alpha-preserving PNG logos and resolves only local bytes for artwork', async () => {
    const result = await upload();
    const asset = result.assets[0]!;
    expect(asset).toMatchObject({
      kind: 'logo',
      width: 600,
      height: 200,
      fileName: 'our-hotel.png',
    });
    expect(asset.sizeBytes).toBeGreaterThan(0);
    const record = await prisma.brandAsset.findFirstOrThrow({
      where: { propertyId, kind: 'logo' },
    });
    expect(await sharp(record.data).metadata()).toMatchObject({
      format: 'png',
      hasAlpha: true,
      width: 600,
      height: 200,
    });
    const brand = await resolveArtworkBrand(
      prisma,
      await prisma.property.findUniqueOrThrow({ where: { id: propertyId } }),
    );
    expect(brand.logoDataUri).toBe(
      `data:image/png;base64,${Buffer.from(record.data).toString('base64')}`,
    );
    const file = new URL(asset.url).pathname.split('/').at(-1)!;
    expect((await service.image(propertyId, 'logo', file)).sha256).toBe(record.sha256);
    await expect(service.image(foreignId, 'logo', file)).rejects.toMatchObject({ status: 404 });
    await expect(
      service.image(propertyId, 'logo', file.replace('.png', '.webp')),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('rejects SVG, corrupt bytes, oversized input and non-square icons', async () => {
    for (const bytes of [
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      Buffer.from('broken image'),
    ])
      await expect(upload('logo', bytes)).rejects.toMatchObject({ status: 400 });
    await expect(upload('icon')).rejects.toMatchObject({ status: 400 });
    await expect(upload('logo', Buffer.alloc(5 * 1024 * 1024 + 1))).rejects.toBeTruthy();
    expect((await current()).assets).toHaveLength(1);
  });
  it('applies one concurrent edit and rejects the stale save without losing logo metadata', async () => {
    const value = await current();
    const input = {
      expectedRevision: value.revision,
      identity: value.identity,
      palette: value.palette,
    };
    const result = await Promise.allSettled([
      service.update(propertyId, input, actor),
      service.update(propertyId, input, actor),
    ]);
    expect(result.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(result.find((item) => item.status === 'rejected')).toMatchObject({
      reason: { status: 409 },
    });
    expect((await current()).assets).toHaveLength(1);
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    await new AdminPropertyService(prisma).update(propertyId, {
      branding: (await import('@hotelqr/contracts')).BrandingConfigSchema.parse(property.branding),
    });
    await expect(
      new AdminPropertyService(prisma).update(propertyId, {
        branding: (await import('@hotelqr/contracts')).BrandingConfigSchema.parse(palette),
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.update(
        propertyId,
        { ...input, expectedRevision: (await current()).revision - 1 },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('creates a complete offline kit with local assets, both font weights and licences', async () => {
    await upload('logo_dark');
    await upload(
      'icon',
      await sharp({ create: { width: 256, height: 256, channels: 4, background: '#e400d4' } })
        .png()
        .toBuffer(),
    );
    await upload('hero');
    const files = unzipSync(await service.kit(propertyId, actor));
    for (const name of [
      'assets/logo.png',
      'assets/logo_dark.png',
      'assets/icon.png',
      'assets/hero.webp',
      'brand.json',
      'brand.css',
      'brand-guide.html',
      'fonts/inter-400.ttf',
      'fonts/inter-500.ttf',
      'fonts/inter-license.txt',
      'fonts/cormorant-garamond-license.txt',
    ])
      expect(files[name]?.byteLength).toBeGreaterThan(0);
    expect(strFromU8(files['brand-guide.html']!)).not.toContain('<script>not markup</script>');
    expect(strFromU8(files['brand-guide.html']!)).toContain('&lt;script&gt;');
    expect(JSON.parse(strFromU8(files['brand.json']!)).assets).toHaveLength(4);
    const brand = await resolveArtworkBrand(
      prisma,
      await prisma.property.findUniqueOrThrow({ where: { id: propertyId } }),
    );
    expect(brand.logoDarkDataUri).toBeTruthy();
  });
  it('removes a logo and ignores an orphan light variation without changing the active design', async () => {
    const value = await current();
    await service.remove(propertyId, 'logo', { expectedRevision: value.revision }, actor);
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const brand = await resolveArtworkBrand(prisma, property);
    expect(brand.logoDataUri).toBeUndefined();
    expect(brand.logoDarkDataUri).toBeUndefined();
    expect(property.qrCardDesign).toBe('signature_evergreen');
    expect(await prisma.qrToken.count({ where: { outlet: { propertyId } } })).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { propertyId, action: 'admin.brand.asset.replaced' } }),
    ).toBe(4);
  });
  it('validates, serves and removes a dedicated favicon with revision protection', async () => {
    await expect(
      service.upload(
        propertyId,
        'favicon',
        {
          expectedRevision: (await current()).revision,
          fileName: 'wide.png',
          data: png.toString('base64'),
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    const square = await sharp({
      create: { width: 800, height: 800, channels: 4, background: '#e400d4' },
    })
      .png()
      .toBuffer();
    const result = await service.upload(
      propertyId,
      'favicon',
      {
        expectedRevision: (await current()).revision,
        fileName: 'favicon.png',
        data: square.toString('base64'),
      },
      actor,
    );
    const icon = result.assets.find((asset) => asset.kind === 'favicon')!;
    expect(icon).toMatchObject({ width: 512, height: 512 });
    const filename = new URL(icon.url).pathname.split('/').at(-1)!;
    expect((await service.image(propertyId, 'favicon', filename)).contentType).toBe('image/png');
    await expect(
      new AdminPropertyService(prisma).update(propertyId, {
        branding: (await import('@hotelqr/contracts')).BrandingConfigSchema.parse(palette),
      }),
    ).rejects.toMatchObject({ status: 400 });
    const files = unzipSync(await service.kit(propertyId, actor));
    expect(files['assets/favicon.png']?.byteLength).toBeGreaterThan(0);
    await service.remove(propertyId, 'favicon', { expectedRevision: result.revision }, actor);
    expect((await current()).assets.some((asset) => asset.kind === 'favicon')).toBe(false);
  });
});
