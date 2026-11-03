import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import console from 'node:console';
import { Buffer } from 'node:buffer';
import { Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { AdminController } from '../dist/admin/admin.controller.js';
import { AdminMenuItemService } from '../dist/admin/admin.services.js';
import { CatalogController, ProductImageController } from '../dist/catalog/catalog.controller.js';
import { CatalogService } from '../dist/catalog/catalog.service.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../dist/auth/guards/roles.guard.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
assert(
  ['/hotelqr_catalog_test', '/hotelqr_access_test'].includes(
    new URL(process.env.DATABASE_URL).pathname,
  ),
);
const prisma = new PrismaClient();
const config = new ConfigService({
  nodeEnv: 'production',
  jwt: { secret: randomUUID() + randomUUID() },
  hotel: { guestOrigin: 'https://order.test.invalid' },
});
const reflector = new Reflector();
const auth = new JwtAuthGuard(prisma, reflector, config);
const products = new AdminMenuItemService(prisma);
const catalog = new CatalogService(prisma, config);
class HttpModule {}
Module({
  controllers: [AdminController, CatalogController, ProductImageController],
  providers: [
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: config },
    { provide: Reflector, useValue: reflector },
    { provide: CatalogService, useValue: catalog },
    ...Reflect.getMetadata('design:paramtypes', AdminController).map((type) => ({
      provide: type,
      useValue: type.name === 'AdminMenuItemService' ? products : {},
    })),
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
  await app.init();
  const server = app.getHttpAdapter().getInstance();
  await server.ready();
  const property = await prisma.property.create({ data: { name: 'HTTP catalogue acceptance' } });
  const foreign = await prisma.property.create({ data: { name: 'HTTP unrelated hotel' } });
  const outlets = await Promise.all(
    ['Restaurant', 'Pool'].map((name) =>
      prisma.outlet.create({
        data: { propertyId: property.id, nameI18n: { en: name }, type: 'restaurant' },
      }),
    ),
  );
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
    outletAdmin = await headers('property_admin', property.id, outlets[0].id);
  const created = await server.inject({
    method: 'POST',
    url: '/api/v1/admin/menu-items',
    headers: admin,
    payload: {
      propertyId: property.id,
      sku: randomUUID(),
      baseNameI18n: { en: 'HTTP Product' },
      basePriceMinor: 120000,
      isActive: false,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const product = created.json();
  assert.equal(await prisma.outletMenuItem.count({ where: { menuItemId: product.id } }), 2);
  const root = `/api/v1/admin/menu-items/${product.id}`;
  for (const route of ['/stock', '/image', '/outlet-settings']) {
    const method = route === '/stock' ? 'GET' : route === '/image' ? 'POST' : 'PUT';
    assert.equal((await server.inject({ method, url: root + route })).statusCode, 401);
    for (const denied of [staff, other, outletAdmin])
      assert.equal(
        (
          await server.inject({
            method,
            url: root + route,
            headers: denied,
            ...(method === 'GET' ? {} : { payload: {} }),
          })
        ).statusCode,
        403,
      );
  }
  let result = await server.inject({
    method: 'PUT',
    url: root,
    headers: admin,
    payload: {
      costPriceMinor: 65025,
      packageSize: '330 ml',
      catalogOutletId: outlets[0].id,
      expectedRevision: product.revision,
    },
  });
  assert.equal(result.statusCode, 200, result.body);
  let revision = result.json().revision;
  result = await server.inject({
    method: 'PUT',
    url: root,
    headers: admin,
    payload: { brand: 'Stale', expectedRevision: product.revision },
  });
  assert.equal(result.statusCode, 409);
  const move = {
    locationKey: 'shared',
    kind: 'receipt',
    quantity: 12,
    reason: 'Opening stock HTTP count',
    expectedRevision: 0,
    idempotencyKey: randomUUID(),
  };
  result = await server.inject({
    method: 'POST',
    url: root + '/stock-adjustments',
    headers: admin,
    payload: move,
  });
  assert.equal(result.statusCode, 201, result.body);
  result = await server.inject({
    method: 'POST',
    url: root + '/stock-adjustments',
    headers: admin,
    payload: move,
  });
  assert.equal(result.json().onHand, 12);
  revision = (await products.getById(product.id)).revision;
  const data = await sharp({
    create: { width: 120, height: 120, channels: 3, background: '#f4f2ee' },
  })
    .jpeg()
    .toBuffer();
  result = await server.inject({
    method: 'POST',
    url: root + '/image',
    headers: admin,
    payload: { data: data.toString('base64'), expectedRevision: revision },
  });
  assert.equal(result.statusCode, 201, result.body);
  assert.equal(
    (
      await server.inject({
        method: 'POST',
        url: root + '/image',
        headers: admin,
        payload: {
          data: data.toString('base64'),
          expectedRevision: revision + 1,
          sourceUrl: 'javascript:alert(1)',
        },
      })
    ).statusCode,
    400,
  );
  const imagePath = new URL(result.json().imageUrl).pathname;
  result = await server.inject({ method: 'GET', url: imagePath });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['content-type'], 'image/webp');
  assert.match(result.headers['cache-control'], /immutable/);
  assert.equal((await sharp(Buffer.from(result.rawPayload)).metadata()).format, 'webp');
  result = await server.inject({
    method: 'PUT',
    url: root,
    headers: admin,
    payload: {
      imageUrl: null,
      imageSourceUrl: null,
      costPriceMinor: null,
      expectedRevision: revision + 1,
    },
  });
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().costPriceMinor, null);
  console.log(
    'Catalogue HTTP acceptance passed: real authentication and scopes, editable products, stock idempotency, stale-edit rejection and public normalized images.',
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
