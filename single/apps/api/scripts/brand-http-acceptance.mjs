import { URL } from 'node:url';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { unzipSync } from 'fflate';
import { BrandController, BrandAssetController } from '../dist/admin/brand.controller.js';
import { BrandService } from '../dist/admin/brand.service.js';
import { AuthBrandingService } from '../dist/auth/auth-branding.service.js';
import { QrDesignService } from '../dist/admin/qr-design.service.js';
import { configureBrandUploadLimit } from '../dist/admin/brand-upload.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../dist/auth/guards/roles.guard.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
import { TenantPrismaClient } from '../dist/prisma/tenant-prisma-client.js';

assert.match(new URL(process.env.DATABASE_URL).pathname, /_tests?$/);
const prisma = new TenantPrismaClient();
const config = new ConfigService({
  nodeEnv: 'production',
  jwt: { secret: randomUUID() + randomUUID() },
  hotel: { guestOrigin: 'https://order.example.invalid' },
});
const reflector = new Reflector(),
  auth = new JwtAuthGuard(prisma, reflector, config);
class HttpModule {}
Module({
  controllers: [BrandController, BrandAssetController],
  providers: [
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: config },
    { provide: Reflector, useValue: reflector },
    {
      provide: BrandService,
      useValue: new BrandService(prisma, new QrDesignService(prisma), config),
    },
    { provide: JwtAuthGuard, useValue: auth },
    { provide: RolesGuard, useValue: new RolesGuard(reflector, prisma) },
  ],
})(HttpModule);
const app = await NestFactory.create(HttpModule, new FastifyAdapter(), {
  logger: ['error'],
  abortOnError: false,
});
try {
  app.use(tenantContextMiddleware);
  const server = app.getHttpAdapter().getInstance();
  configureBrandUploadLimit(server);
  await app.init();
  await server.ready();
  const property = await prisma.property.create({ data: { name: 'HTTP branding acceptance' } }),
    foreign = await prisma.property.create({ data: { name: 'Foreign brand hotel' } });
  const outlet = await prisma.outlet.create({
    data: { propertyId: property.id, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
  });
  async function headers(role, propertyId, outletId) {
    const user = await prisma.user.create({
      data: {
        name: role,
        email: `${randomUUID()}@example.invalid`,
        propertyId,
        roleAssignments: {
          create: { propertyId, role, scope: outletId ? 'outlet' : 'hotel', outletId },
        },
      },
    });
    return {
      authorization: `Bearer ${auth.signJwt({ sub: user.id, type: 'access', av: user.authVersion, mfaAt: Math.floor(Date.now() / 1000) })}`,
    };
  }
  const admin = await headers('property_admin', property.id),
    staff = await headers('waiter', property.id),
    other = await headers('property_admin', foreign.id),
    scoped = await headers('property_admin', property.id, outlet.id),
    root = `/api/v1/admin/properties/${property.id}/brand`;
  for (const suffix of ['', '/kit']) {
    assert.equal((await server.inject({ method: 'GET', url: root + suffix })).statusCode, 401);
    for (const denied of [staff, other, scoped])
      assert.equal(
        (await server.inject({ method: 'GET', url: root + suffix, headers: denied })).statusCode,
        403,
      );
  }
  const data = await sharp(randomBytes(600 * 600 * 4), {
    raw: { width: 600, height: 600, channels: 4 },
  })
    .png()
    .toBuffer();
  assert(data.length > 1024 * 1024);
  let result = await server.inject({
    method: 'POST',
    url: root + '/assets/logo',
    headers: admin,
    payload: { expectedRevision: 0, fileName: 'http-upload.png', data: data.toString('base64') },
  });
  assert.equal(result.statusCode, 201, result.body);
  assert.equal(result.json().assets[0].width, 600);
  const imageUrl = new URL(result.json().assets[0].url).pathname;
  result = await server.inject({
    method: 'POST',
    url: root + '/assets/logo',
    headers: admin,
    payload: {
      expectedRevision: 'invalid',
      fileName: 'invalid.png',
      data: data.toString('base64'),
    },
  });
  assert.equal(result.statusCode, 400, 'Invalid upload metadata must return a validation error');
  result = await server.inject({ method: 'GET', url: imageUrl });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['content-type'], 'image/png');
  assert.match(result.headers['cache-control'], /immutable/);
  assert.equal((await sharp(result.rawPayload).metadata()).width, 600);
  result = await server.inject({
    method: 'POST',
    url: root + '/assets/logo',
    headers: admin,
    payload: { expectedRevision: 0, fileName: 'stale.png', data: data.toString('base64') },
  });
  assert.equal(result.statusCode, 409, result.body);
  result = await server.inject({
    method: 'POST',
    url: root + '/assets/logo',
    headers: admin,
    payload: {
      expectedRevision: 1,
      fileName: 'bad.svg',
      data: Buffer.from('<svg/>').toString('base64'),
    },
  });
  assert.equal(result.statusCode, 400, result.body);
  result = await server.inject({ method: 'GET', url: root + '/kit', headers: admin });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['content-type'], 'application/zip');
  assert(unzipSync(result.rawPayload)['assets/logo.png']);
  result = await server.inject({
    method: 'PUT',
    url: root,
    headers: admin,
    payload: { filler: 'x'.repeat(2 * 1024 * 1024) },
  });
  assert.equal(result.statusCode, 413, 'Ordinary API bodies must retain their default limit');
  const beforeFavicon = (await server.inject({ method: 'GET', url: root, headers: admin })).json();
  result = await server.inject({
    method: 'POST',
    url: root + '/assets/favicon',
    headers: admin,
    payload: {
      expectedRevision: beforeFavicon.revision,
      fileName: 'favicon.png',
      data: data.toString('base64'),
    },
  });
  assert.equal(result.statusCode, 201, result.body);
  const favicon = result.json().assets.find((asset) => asset.kind === 'favicon');
  assert.equal(favicon.width, 512);
  assert.equal(favicon.height, 512);
  assert.equal(
    (await server.inject({ method: 'GET', url: new URL(favicon.url).pathname })).statusCode,
    200,
  );
  const savedKit = result.json();
  const settings = {
    expectedRevision: savedKit.revision,
    identity: { ...savedKit.identity, authLogoWidth: 401 },
    palette: savedKit.palette,
  };
  result = await server.inject({ method: 'PUT', url: root, headers: admin, payload: settings });
  assert.equal(result.statusCode, 400, 'Oversized authentication logos must be rejected');
  settings.identity.authLogoWidth = 240;
  result = await server.inject({ method: 'PUT', url: root, headers: admin, payload: settings });
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().identity.authLogoWidth, 240);
  const publicBrand = await new AuthBrandingService(
    prisma,
    new ConfigService({ deploymentMode: 'shared', staff: { authPropertyId: property.id } }),
  ).read();
  assert.equal(publicBrand.faviconUrl, new URL(favicon.url).pathname);
  assert.equal(publicBrand.logoUrl.startsWith('/api/v1/brand-assets/'), true);
  assert.equal(Object.keys(publicBrand).length, 7);
  assert.equal(publicBrand.authLogoWidth, 240);
  console.log(
    'Brand HTTP acceptance passed: real JWT/tenant scope, property-wide admin permissions, upload above 1 MiB, immutable public raster, stale/invalid rejection, kit ZIP and bounded ordinary API requests.',
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
