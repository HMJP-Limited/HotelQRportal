// Runs only against an isolated database. It starts the compiled authentication module,
// exercises real JWT/role/step-up guards, and never uses hotel production credentials.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { io } from 'socket.io-client';
import { RealtimeModule } from '../dist/realtime/realtime.module.js';
import { RealtimeGateway } from '../dist/realtime/realtime.gateway.js';
import { Module, Global } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { AuthService } from '../dist/auth/auth.service.js';
import { AuthModule } from '../dist/auth/auth.module.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
import { AdminController } from '../dist/admin/admin.controller.js';
import { IntegrationConfigController } from '../dist/integrations/integration-config.controller.js';
import { ROLES_KEY } from '../dist/auth/roles.decorator.js';
const database = new URL(process.env.DATABASE_URL ?? '');
assert.equal(
  database.pathname,
  '/hotelqr_access_test',
  'HTTP acceptance requires the isolated test database',
);
const prisma = new PrismaClient();
const marker = randomUUID();
const property = await prisma.property.create({ data: { name: `HTTP access ${marker}` } });
const foreign = await prisma.property.create({ data: { name: `HTTP foreign ${marker}` } });
const outlet = await prisma.outlet.create({
  data: { propertyId: property.id, type: 'restaurant', nameI18n: { en: 'Test outlet' } },
});
const config = new ConfigService({
  database: { url: process.env.DATABASE_URL },
  deploymentMode: 'single',
  nodeEnv: 'test',
  staff: { authPropertyId: property.id, publicOrigin: 'https://staff.example.com' },
  superAdmin: { publicOrigin: 'https://admin.example.com' },
  mfa: { encryptionKey: Buffer.alloc(32, 31).toString('base64') },
  jwt: { secret: 'compiled-http-access-jwt-secret-with-32-characters' },
});
class Dependencies {}
Global()(Dependencies);
Module({
  providers: [
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: config },
  ],
  exports: [PrismaClient, ConfigService],
})(Dependencies);
class AcceptanceModule {}
Module({ imports: [Dependencies, AuthModule, RealtimeModule] })(AcceptanceModule);
const app = await NestFactory.create(AcceptanceModule, new FastifyAdapter(), { logger: false });
const fastify = app.getHttpAdapter().getInstance();
fastify.addHook('onRequest', (req, reply, done) =>
  tenantContextMiddleware(req.raw, reply.raw, done),
);
await app.listen(Number(process.env.STAFF_ACCESS_ACCEPTANCE_PORT ?? 0), '0.0.0.0');
await fastify.ready();
const guard = app.get(JwtAuthGuard);
let owner, runner;
const users = [];
async function identity(role, p = property.id, outletId) {
  const user = await prisma.user.create({
    data: {
      propertyId: p,
      email: `${role}-${randomUUID()}@example.invalid`,
      name: role,
      roleAssignments: {
        create: { propertyId: p, role, scope: outletId ? 'outlet' : 'property', outletId },
      },
    },
  });
  users.push(user.id);
  return {
    id: user.id,
    headers: { authorization: `Bearer ${guard.signJwt({ sub: user.id, type: 'access', av: 0 })}` },
  };
}
try {
  owner = await identity('group_admin');
  runner = await identity('runner');
  const administrator = await identity('property_admin'),
    scoped = await identity('group_admin', property.id, outlet.id),
    other = await identity('group_admin', foreign.id);
  const path = `/api/v1/superadmin/staff-access/properties/${property.id}`;
  assert.equal((await fastify.inject({ url: path })).statusCode, 401);
  for (const user of [runner, administrator, scoped, other])
    assert.equal((await fastify.inject({ url: path, headers: user.headers })).statusCode, 403);
  assert.equal((await fastify.inject({ url: path, headers: owner.headers })).statusCode, 200);
  assert.equal(
    (
      await fastify.inject({
        method: 'PUT',
        url: path + '/badges',
        headers: owner.headers,
        payload: { enabled: true },
      })
    ).statusCode,
    403,
  );
  const headers = {
    ...owner.headers,
    'x-step-up-token': guard.signJwt({ sub: owner.id, type: 'step_up' }, 300),
  };
  const timeoutUrl = path + '/timeouts';
  const defaultTimeouts = await fastify.inject({ url: timeoutUrl, headers: owner.headers });
  assert.equal(defaultTimeouts.statusCode, 200);
  assert.deepEqual(defaultTimeouts.json(), {
    revision: 0,
    policy: { idleMinutes: 15, loginHours: 12, inviteHours: 48, resetHours: 2 },
  });
  const policy = { idleMinutes: 5, loginHours: 8, inviteHours: 36, resetHours: 1 };
  const update = { method: 'PUT', url: timeoutUrl, payload: { policy, revision: 0 } };
  for (const user of [runner, administrator, scoped, other])
    assert.equal(
      (await fastify.inject({ url: timeoutUrl, headers: user.headers })).statusCode,
      403,
    );
  assert.equal((await fastify.inject({ ...update, headers: owner.headers })).statusCode, 403);
  assert.equal(
    (
      await fastify.inject({
        ...update,
        headers,
        payload: { revision: 0, policy: { ...policy, idleMinutes: 0 } },
      })
    ).statusCode,
    400,
  );
  const updated = await fastify.inject({ ...update, headers });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.deepEqual(updated.json(), { policy, revision: 1 });
  assert.equal((await fastify.inject({ ...update, headers })).statusCode, 409);
  const session = await app.get(AuthService).issueSession(runner.id);
  const staffHeaders = { authorization: 'Bearer ' + session.accessToken };
  const clockPath = '/api/v1/auth/session/clock';
  const clock = await fastify.inject({ url: clockPath, headers: staffHeaders });
  assert.equal(clock.statusCode, 200, clock.body);
  const activity = await fastify.inject({
    method: 'POST',
    url: '/api/v1/auth/session/activity',
    headers: staffHeaders,
  });
  assert.ok([200, 201].includes(activity.statusCode), activity.body);
  assert.equal(activity.json().expiresAt, clock.json().expiresAt);
  await prisma.staffRefreshSession.update({
    where: { id: clock.json().familyId },
    data: { idleUntil: new Date(Date.now() - 1) },
  });
  assert.equal((await fastify.inject({ url: clockPath, headers: staffHeaders })).statusCode, 401);
  assert.equal(
    (
      await fastify.inject({
        method: 'PUT',
        url: path + '/badges',
        headers,
        payload: { enabled: true },
      })
    ).statusCode,
    200,
  );
  const issued = await fastify.inject({
    method: 'POST',
    url: `/api/v1/superadmin/staff-access/staff/${runner.id}/cards`,
    headers,
    payload: {
      label: 'Front desk card',
      pin: '382795',
      expiresAt: new Date(Date.now() + 86400000 * 365).toISOString(),
      design: 'midnight_brass',
      orientation: 'landscape',
    },
  });
  assert.equal(issued.statusCode, 201, issued.body);
  const badge = issued.json();
  assert(!('credential' in badge));
  const invalid = await fastify.inject({
    method: 'POST',
    url: `/api/v1/superadmin/staff-access/staff/${runner.id}/cards`,
    headers,
    payload: { label: 'bad', pin: 'abc', expiresAt: 'bad-date' },
  });
  assert.equal(invalid.statusCode, 400);
  const exported = await fastify.inject({
    method: 'POST',
    url: '/api/v1/superadmin/staff-access/cards/export',
    headers,
    payload: { badgeIds: [badge.id], format: 'pdf', side: 'both' },
  });
  assert.equal(exported.statusCode, 201, exported.body);
  assert.equal(exported.headers['content-type'], 'application/pdf');
  assert.equal(exported.rawPayload.subarray(0, 4).toString(), '%PDF');
  assert.equal(exported.headers['cache-control'], 'no-store');
  for (const name of [
    'updateProperty',
    'updateCurrencyDisplay',
    'updateAllergenPolicy',
    'getRetentionPolicy',
    'updateRetentionPolicy',
    'listFinancialArchives',
    'createFinancialArchive',
    'staffDirectory',
    'queryAudit',
    'listConsents',
    'exportDsar',
    'eraseDsar',
  ])
    assert.deepEqual(
      Reflect.getMetadata(ROLES_KEY, AdminController.prototype[name]),
      ['group_admin'],
      `Moved API ${name} must be owner-only`,
    );
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, IntegrationConfigController), ['group_admin']);
  const status = await fastify.inject({ url: '/api/v1/auth/sso/status' });
  assert.equal(status.statusCode, 200);
  assert.equal(status.json().badgeEnabled, true);
  assert.equal(status.json().enabled, false);
  assert.equal(status.json().adminOrigin, 'https://admin.example.com');
  const gateway = app.get(RealtimeGateway),
    base = `http://127.0.0.1:${fastify.server.address().port}`;
  const until = async (check) => {
    const end = Date.now() + 4000;
    while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    assert(check(), 'Realtime assertion timed out');
  };
  const connect = (token) =>
    io(base + '/realtime', { transports: ['websocket'], auth: { token }, reconnection: false });
  const live = connect(runner.headers.authorization);
  let revoked = false,
    disconnected = false;
  live.on('auth.revoked', () => {
    revoked = true;
  });
  live.on('disconnect', () => {
    disconnected = true;
  });
  try {
    await until(() => gateway.server.sockets.get(live.id)?.data.auth?.kind === 'staff');
    await prisma.user.update({ where: { id: runner.id }, data: { authVersion: { increment: 1 } } });
    await until(() => revoked && disconnected);
  } finally {
    live.disconnect();
  }
  const stale = connect(runner.headers.authorization);
  let rejected = false;
  stale.on('auth.revoked', () => {
    rejected = true;
  });
  try {
    await until(() => rejected);
    assert(!gateway.server.sockets.get(stale.id)?.data.auth);
  } finally {
    stale.disconnect();
  }
  const expiring = connect(guard.signJwt({ sub: owner.id, type: 'access', av: 0 }, 2));
  let refreshed = false;
  expiring.on('auth.refresh', () => {
    refreshed = true;
  });
  try {
    await until(() => gateway.server.sockets.get(expiring.id)?.data.auth?.kind === 'staff');
    await until(() => refreshed && !expiring.connected);
  } finally {
    expiring.disconnect();
  }
  console.log(
    'Compiled realtime acceptance passed: committed access revocation closes sockets, old JWTs are rejected, and expiry asks clients to refresh.',
  );
  if (process.env.STAFF_ACCESS_ACCEPTANCE_FIXTURE)
    await writeFile(
      process.env.STAFF_ACCESS_ACCEPTANCE_FIXTURE,
      JSON.stringify({ headers, propertyId: property.id, staffId: runner.id, badgeId: badge.id }),
      { mode: 0o600 },
    );
  if (process.env.STAFF_ACCESS_ACCEPTANCE_PORT) {
    console.log('Compiled access acceptance server ready for edge verification.');
    await new Promise((resolve) => {
      process.once('SIGTERM', resolve);
      process.once('SIGINT', resolve);
    });
  }
  console.log(
    'Compiled HTTP acceptance passed: JWT authentication, owner and property isolation, outlet-scope rejection, step-up enforcement, validation, ID export, owner-only moved resources, and public capabilities.',
  );
} finally {
  await app.close();
  await prisma.roleAssignment.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.outlet.delete({ where: { id: outlet.id } });
  await prisma.property.deleteMany({ where: { id: { in: [property.id, foreign.id] } } });
  await prisma.$disconnect();
}
