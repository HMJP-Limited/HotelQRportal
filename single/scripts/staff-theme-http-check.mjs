// Exercise the built HTTP controller and real authentication/authorization guards
// against an isolated database. No workers or production queues are started.
import { createRequire } from 'node:module';
import { createHmac, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
if (!new URL(process.env.DATABASE_URL).pathname.startsWith('/hotelqr_theme_')) {
  throw new Error('Use an isolated hotelqr_theme_* test database');
}
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { ConfigService } = require('@nestjs/config');
const { FastifyAdapter } = require('@nestjs/platform-fastify');
const { PrismaClient } = require('@prisma/client');
const { TenantPrismaClient } = await import('../apps/api/dist/prisma/tenant-prisma-client.js');
const { tenantContextMiddleware } = await import('../apps/api/dist/prisma/tenant-context.js');
const { StaffAppearanceController } =
  await import('../apps/api/dist/superadmin/staff-appearance.controller.js');
const { StaffAppearanceService } =
  await import('../apps/api/dist/superadmin/staff-appearance.service.js');
const { JwtAuthGuard } = await import('../apps/api/dist/auth/guards/jwt-auth.guard.js');
const { RolesGuard } = await import('../apps/api/dist/auth/guards/roles.guard.js');
const prisma = new TenantPrismaClient();
const secret = 'isolated-test-secret-that-is-not-used-by-the-hotel';
class TestModule {}
Module({
  controllers: [StaffAppearanceController],
  providers: [
    StaffAppearanceService,
    JwtAuthGuard,
    RolesGuard,
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: new ConfigService({ jwt: { secret }, nodeEnv: 'test' }) },
  ],
})(TestModule);
const app = await NestFactory.create(TestModule, new FastifyAdapter(), { logger: false });
app
  .getHttpAdapter()
  .getInstance()
  .addHook('onRequest', (req, res, done) => tenantContextMiddleware(req.raw, res.raw, done));
await app.init();
const server = app.getHttpAdapter().getInstance();
await server.ready();
const marker = randomUUID();
const property = await prisma.property.create({
  data: { name: 'HTTP theme test', groupId: marker },
});
const token = async (role) => {
  const user = await prisma.user.create({
    data: {
      name: 'Theme HTTP test',
      email: `${role}-${marker}@example.invalid`,
      propertyId: property.id,
      status: 'active',
      roleAssignments: { create: { propertyId: property.id, role } },
    },
  });
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      sub: user.id,
      av: user.authVersion,
      type: 'access',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
    }),
  ).toString('base64url');
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
};
const owner = await token('group_admin');
const staff = await token('runner');
const admin = await token('property_admin');
let checks = 0;
async function request(method, token, payload, status) {
  const response = await server.inject({
    method,
    url: '/api/v1/staff/appearance',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });
  assert.equal(response.statusCode, status, response.body);
  checks++;
  return response.json();
}
try {
  await request('GET', null, null, 401);
  assert.equal((await request('GET', staff, null, 200)).theme, 'slate_operations');
  await request('PUT', staff, { theme: 'graphite_night' }, 403);
  await request('PUT', admin, { theme: 'graphite_night' }, 403);
  await request('PUT', owner, { theme: 'unsupported' }, 400);
  await request('PUT', owner, { theme: 'graphite_night', propertyId: randomUUID() }, 403);
  assert.equal(
    (await request('PUT', owner, { theme: 'graphite_night' }, 200)).theme,
    'graphite_night',
  );
  assert.equal((await request('GET', staff, null, 200)).theme, 'graphite_night');
  for (const theme of [
    'command_desk',
    'service_workspace',
    'minimal_ledger',
    'courtyard',
    'concierge',
    'heritage_desk',
    'night_shift',
    'dispatch',
    'focus_console',
  ]) {
    assert.equal((await request('PUT', owner, { theme }, 200)).theme, theme);
    assert.equal((await request('GET', staff, null, 200)).theme, theme);
    await request('PUT', staff, { theme }, 403);
  }
  await request('PUT', owner, { theme: 'slate_operations' }, 200);
  assert.equal((await request('GET', staff, null, 200)).theme, 'slate_operations');
  console.log(
    `${checks} HTTP authentication, authorization, validation and persistence checks passed.`,
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
