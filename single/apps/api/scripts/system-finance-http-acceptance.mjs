import { URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { SystemOverviewSchema } from '@hotelqr/contracts';
import { SuperAdminController } from '../dist/superadmin/superadmin.controller.js';
import { SuperAdminService } from '../dist/superadmin/superadmin.service.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../dist/auth/guards/roles.guard.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
import { TenantPrismaClient } from '../dist/prisma/tenant-prisma-client.js';

assert.match(new URL(process.env.DATABASE_URL).pathname, /_tests?$/);
const prisma = new TenantPrismaClient();
const config = new ConfigService({
  jwt: { secret: randomUUID() + randomUUID() },
  staff: { publicOrigin: 'https://staff.example.test' },
});
const reflector = new Reflector(),
  auth = new JwtAuthGuard(prisma, reflector, config);
class HttpModule {}
Module({
  controllers: [SuperAdminController],
  providers: [
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: config },
    { provide: Reflector, useValue: reflector },
    { provide: SuperAdminService, useValue: new SuperAdminService(prisma, config) },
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
  const groupId = randomUUID();
  const property = await prisma.property.create({
    data: { name: 'Overview HTTP acceptance', groupId },
  });
  await prisma.property.create({ data: { name: 'Second owned property', groupId } });
  await prisma.property.create({ data: { name: 'Unrelated hotel' } });
  const outlet = await prisma.outlet.create({
    data: { propertyId: property.id, type: 'restaurant', nameI18n: { en: 'Restaurant' } },
  });
  async function headers(role, outletId) {
    const user = await prisma.user.create({
      data: {
        name: role,
        email: `${randomUUID()}@example.test`,
        propertyId: property.id,
        roleAssignments: { create: { propertyId: property.id, role, outletId } },
      },
    });
    return {
      authorization: `Bearer ${auth.signJwt({ sub: user.id, type: 'access', av: user.authVersion, mfaAt: Math.floor(Date.now() / 1000) })}`,
    };
  }
  const owner = await headers('group_admin'),
    staff = await headers('manager'),
    scoped = await headers('group_admin', outlet.id);
  const root = '/api/v1/superadmin/overview';
  assert.equal((await server.inject({ url: root })).statusCode, 401);
  for (const denied of [staff, scoped])
    assert.equal((await server.inject({ url: root, headers: denied })).statusCode, 403);
  for (const period of ['', '?period=24h', '?period=7d', '?period=30d']) {
    const response = await server.inject({ url: root + period, headers: owner });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json();
    SystemOverviewSchema.parse(body.system);
    assert.equal(body.properties.length, 2);
    assert.equal(body.system.coverage.properties, 2);
    assert.equal(body.system.orders.currentOpen, 0);
  }
  for (const suffix of ['?period=365d', '?period=24h&period=7d', '?period='])
    assert.equal((await server.inject({ url: root + suffix, headers: owner })).statusCode, 400);
  const operations = `/api/v1/superadmin/operations?propertyId=${property.id}`;
  assert.equal((await server.inject({ url: operations })).statusCode, 401);
  for (const denied of [staff, scoped])
    assert.equal((await server.inject({ url: operations, headers: denied })).statusCode, 403);
  for (const window of ['current', 'older', 'all']) {
    const response = await server.inject({ url: operations + '&window=' + window, headers: owner });
    assert.equal(response.statusCode, 200, response.body);
    const board = response.json();
    assert.equal(board.summary.current, 0);
    assert.equal(board.total, 0);
    assert.equal(board.outlets.length, 1);
  }
  for (const suffix of [
    '&page=0',
    '&page=1&page=2',
    '&status=invalid',
    '&window=invalid',
    '&search=' + 'x'.repeat(81),
  ])
    assert.equal(
      (await server.inject({ url: operations + suffix, headers: owner })).statusCode,
      400,
    );
  const foreign = await prisma.property.findFirstOrThrow({
    where: { name: 'Unrelated hotel' },
    select: { id: true },
  });
  assert.equal(
    (
      await server.inject({
        url: `/api/v1/superadmin/operations?propertyId=${foreign.id}`,
        headers: owner,
      })
    ).statusCode,
    403,
  );
  const finance = '/api/v1/superadmin/finance?from=2026-11-01&to=2026-11-03';
  assert.equal((await server.inject({ url: finance })).statusCode, 401);
  for (const denied of [staff, scoped])
    assert.equal((await server.inject({ url: finance, headers: denied })).statusCode, 403);
  for (const currency of ['NGN', 'USD']) {
    const response = await server.inject({
      url: finance + '&currency=' + currency,
      headers: owner,
    });
    assert.equal(response.statusCode, 200, response.body);
    const result = response.json();
    assert.equal(result.scope.propertyCount, 2);
    assert.equal(result.totals.capturedMinor, '0');
    assert.equal(result.currency, currency);
    assert.equal(result.daily.length, 3);
  }
  for (const suffix of [
    '&currency=INVALID',
    '&budgetPage=1&budgetPage=2',
    '&from=2026-11-08',
    '&to=2099-01-01',
  ])
    assert.equal((await server.inject({ url: finance + suffix, headers: owner })).statusCode, 400);
  assert.equal(
    (await server.inject({ url: finance + '&propertyId=' + foreign.id, headers: owner }))
      .statusCode,
    403,
  );
  console.log(
    'System finance HTTP acceptance passed: real guards, tenant boundaries, query validation, currency isolation and empty reports.',
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
