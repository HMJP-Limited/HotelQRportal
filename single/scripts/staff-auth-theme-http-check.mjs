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
const { StaffAuthThemeController } =
  await import('../apps/api/dist/auth/staff-auth-theme.controller.js');
const { StaffAuthThemeService } = await import('../apps/api/dist/auth/staff-auth-theme.service.js');
const { JwtAuthGuard } = await import('../apps/api/dist/auth/guards/jwt-auth.guard.js');
const { RolesGuard } = await import('../apps/api/dist/auth/guards/roles.guard.js');
const prisma = new TenantPrismaClient();
const secret = 'isolated-test-secret-that-is-not-used-by-the-hotel';
class TestModule {}
Module({
  controllers: [StaffAuthThemeController],
  providers: [
    StaffAuthThemeService,
    JwtAuthGuard,
    RolesGuard,
    { provide: PrismaClient, useValue: prisma },
    {
      provide: ConfigService,
      useValue: new ConfigService({
        jwt: { secret },
        nodeEnv: 'test',
        deploymentMode: 'single',
        staff: { authTheme: 'aura' },
      }),
    },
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
    url: '/api/v1/staff/auth-appearance',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });
  assert.equal(response.statusCode, status, response.body);
  checks++;
  return response.json();
}
try {
  await request('GET', null, null, 401);
  await request('PUT', null, { theme: 'slate_access' }, 401);
  await request('GET', staff, null, 403);
  await request('PUT', staff, { theme: 'graphite_security' }, 403);
  await request('PUT', admin, { theme: 'graphite_security' }, 403);
  assert.equal((await request('GET', owner, null, 200)).theme, 'aura');
  await request('PUT', owner, { theme: 'unsupported' }, 400);
  await request('PUT', owner, { theme: 'cobalt_gateway' }, 400);
  await request('PUT', owner, { theme: 'midnight_rail' }, 400);
  await request('PUT', owner, { theme: 'slate_access', unknown: true }, 400);
  await request('PUT', owner, { theme: 'slate_access', propertyId: randomUUID() }, 403);
  const themeService = app.get(StaffAuthThemeService);
  for (const theme of [
    'slate_access',
    'hospitality_sand',
    'graphite_security',
    'quiet_focus',
    'shift_desk',
    'sage_courtyard',
    'ivory_identity',
    'access_hub',
  ]) {
    assert.equal((await request('PUT', owner, { theme }, 200)).theme, theme);
    assert.equal((await request('GET', owner, null, 200)).theme, theme);
    assert.equal(await themeService.publicTheme(), theme);
    checks++;
  }
  const sharedConfig = new ConfigService({
    deploymentMode: 'saas',
    staff: { authTheme: 'prompt' },
  });
  assert.equal(await new StaffAuthThemeService(prisma, sharedConfig).publicTheme(), 'prompt');
  const otherProperty = await prisma.property.create({
    data: { name: 'Unrelated HTTP hotel', groupId: randomUUID() },
  });
  await request('PUT', owner, { theme: 'quiet_focus' }, 200);
  assert.equal(
    (await prisma.property.findUnique({ where: { id: otherProperty.id } })).staffAuthTheme,
    null,
  );
  assert.equal(
    (await prisma.property.findUnique({ where: { id: property.id } })).staffPortalTheme,
    'slate_operations',
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { action: 'staff_auth.theme_changed', propertyId: property.id },
    }),
    9,
  );
  await request('PUT', owner, { theme: 'aura' }, 200);
  assert.equal(await themeService.publicTheme(), 'aura');
  console.log(
    `${checks} HTTP authentication, authorization, validation and persistence checks passed.`,
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
