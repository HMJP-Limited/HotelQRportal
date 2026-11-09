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
  console.log(
    'System overview HTTP acceptance passed: real guards, three periods, input validation, group scope and empty data.',
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
