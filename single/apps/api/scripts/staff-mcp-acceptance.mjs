// Run only after migrating a disposable loopback database and starting a disposable Valkey.
import { setTimeout, clearTimeout } from 'node:timers';
import { Buffer } from 'node:buffer';
import { Redis } from 'ioredis';
import { URL, URLSearchParams } from 'node:url';
import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash, createHmac } from 'node:crypto';
import cookie from '@fastify/cookie';
import { ConfigService } from '@nestjs/config';
import { hashPassword } from '../dist/auth/password.js';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { PrismaClient } from '@prisma/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AppModule } from '../dist/app.module.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { MFA_ROLES, requiresAuthenticator } from '../dist/auth/mfa-policy.js';
import { MfaService } from '../dist/auth/mfa.service.js';
import { ReportMail } from '../dist/reports/report-mail.js';
import { groups, McpAccessService } from '../dist/mcp/access.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/hotelqr_mcp_test');
assert.equal(new URL(process.env.VALKEY_URL).hostname, '127.0.0.1');
assert.equal(process.env.STAFF_MCP_ORIGIN, 'https://mcp.example.test');
process.env.SUPERADMIN_PUBLIC_ORIGIN = 'https://qr-admin.example.test';
const db = new PrismaClient();
const app = await NestFactory.create(AppModule, new FastifyAdapter(), {
  logger: false,
  abortOnError: false,
});
const http = app.getHttpAdapter().getInstance();
http.addHook('onRequest', (req, rep, done) => tenantContextMiddleware(req.raw, rep.raw, done));
await app.register(cookie);
await app.listen(0, '127.0.0.1');
await http.ready();
const jwt = app.get(JwtAuthGuard);
const uuid = randomUUID,
  prefix = uuid().slice(0, 8),
  redirect = 'https://assistant.example.test/callback',
  resource = 'https://mcp.example.test/mcp';
const call = (method, url, headers, body) =>
  http.inject({ method, url, headers, ...(body === undefined ? {} : { payload: body }) });
const success = (res) => {
  assert.ok(
    res.statusCode >= 200 && res.statusCode < 300,
    res.statusCode + ' ' + res.payload.slice(0, 500),
  );
  return res.payload ? res.json() : null;
};
const bearer = (token) => ({ authorization: 'Bearer ' + token });
let sequence = 0;
async function rpc(token, method, params = {}) {
  const id = ++sequence;
  const response = await call(
    'POST',
    '/mcp',
    {
      ...bearer(token),
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
    { jsonrpc: '2.0', id, method, params },
  );
  if (!response.headers['content-type']?.startsWith('text/event-stream')) return success(response);
  const events = response.payload
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)));
  assert.equal(events.length, 2);
  assert.equal(events[0].method, 'notifications/tools/list_changed');
  assert.equal(events[1].id, id);
  return events[1];
}
const tool = async (t, name, args = {}) => {
  const res = await rpc(t, 'tools/call', { name, arguments: args });
  assert.ok(!res.error && !res.result?.isError, JSON.stringify(res));
  return JSON.parse(res.result.content[0].text);
};
const denied = async (t, name, args) => {
  const res = await rpc(t, 'tools/call', { name, arguments: args });
  assert.ok(res.error || res.result?.isError, 'Unexpected access to ' + name);
};
try {
  const hotel = await db.property.create({ data: { name: 'MCP ' + prefix } }),
    foreign = await db.property.create({ data: { name: 'Foreign ' + prefix } });
  app.get(ConfigService).set('staff.authPropertyId', hotel.id);
  const outlet = async (p) =>
    db.outlet.create({
      data: { propertyId: p.id, nameI18n: { en: 'Outlet ' + uuid() }, type: 'restaurant' },
    });
  const [one, two, three] = await Promise.all([outlet(hotel), outlet(hotel), outlet(foreign)]);
  const roles = [
    'group_admin',
    'property_admin',
    'hotel_manager',
    'kitchen',
    'bar',
    'runner',
    'waiter',
    'front_desk',
    'accountant',
    'cashier',
  ];
  // RFC 6238's public test seed, enrolled only in the disposable hotel.
  const testSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  async function user(role, propertyId, outletId) {
    const u = await db.user.create({
      data: {
        propertyId,
        email: uuid() + '@example.invalid',
        name: role,
        ...(requiresAuthenticator([{ role }])
          ? { mfaSecret: app.get(MfaService).encrypt(testSecret) }
          : {}),
        roleAssignments: {
          create: { role, propertyId, outletId, scope: outletId ? 'outlet' : 'property' },
        },
      },
    });
    if (['cashier', 'waiter', 'front_desk', 'runner', 'kitchen', 'bar'].includes(role))
      await db.staffShift.create({
        data: {
          origin: 'staff_login',
          propertyId,
          outletId,
          userId: u.id,
          role,
          createdBy: u.id,
          startsAt: new Date(Date.now() - 60000),
          endsAt: new Date(Date.now() + 3600000),
        },
      });
    const fid = role === 'group_admin' ? uuid() : undefined;
    if (fid) {
      const until = new Date(Date.now() + 30 * 60_000);
      await db.staffRefreshSession.create({
        data: {
          id: fid,
          familyId: fid,
          userId: u.id,
          tokenHash: uuid(),
          expiresAt: until,
          idleMinutes: 30,
          idleUntil: until,
          mfaAt: new Date(),
        },
      });
    }
    return {
      ...u,
      role,
      headers: bearer(
        jwt.signJwt({
          sub: u.id,
          type: 'access',
          av: u.authVersion,
          fid,
          ...(MFA_ROLES.has(role) ? { mfaAt: Date.now() } : {}),
        }),
      ),
      get step() {
        return jwt.signJwt({ sub: u.id, type: 'step_up', fid, jti: uuid() }, 300);
      },
    };
  }
  const people = Object.fromEntries(
    await Promise.all(
      roles.map(async (r) => [
        r,
        await user(r, hotel.id, ['group_admin', 'property_admin'].includes(r) ? null : one.id),
      ]),
    ),
  );
  const external = await user('group_admin', foreign.id, null);
  const admin = people.group_admin,
    ownerHeaders = () => ({ ...admin.headers, 'x-step-up-token': admin.step });
  const interactive = (account) =>
    account.role === 'group_admin'
      ? { ...account.headers, 'x-step-up-token': account.step }
      : account.headers;
  const base = '/api/v1/superadmin/staff-mcp/' + hotel.id;
  const noMfa = bearer(jwt.signJwt({ sub: admin.id, type: 'access', av: admin.authVersion }));
  assert.equal((await call('GET', base, noMfa)).statusCode, 401);
  assert.equal((await call('GET', base, external.headers)).statusCode, 403);
  assert.equal((await call('GET', base, people.bar.headers)).statusCode, 403);
  assert.equal((await call('PUT', base, admin.headers, { enabled: true })).statusCode, 403);
  const once = ownerHeaders();
  success(await call('PUT', base, once, { enabled: true }));
  const replay = await call('PUT', base, once, { enabled: true });
  assert.equal(replay.statusCode, 403);
  assert.equal(replay.json().error.code, 'STEP_UP_REQUIRED');
  const client = success(
    await call('POST', base + '/clients', ownerHeaders(), {
      name: 'Fixture client',
      redirects: [redirect],
      roles: [...roles, 'director', 'stock_keeper', 'supervisor'],
      groups,
      outletIds: [],
    }),
  );
  let firstExchange;
  async function connect(
    account,
    scope = groups.join(' '),
    outletId = one.id,
    clientId = client.id,
    callback = redirect,
  ) {
    const verifier = randomBytes(40).toString('base64url'),
      challenge = createHash('sha256').update(verifier).digest('base64url');
    const q = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callback,
      state: uuid(),
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope,
      resource,
    };
    const start = await call('GET', '/oauth/authorize?' + new URLSearchParams(q));
    assert.equal(start.statusCode, 302, start.payload);
    assert.equal(new URL(start.headers.location).origin, process.env.STAFF_PUBLIC_ORIGIN);
    const req = new URL(start.headers.location).searchParams.get('mcp_connect');
    if (MFA_ROLES.has(account.name)) {
      const missingFactor = bearer(
        jwt.signJwt({ sub: account.id, type: 'access', av: account.authVersion }),
      );
      const denied = await call('POST', '/api/v1/staff/mcp/connection', missingFactor, {
        request: req,
      });
      assert.equal(denied.statusCode, 401);
      assert.equal(denied.json().error.code, 'MFA_REQUIRED');
    }
    const preview = success(
      await call('POST', '/api/v1/staff/mcp/connection', interactive(account), { request: req }),
    );
    assert.equal(preview.redirect, callback);
    const input = { request: req, outletId, allow: true };
    const consent = await call('POST', '/api/v1/staff/mcp/consent', interactive(account), input);
    const link = new URL(success(consent).redirect);
    assert.equal(link.origin + link.pathname, callback);
    assert.equal(link.searchParams.get('iss'), process.env.STAFF_MCP_ORIGIN);
    assert.equal(link.searchParams.get('state'), q.state);
    const payload = {
      grant_type: 'authorization_code',
      code: link.searchParams.get('code'),
      code_verifier: verifier,
      redirect_uri: callback,
      resource,
      client_id: clientId,
    };
    assert.equal(
      (await call('POST', '/oauth/token', {}, { ...payload, code_verifier: 'a'.repeat(43) }))
        .statusCode,
      400,
    );
    if (clientId.startsWith('dcr_')) {
      assert.equal(
        (await call('POST', '/oauth/token', {}, { ...payload, client_id: clientId.slice(4, 40) }))
          .statusCode,
        400,
      );
    }
    const tokens = success(await call('POST', '/oauth/token', {}, payload));
    firstExchange ??= Date.now();
    assert.equal((await call('POST', '/oauth/token', {}, payload)).statusCode, 400);
    return tokens;
  }
  async function product(station) {
    const item = await db.menuItem.create({
      data: {
        propertyId: hotel.id,
        sku: uuid(),
        baseNameI18n: { en: station },
        baseDescI18n: { en: station },
      },
    });
    return db.outletMenuItem.create({
      data: { outletId: one.id, menuItemId: item.id, kitchenStation: station, priceMinor: 10000 },
    });
  }
  const [food, drink] = await Promise.all([product('general'), product('bar')]);
  async function order(o, status, bindings = [], claimedByStaff = null) {
    return db.order.create({
      data: {
        propertyId: o.propertyId,
        outletId: o.id,
        number: uuid(),
        status,
        currency: 'NGN',
        paymentMethod: 'cash_on_delivery',
        subtotalMinor: 10000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10000,
        claimedByStaff,
        items: {
          create: bindings.map((b) => ({
            outletMenuItemId: b.id,
            menuItemSnapshot: { name: b.kitchenStation },
            quantity: 1,
            unitPriceMinor: 10000,
            linePriceMinor: 10000,
          })),
        },
      },
    });
  }
  const [mixed, kitchen, ready, mine, theirs, otherOutlet, otherHotel] = await Promise.all([
    order(one, 'accepted', [food, drink]),
    order(one, 'placed', [food]),
    order(one, 'ready'),
    order(one, 'out_for_delivery', [], people.runner.id),
    order(one, 'out_for_delivery', [], people.waiter.id),
    order(two, 'placed'),
    order(three, 'placed'),
  ]);
  const issuer = success(await call('GET', '/.well-known/oauth-authorization-server'));
  assert.equal(issuer.registration_endpoint, process.env.STAFF_MCP_ORIGIN + '/oauth/register');
  const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const register = (url) =>
    call(
      'POST',
      '/oauth/register',
      {},
      { redirect_uris: [url], token_endpoint_auth_method: 'none' },
    );
  assert.equal((await register('https://unapproved.example.test/return')).statusCode, 400);
  const automatic = success(await register(callback));
  assert.equal(automatic.scope, 'identity orders');
  assert.equal(success(await register(callback)).client_id, automatic.client_id);
  const perConnection = 'https://chatgpt.com/connector/oauth/fixture_123';
  const alternate = success(await register(perConnection));
  assert.notEqual(alternate.client_id, automatic.client_id);
  assert.equal((await register(perConnection + '?next=https://example.test')).statusCode, 400);
  const badAuth = await call(
    'GET',
    '/oauth/authorize?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: automatic.client_id,
        redirect_uri: perConnection,
        code_challenge: 'a'.repeat(43),
        code_challenge_method: 'S256',
        resource,
      }),
  );
  assert.equal(badAuth.statusCode, 403);
  const password = randomBytes(30).toString('base64url');
  await db.user.update({
    where: { id: people.waiter.id },
    data: { passwordHash: await hashPassword(password) },
  });
  const login = success(
    await call('POST', '/api/v1/auth/login', {}, { email: people.waiter.email, password }),
  );
  const waiterSession = { headers: bearer(login.accessToken) };
  for (const role of roles) {
    const t = await connect(
      role === 'waiter' ? waiterSession : people[role],
      groups.join(' '),
      one.id,
      automatic.client_id,
      callback,
    );
    assert.equal(t.scope, 'identity orders');
    const before = ['accountant', 'hotel_manager'].includes(role)
      ? []
      : (await tool(t.access_token, 'list_orders', { outletId: one.id })).items;
    if (['accountant', 'hotel_manager'].includes(role))
      await denied(t.access_token, 'list_orders', { outletId: one.id });
    assert.ok(before.every((o) => o.id !== otherOutlet.id && o.id !== otherHotel.id));
    await denied(t.access_token, 'get_order', { outletId: two.id, orderId: otherOutlet.id });
    assert.ok(
      !(await rpc(t.access_token, 'tools/list')).result.tools.some(
        (x) => x.name === 'place_assisted_order',
      ),
    );
    if (role === 'hotel_manager')
      assert.equal(
        (await app.get(McpAccessService).bearer('Bearer ' + t.access_token)).actor.roles[0].role,
        role,
      );
    else assert.equal((await tool(t.access_token, 'get_my_scope', {})).roles[0].role, role);
  }
  const alternateTokens = await connect(
    waiterSession,
    'identity orders',
    one.id,
    alternate.client_id,
    perConnection,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/oauth/token',
        {},
        {
          grant_type: 'refresh_token',
          client_id: automatic.client_id,
          refresh_token: alternateTokens.refresh_token,
        },
      )
    ).statusCode,
    400,
  );
  const refreshed = success(
    await call(
      'POST',
      '/oauth/token',
      {},
      {
        grant_type: 'refresh_token',
        client_id: alternate.client_id,
        refresh_token: alternateTokens.refresh_token,
      },
    ),
  );
  success(
    await call(
      'POST',
      '/oauth/revoke',
      {},
      { client_id: alternate.client_id, token: refreshed.refresh_token },
    ),
  );
  assert.equal((await call('GET', '/mcp', bearer(refreshed.access_token))).statusCode, 401);
  console.log(
    'Dynamic registration, staff password sign-in, both ChatGPT callbacks, ten scoped roles, refresh and revocation passed.',
  );
  for (const role of ['director', 'stock_keeper']) {
    const specialist = await user(role, hotel.id, null);
    const session = await connect(specialist, groups.join(' '), null);
    const names = (await tool(session.access_token, 'get_my_scope')).tools;
    assert(names.includes('explain_my_access'));
    assert(names.includes(role === 'director' ? 'get_director_dashboard' : 'get_stores'));
    assert(!names.includes('confirm_collection') && !names.includes('place_assisted_order'));
    if (role === 'director') {
      assert(!names.includes('prepare_shift_request'));
      await tool(session.access_token, 'get_director_dashboard', {
        from: '2025-01-01T00:00',
        to: '2025-01-02T00:00',
      });
      const path = '/api/v1/staff/oversight/' + hotel.id + '/permissions/' + specialist.id;
      success(
        await call('PUT', path, ownerHeaders(), {
          director: true,
          granular: true,
          revision: 0,
          grants: ['finance'],
          schedules: [],
          hour: 8,
          target: 0,
        }),
      );
      const narrowed = await tool(session.access_token, 'get_my_scope');
      assert.deepEqual(narrowed.directorRights, ['finance']);
      assert(narrowed.tools.includes('get_director_distributions'));
      for (const toolName of [
        'get_director_trade',
        'get_executive_orders',
        'prepare_director_analysis',
        'review_director_exception',
      ])
        assert(!narrowed.tools.includes(toolName));
    } else await tool(session.access_token, 'get_stores', {});
    await denied(session.access_token, 'list_orders', { outletId: one.id });
    console.log('PASS specialist', role);
  }
  const monitor = await user('supervisor', hotel.id, one.id);
  await db.staffJobTitle.create({ data: { propertyId: hotel.id, name: 'Shift Supervisor' } });
  await db.user.update({
    where: { id: monitor.id },
    data: { staffDirectoryPropertyId: hotel.id, jobTitle: 'Shift Supervisor' },
  });
  const monitorToken = (await connect(monitor)).access_token;
  const scopeFor = (token) => app.get(McpAccessService).bearer('Bearer ' + token);
  const monitorScope = await scopeFor(monitorToken);
  const monitorTools = (await rpc(monitorToken, 'tools/list')).result.tools.map((t) => t.name);
  assert.deepEqual(monitorScope.oversight, ['transactions']);
  assert(!monitorTools.includes('get_team') && !monitorTools.includes('export_team'));
  await db.user.update({ where: { id: monitor.id }, data: { jobTitle: null } });
  const tokens = {};
  for (const role of roles) {
    const account = people[role];
    const token = (await connect(account)).access_token;
    tokens[role] = token;
    const init = await rpc(token, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'acceptance', version: '1' },
    });
    assert.equal(init.result.serverInfo.name, 'hotelqr-staff');
    const names = (await rpc(token, 'tools/list')).result.tools.map((t) => t.name);
    assert.equal(names.includes('accept_ticket'), ['kitchen', 'group_admin'].includes(role), role);
    assert.equal(
      names.includes('place_assisted_order'),
      ['cashier', 'waiter', 'front_desk', 'group_admin'].includes(role),
      role,
    );
    assert.equal(
      names.includes('confirm_collection'),
      ['cashier', 'group_admin'].includes(role),
      role,
    );
    assert.equal(
      names.includes('apply_check_split'),
      ['cashier', 'group_admin'].includes(role),
      role,
    );
    if (role === 'hotel_manager') {
      assert.equal((await scopeFor(token)).actor.roles[0].role, role);
      for (const name of [
        'list_orders',
        'place_assisted_order',
        'accept_ticket',
        'confirm_collection',
      ]) {
        assert(!names.includes(name));
        await denied(token, name, { outletId: one.id });
      }
      continue;
    }
    assert.deepEqual((await tool(token, 'get_my_scope', {})).tools, [...names].sort());
    await tool(token, 'get_hotel_information', {});
    assert.equal(names.includes('get_folio_pdf'), false);
    assert.equal(
      names.includes('get_kitchen_ticket'),
      ['kitchen', 'property_admin', 'group_admin'].includes(role),
    );
    assert.equal(
      names.includes('get_bar_ticket'),
      ['bar', 'property_admin', 'group_admin'].includes(role),
    );
    const sales = ['waiter', 'front_desk', 'cashier', 'property_admin', 'group_admin'].includes(
      role,
    );
    assert.equal(names.includes('get_order_document'), sales);
    assert.equal(names.includes('mark_incoming_order_seen'), sales);
    await denied(token, 'get_order_document', {
      outletId: one.id,
      orderId: otherHotel.id,
      document: 'check',
    });
    await denied(token, 'mark_incoming_order_seen', {
      outletId: two.id,
      orderId: otherOutlet.id,
      idempotencyKey: uuid(),
    });
    for (const [name, allowed] of Object.entries({
      list_my_orders: sales,
      list_incoming_orders: sales,
      get_my_daily_summary: sales,
      get_my_activity: !['accountant', 'hotel_manager'].includes(role),
      get_outlet_daily_summary: ['accountant', 'property_admin', 'group_admin'].includes(role),
    })) {
      assert.equal(names.includes(name), allowed, role + ' ' + name);
      await denied(token, name, { outletId: two.id });
      if (!allowed) {
        await denied(token, name, { outletId: one.id });
        continue;
      }
      const result = await tool(token, name, { outletId: one.id });
      assert.ok(result && !result.outlets && !result.bills, role + ' ' + name);
      if (name === 'get_my_activity') await tool(token, name, { outletId: one.id, period: 'week' });
      if (name === 'get_my_daily_summary') assert.equal(result.scope, 'mine');
      if (name === 'get_outlet_daily_summary') assert.equal(result.scope, 'outlet');
    }
    console.log('PASS', role, names.length, 'tools, positive and negative scopes');
    if (role === 'accountant') {
      assert.ok(names.includes('get_finance_summary'));
      await denied(token, 'list_orders', { outletId: one.id });
      assert.ok(
        names.every((n) =>
          [
            'get_my_access',
            'adjust_stock',
            'get_duty_stock',
            'get_executive_orders',
            'get_oversight_report',
            'get_stores',
            'get_team',
            'export_team',
            'list_my_shifts',
            'list_shift_handovers',
            'list_staff_approvals',
            'list_staff_notifications',
            'list_stock_requests',
            'prepare_read_notifications',
            'prepare_shift_handover',
            'prepare_shift_request',
            'prepare_stock_request',
            'record_stock_count',
            'get_my_scope',
            'explain_my_access',
            'get_hotel_information',
            'list_outlets',
            'get_command_status',
            'get_finance_summary',
            'get_outlet_daily_summary',
            'submit_expense',
            'prepare_closeout',
            'list_business_days',
            'close_business_day',
          ].includes(n),
        ),
        names.join(','),
      );
      continue;
    }
    const visible = (await tool(token, 'list_orders', { outletId: one.id })).items;
    const ids = visible.map((o) => o.id);
    assert.ok(!ids.includes(otherOutlet.id) && !ids.includes(otherHotel.id));
    await denied(token, 'get_order', { outletId: two.id, orderId: otherOutlet.id });
    await denied(token, 'get_order', { outletId: one.id, orderId: otherHotel.id });
    await denied(token, 'list_orders', { outletId: three.id });
    if (role === 'bar') {
      assert.deepEqual(ids, [mixed.id]);
      assert.deepEqual(
        visible[0].items.map((i) => i.name),
        ['bar'],
      );
      await denied(token, 'accept_ticket', {
        outletId: one.id,
        orderId: mixed.id,
        idempotencyKey: uuid(),
      });
    }
    if (role === 'runner') {
      assert.deepEqual(ids.sort(), [ready.id, mine.id].sort());
      await denied(token, 'get_order', { outletId: one.id, orderId: theirs.id });
    }
    if (role === 'kitchen') assert.deepEqual(ids.sort(), [mixed.id, kitchen.id].sort());
    console.log(
      role +
        ': ' +
        names.length +
        ' tools, ' +
        visible.length +
        ' fixture orders; foreign orders and outlets denied.',
    );
  }
  const outletPath = '/api/v1/staff/outlets/' + one.id;
  const manual = await order(one, 'placed');
  await db.order.update({ where: { id: manual.id }, data: { paymentMethod: 'manual_pos' } });
  const confirm = outletPath + '/manual-payments/' + manual.id + '/confirm';
  const proof = { amountMinor: 10000, reference: 'TEST-' + uuid() };
  const adminBill = await order(one, 'placed');
  await db.order.update({ where: { id: adminBill.id }, data: { paymentMethod: 'manual_pos' } });
  const adminConfirm = confirm.replace(manual.id, adminBill.id);
  assert.equal((await call('POST', adminConfirm, noMfa, proof)).statusCode, 401);
  success(
    await call('POST', adminConfirm, ownerHeaders(), { ...proof, reference: 'TEST-' + uuid() }),
  );
  assert.equal(await db.payment.count({ where: { orderId: adminBill.id, status: 'captured' } }), 1);
  for (const role of roles.filter((r) => !['cashier', 'group_admin'].includes(r))) {
    assert.equal((await call('POST', confirm, people[role].headers, proof)).statusCode, 403, role);
  }
  assert.equal(
    (await call('POST', confirm.replace(one.id, two.id), people.cashier.headers, proof)).statusCode,
    403,
  );
  success(await call('POST', confirm, people.cashier.headers, proof));
  assert.equal(await db.payment.count({ where: { orderId: manual.id, status: 'captured' } }), 1);
  assert.equal((await call('GET', outletPath + '/till', people.waiter.headers)).statusCode, 403);
  success(await call('GET', outletPath + '/checks', people.waiter.headers));
  const workspace = success(
    await call('GET', '/api/v1/admin/finance/workspace', people.accountant.headers),
  );
  assert.deepEqual(
    workspace.outlets.map((o) => o.id),
    [one.id],
  );
  success(
    await call(
      'GET',
      '/api/v1/admin/finance/report?' +
        new URLSearchParams({
          propertyId: hotel.id,
          outletId: one.id,
          from: '2026-01-01',
          to: '2026-01-02',
        }),
      people.accountant.headers,
    ),
  );
  assert.equal(
    (await call('GET', '/api/v1/admin/finance/workspace', people.cashier.headers)).statusCode,
    403,
  );
  assert.equal(
    (await call('GET', outletPath + '/checks', people.accountant.headers)).statusCode,
    403,
  );
  const prepareInvitation = 'prepare_staff_invitation';
  const email = uuid() + '@example.invalid';
  const invitation = {
    name: 'Fixture Manager',
    email,
    role: 'hotel_manager',
    outletId: null,
    idempotencyKey: uuid(),
  };
  const propertyOwner = (await connect(admin, groups.join(' '), null)).access_token;
  const ownerTools = (await rpc(propertyOwner, 'tools/list')).result.tools;
  const ownerNames = ownerTools.map((t) => t.name);
  assert.deepEqual(ownerNames, [...ownerNames].sort());
  assert.ok(ownerNames.length >= 200);
  console.log('Full owner directory', ownerNames.length);
  const auditOwner = (
    await connect(await user('group_admin', hotel.id, null), groups.join(' '), null)
  ).access_token;
  for (const name of [
    'get_my_access',
    'list_my_reports',
    'get_team',
    'list_access_groups',
    'get_transaction_privileges',
    'get_sku_catalogue',
    'get_stores',
    'get_finance_workspace',
    'list_categories',
    'list_rooms',
    'list_admin_outlets',
    'get_catalogue',
  ]) {
    console.log('Owner read', name);
    await tool(auditOwner, name);
  }
  await tool(auditOwner, 'prepare_collection', { outletId: one.id });
  await denied(auditOwner, 'prepare_collection', { outletId: three.id });
  assert.ok(
    ownerTools.every((t) => t.inputSchema.properties && t.annotations?.readOnlyHint !== undefined),
  );
  const initialDiscovery = (await tool(propertyOwner, 'get_my_scope')).discovery;
  assert.equal(initialDiscovery.lastListedSchemaRevision, initialDiscovery.schemaRevision);
  // A stale connection issues a normal read. The SDK should receive both the
  // result and an automatic tools/list refresh without reconnecting or writing.
  const authority = app.get(McpAccessService);
  const { grant } = await authority.bearer('Bearer ' + propertyOwner);
  await authority.rememberCatalogue(grant.id, 'old-schema');
  const refreshedTools = Promise.withResolvers();
  let notifications = 0;
  const sdk = new Client(
    { name: 'Discovery test', version: '1' },
    {
      listChanged: {
        tools: {
          autoRefresh: true,
          debounceMs: 0,
          onChanged(error, tools) {
            notifications++;
            if (error) refreshedTools.reject(error);
            else refreshedTools.resolve(tools);
          },
        },
      },
    },
  );
  await sdk.connect(
    new StreamableHTTPClientTransport(
      new URL('http://127.0.0.1:' + http.server.address().port + '/mcp'),
      { requestInit: { headers: bearer(propertyOwner) } },
    ),
  );
  const timeout = setTimeout(
    () => refreshedTools.reject(new Error('Tool refresh timed out')),
    5000,
  );
  try {
    const result = await sdk.callTool({ name: 'get_my_scope', arguments: {} });
    assert.deepEqual(result.structuredContent.data.tools, ownerNames);
    assert.deepEqual(
      (await refreshedTools.promise).map((t) => t.name),
      ownerNames,
    );
    const again = await sdk.callTool({ name: 'get_my_scope', arguments: {} });
    assert.equal(
      again.structuredContent.data.discovery.lastListedSchemaRevision,
      initialDiscovery.schemaRevision,
    );
    assert.equal(notifications, 1);
    console.log(
      'PASS MCP SDK refreshed the entire authorised catalogue on a stale read',
      ownerNames.length,
    );
  } finally {
    clearTimeout(timeout);
    await sdk.close();
  }
  assert.deepEqual((await tool(propertyOwner, 'get_my_scope', {})).tools, ownerNames);
  assert.equal(new Set(ownerNames).size, ownerNames.length);
  assert.ok(ownerNames.includes('get_folio_pdf'));
  assert.ok(ownerNames.includes('confirm_collection'));
  assert.ok(ownerTools.every((t) => t.inputSchema.type === 'object'));
  console.log('Property owner catalogue', JSON.stringify(ownerNames));
  const missing = [
    'get_bar_ticket',
    'get_folio_pdf',
    'get_hotel_information',
    'get_kitchen_ticket',
    'get_my_activity',
    'get_my_daily_summary',
    'get_order_document',
    'get_outlet_daily_summary',
    'list_incoming_orders',
    'list_my_orders',
    'mark_incoming_order_seen',
  ];
  const diagnostic = await tool(propertyOwner, 'explain_my_access', {
    tool: 'confirm_collection',
    visibleTools: ownerNames.filter((n) => !missing.includes(n)),
  });
  assert.equal(diagnostic.reason, 'allowed');
  assert.deepEqual(diagnostic.missingInClient, missing);
  for (const name of [
    'list_fiscal_exceptions',
    'get_integration_health',
    'list_webhook_failures',
    'get_device_fleet',
    'list_pos_update_issues',
    'get_property_settings_summary',
    'get_loyalty_summary',
    'list_mcp_access',
    'get_mcp_activity_summary',
    'get_data_governance_summary',
    'list_report_schedules',
    'list_notification_rules',
    'get_guest_card_settings',
  ]) {
    const result = await tool(propertyOwner, name);
    assert.ok(
      !/secretEncrypted|accessHash|credentialsRef|providerRawResponse|tokenHash/.test(
        JSON.stringify(result),
      ),
      name,
    );
    await denied(tokens.waiter, name, {});
  }
  const change = { kind: 'outlet', id: one.id, changes: { leadTimeMinutes: 22 } };
  const preview = await tool(propertyOwner, 'preview_destination_changes', change);
  assert.equal(preview.changes.leadTimeMinutes, 22);
  await denied(propertyOwner, 'preview_destination_changes', { ...change, id: three.id });
  const stock = await tool(propertyOwner, 'prepare_stock_movement', {
    menuItemId: food.menuItemId,
    movement: {
      kind: 'receive',
      source: 'shared',
      quantity: 2,
      unitsPerPack: 6,
      reason: 'Fixture receipt',
      revision: 0,
      requestId: uuid(),
    },
    idempotencyKey: uuid(),
  });
  assert.equal(stock.preview.balances[0].after, 12);
  assert.equal(await db.stockBalance.count({ where: { menuItemId: food.menuItemId } }), 0);
  const promotion = await tool(propertyOwner, 'prepare_promotion', {
    action: 'create',
    outletMenuItemId: food.id,
    data: { priceMinor: 8000, nameI18n: { en: 'Mock offer' } },
    idempotencyKey: uuid(),
  });
  assert.equal(promotion.preview.item.priceMinor, 10000);
  assert.equal(await db.promotion.count({ where: { outletMenuItemId: food.id } }), 0);
  const pause = {
    outletId: one.id,
    paused: true,
    reason: 'Scoped fixture test',
    idempotencyKey: uuid(),
  };
  await denied(propertyOwner, 'prepare_outlet_pause', { ...pause, outletId: three.id });
  await denied(tokens.group_admin, 'prepare_outlet_pause', pause);
  const proposed = await tool(propertyOwner, 'prepare_outlet_pause', pause);
  const actionPath = '/api/v1/staff/mcp/actions/' + proposed.commandId;
  assert.equal(success(await call('GET', actionPath, admin.headers)).requiresStepUp, true);
  assert.equal((await call('POST', actionPath, admin.headers, { approve: true })).statusCode, 403);
  assert.equal(
    success(await call('POST', actionPath, ownerHeaders(), { approve: false })).status,
    'declined',
  );
  assert.equal(
    (await db.outlet.findUniqueOrThrow({ where: { id: one.id } })).isAcceptingOrders,
    true,
  );
  console.log('PASS discovery comparison, restricted administrator reads and protected proposal.');
  const ownerGrant = (await connect(admin, 'identity staff_invitations', null)).access_token;
  const limitedOwner = (await connect(admin, 'identity', null)).access_token;
  for (const token of [...Object.values(tokens), limitedOwner]) {
    const catalogue = (await rpc(token, 'tools/list')).result.tools;
    assert.ok(!catalogue.some((t) => t.name === prepareInvitation));
    await denied(token, prepareInvitation, invitation);
  }
  await denied(ownerGrant, prepareInvitation, { ...invitation, outletId: three.id });
  const prepared = await tool(ownerGrant, prepareInvitation, invitation);
  const queue = await tool(ownerGrant, 'list_pending_invitation_approvals');
  assert.equal(queue.items[0].confirmationUrl, prepared.confirmationUrl);
  assert.equal(queue.total, 1);
  assert.equal((await tool(propertyOwner, 'list_pending_invitation_approvals')).total, 0);
  for (const token of [limitedOwner, tokens.group_admin, tokens.waiter]) {
    await denied(token, 'list_pending_invitation_approvals', {});
    await denied(token, 'list_staff_invitations', {});
    assert.equal((await tool(token, 'get_my_scope')).invitations, undefined);
  }
  const reviewPath = base + '/invitations/' + prepared.commandId;
  assert.equal(prepared.status, 'pending');
  assert.equal(
    prepared.confirmationUrl,
    process.env.SUPERADMIN_PUBLIC_ORIGIN +
      '/access/staff-mcp?property=' +
      hotel.id +
      '&invitation=' +
      prepared.commandId,
  );
  assert.deepEqual(prepared.preview, {
    name: invitation.name,
    email,
    role: 'General Manager (Hotel Manager)',
    property: hotel.name,
    outlet: 'Entire property',
  });
  assert.equal(
    (await tool(ownerGrant, prepareInvitation, invitation)).commandId,
    prepared.commandId,
  );
  await denied(ownerGrant, prepareInvitation, { ...invitation, role: 'cashier' });
  assert.ok(
    success(await call('GET', base + '/invitations', admin.headers)).some(
      (i) => i.id === prepared.commandId,
    ),
  );
  assert.equal((await call('GET', reviewPath, external.headers)).statusCode, 403);
  assert.equal((await call('GET', reviewPath, people.hotel_manager.headers)).statusCode, 403);
  assert.equal(
    (
      await call('POST', '/api/v1/staff/mcp/actions/' + prepared.commandId, ownerHeaders(), {
        approve: true,
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (await call('POST', reviewPath, ownerHeaders(), { approve: true, role: 'group_admin' }))
      .statusCode,
    400,
  );
  for (const headers of [admin.headers, { ...admin.headers, 'x-step-up-token': external.step }]) {
    const withoutProof = await call('POST', reviewPath, headers, { approve: true });
    assert.equal(withoutProof.statusCode, 403);
    assert.equal(withoutProof.json().error.code, 'STEP_UP_REQUIRED');
  }
  assert.equal(success(await call('GET', reviewPath, admin.headers)).status, 'pending');
  const deliveries = { propertyId: hotel.id, event: 'staff.invitation' };
  assert.equal(await db.user.count({ where: { email } }), 0);
  assert.equal(await db.notificationDelivery.count({ where: deliveries }), 0);
  const second = await tool(ownerGrant, prepareInvitation, {
    ...invitation,
    idempotencyKey: uuid(),
  });
  assert.equal(
    success(
      await call('POST', base + '/invitations/' + second.commandId, ownerHeaders(), {
        approve: false,
      }),
    ).status,
    'declined',
  );
  assert.equal(
    success(
      await call('POST', base + '/invitations/' + second.commandId, ownerHeaders(), {
        approve: true,
      }),
    ).status,
    'declined',
  );
  const expired = await tool(ownerGrant, prepareInvitation, {
    ...invitation,
    idempotencyKey: uuid(),
  });
  await db.mcpCommand.update({
    where: { id: expired.commandId },
    data: { expiresAt: new Date(0) },
  });
  assert.equal(
    (
      await call('POST', base + '/invitations/' + expired.commandId, ownerHeaders(), {
        approve: true,
      })
    ).statusCode,
    409,
  );
  const blockedDuplicate = await tool(ownerGrant, prepareInvitation, {
    ...invitation,
    idempotencyKey: uuid(),
  });
  await db.reportEmailChannel.create({
    data: {
      propertyId: hotel.id,
      enabled: true,
      testedAt: new Date(),
      testedRevision: 0,
      fromEmail: 'hotel@example.invalid',
    },
  });
  let sent = 0;
  const originalMail = ReportMail.prototype.send;
  ReportMail.prototype.send = async (_channel, to, subject, body) => {
    assert.equal(to, email);
    assert.ok(subject.includes(hotel.name) && body.includes('/activate#token='));
    sent++;
    return 'fixture-message';
  };
  await db.user.update({
    where: { id: admin.id },
    data: {
      mfaSecret: app.get(MfaService).encrypt(testSecret),
      passwordHash: await hashPassword(password),
    },
  });
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', '12345678901234567890').update(counter).digest();
  const code = String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(
    6,
    '0',
  );
  const fresh = success(await call('POST', '/api/v1/auth/mfa/step-up', admin.headers, { code }));
  const approved = success(
    await call(
      'POST',
      reviewPath,
      { ...admin.headers, 'x-step-up-token': fresh.stepUpToken },
      { approve: true },
    ),
  );
  assert.equal(approved.status, 'completed');
  assert.deepEqual(approved.result, { emailDelivery: 'email_accepted' });
  assert.equal(
    success(await call('POST', reviewPath, ownerHeaders(), { approve: true })).status,
    'completed',
  );
  const inviteReceipt = await tool(ownerGrant, 'get_command_status', {
    commandId: prepared.commandId,
  });
  assert.deepEqual(inviteReceipt.result, approved.result);
  assert.ok(
    !/activationUrl|hqs_invite_|stepUpToken|checkoutUrl/.test(
      JSON.stringify([inviteReceipt, approved]),
    ),
  );
  assert.ok(
    (
      await call('POST', base + '/invitations/' + blockedDuplicate.commandId, ownerHeaders(), {
        approve: true,
      })
    ).statusCode >= 400,
  );
  await denied(ownerGrant, prepareInvitation, { ...invitation, idempotencyKey: uuid() });
  const invited = await db.user.findUniqueOrThrow({
    where: { email },
    include: { roleAssignments: true },
  });
  assert.equal(invited.status, 'invited');
  assert.deepEqual(
    invited.roleAssignments.map((r) => [r.role, r.propertyId, r.outletId]),
    [['hotel_manager', hotel.id, null]],
  );
  assert.equal(await db.staffCredentialToken.count({ where: { userId: invited.id } }), 1);
  assert.equal(
    await db.notificationDelivery.count({ where: { ...deliveries, status: 'accepted' } }),
    1,
  );
  assert.equal(sent, 1);
  const pendingInvites = await tool(ownerGrant, 'list_staff_invitations', { search: email });
  assert.equal(pendingInvites.items.length, 1);
  const recipient = pendingInvites.items[0];
  assert.equal(recipient.staffId, invited.id);
  assert.equal(recipient.status, 'awaiting_activation');
  assert.equal(recipient.assignments[0].role, 'hotel_manager');
  assert.equal(recipient.emailDelivery.status, 'accepted');
  assert.equal(recipient.emailDelivery.evidence, 'linked');
  assert.ok(!JSON.stringify(pendingInvites).includes(email));
  assert.ok(
    !/activationUrl|hqs_invite_|tokenHash|providerMessageId/.test(JSON.stringify(pendingInvites)),
  );
  const scopeSummary = (await tool(ownerGrant, 'get_my_scope')).invitations;
  assert.equal(scopeSummary.awaitingActivation.total, 1);
  const reviewLink = new URL(scopeSummary.awaitingActivation.items[0].resendReviewUrl);
  assert.equal(reviewLink.pathname, '/access/staff');
  assert.equal(reviewLink.searchParams.get('resend'), invited.id);
  assert.equal(reviewLink.searchParams.get('issued'), String(invited.invitedAt.getTime()));
  assert.equal(scopeSummary.awaitingActivation.items[0].emailDelivery.status, 'accepted');
  assert.ok(!JSON.stringify(scopeSummary).includes(email));
  const detail = () => tool(ownerGrant, 'get_staff_invitation', { staffId: invited.id });
  await denied(limitedOwner, 'get_staff_invitation', { staffId: invited.id });
  await db.notificationDelivery.updateMany({ where: deliveries, data: { status: 'delivered' } });
  assert.equal((await detail()).emailDelivery.status, 'delivered');
  const credential = await db.staffCredentialToken.findFirstOrThrow({
    where: { userId: invited.id, purpose: 'invite' },
  });
  await db.staffCredentialToken.update({
    where: { id: credential.id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await detail()).status, 'expired');
  assert.equal((await tool(ownerGrant, 'list_staff_invitations')).items.length, 0);
  // Exercise records written before the mail ledger included a credential key or address hash.
  await db.notificationDelivery.updateMany({
    where: deliveries,
    data: {
      dedupKey: 'system:' + uuid(),
      recipientAddressHash: null,
      createdAt: new Date(credential.createdAt.getTime() + 10),
    },
  });
  const older = await detail();
  assert.equal(older.emailDelivery.evidence, 'legacy_masked_time_match');
  assert.equal(older.emailDelivery.status, 'delivered');
  await db.notificationDelivery.updateMany({
    where: deliveries,
    data: { createdAt: new Date(credential.createdAt.getTime() + 1000) },
  });
  assert.equal((await detail()).emailDelivery.status, 'unknown');
  const activatedAt = new Date();
  await db.staffCredentialToken.update({
    where: { id: credential.id },
    data: { expiresAt: credential.expiresAt, consumedAt: activatedAt },
  });
  await db.user.update({ where: { id: invited.id }, data: { status: 'active', activatedAt } });
  assert.equal((await detail()).status, 'activated');
  assert.equal(
    (await tool(ownerGrant, 'list_staff_invitations', { status: 'activated' })).items[0].staffId,
    invited.id,
  );
  console.log(
    'PASS invitation approvals, issued, accepted, delivered, expired and activated states.',
  );
  const directEmail = uuid() + '@example.invalid';
  const directBody = {
    name: 'Direct Invite Fixture',
    email: directEmail,
    role: 'hotel_manager',
    outletId: null,
    propertyId: hotel.id,
  };
  const directPath = '/api/v1/admin/staff/invitations';
  const ownerLogin = success(
    await call('POST', '/api/v1/auth/login', {}, { email: admin.email, password, mfaCode: code }),
  );
  const signedInOwner = bearer(ownerLogin.accessToken);
  const { fid } = jwt.verifyJwt(ownerLogin.accessToken);
  assert.ok(fid);
  const confirmedOwner = () => ({
    ...signedInOwner,
    'x-step-up-token': jwt.signJwt({ sub: admin.id, type: 'step_up', fid, jti: uuid() }, 300),
  });
  for (const [headers, expected] of [
    [{}, 401],
    [waiterSession.headers, 403],
    [admin.headers, 403],
    [bearer(ownerGrant), 401],
  ]) {
    assert.equal((await call('POST', directPath, headers, directBody)).statusCode, expected);
  }
  assert.equal(
    (await call('POST', directPath, confirmedOwner(), { ...directBody, propertyId: foreign.id }))
      .statusCode,
    403,
  );
  assert.equal(await db.user.count({ where: { email: directEmail } }), 0);
  // A signed-in owner still needs separate approval to execute an MCP invitation.
  assert.equal((await call('POST', reviewPath, signedInOwner, { approve: true })).statusCode, 403);
  ReportMail.prototype.send = async (_channel, to, subject, body) => {
    assert.equal(to, directEmail);
    assert.ok(subject.includes(hotel.name) && body.includes('/activate#token='));
    sent++;
    return 'direct-fixture-message';
  };
  const direct = success(await call('POST', directPath, confirmedOwner(), directBody));
  assert.equal(direct.delivery, 'email_accepted');
  const role = await db.roleAssignment.findFirstOrThrow({ where: { userId: direct.user.id } });
  assert.equal(role.propertyId, hotel.id);
  assert.equal(role.role, 'hotel_manager');
  assert.equal(role.outletId, null);
  assert.equal(sent, 2);
  const resendTool = 'prepare_staff_invitation_resend';
  const resendInput = { email: directEmail, idempotencyKey: uuid() };
  const resendUrl = directPath.replace(
    '/invitations',
    '/' + direct.user.id + '/invitations/resend',
  );
  const getDirect = () =>
    db.user.findUniqueOrThrow({
      where: { id: direct.user.id },
      include: { roleAssignments: true },
    });
  const prior = await getDirect();
  const resendBody = {
    email: prior.email,
    propertyId: hotel.id,
    invitedAt: prior.invitedAt.toISOString(),
  };
  for (const token of [limitedOwner, tokens.waiter, tokens.group_admin])
    await denied(token, resendTool, resendInput);
  await denied(ownerGrant, resendTool, { staffId: invited.id, idempotencyKey: uuid() });
  await denied(ownerGrant, resendTool, { ...resendInput, role: 'cashier' });
  for (const [headers, expected] of [
    [{}, 401],
    [admin.headers, 403],
    [waiterSession.headers, 403],
  ]) {
    assert.equal((await call('POST', resendUrl, headers, resendBody)).statusCode, expected);
  }
  for (const [patch, expected] of [
    [{ role: 'cashier' }, 400],
    [{ email }, 409],
    [{ propertyId: foreign.id }, 403],
  ]) {
    assert.equal(
      (await call('POST', resendUrl, confirmedOwner(), { ...resendBody, ...patch })).statusCode,
      expected,
    );
  }
  const resend = await tool(ownerGrant, resendTool, resendInput);
  const stale = await tool(ownerGrant, resendTool, {
    staffId: direct.user.id,
    idempotencyKey: uuid(),
  });
  assert.equal(resend.preview.operation, 'resend');
  assert.equal(resend.preview.outlet, 'Entire property');
  assert.equal(resend.commandId, (await tool(ownerGrant, resendTool, resendInput)).commandId);
  assert.ok(
    (await tool(ownerGrant, 'list_pending_invitation_approvals')).items.some(
      (i) => i.commandId === resend.commandId && i.operation === 'resend',
    ),
  );
  const resendReview = base + '/invitations/' + resend.commandId;
  assert.equal(
    (await call('POST', resendReview, signedInOwner, { approve: true })).statusCode,
    403,
  );
  assert.equal(
    (
      await call('POST', '/api/v1/staff/mcp/actions/' + resend.commandId, ownerHeaders(), {
        approve: true,
      })
    ).statusCode,
    404,
  );
  assert.equal(sent, 2);
  for (let i = 0; i < 2; i++) {
    const receipt = success(await call('POST', resendReview, ownerHeaders(), { approve: true }));
    assert.deepEqual(receipt.result, { emailDelivery: 'email_accepted' });
    assert.ok(!/activationUrl|hqs_invite_|tokenHash/.test(JSON.stringify(receipt)));
  }
  assert.equal(sent, 3);
  assert.equal(
    (
      await call('POST', base + '/invitations/' + stale.commandId, ownerHeaders(), {
        approve: true,
      })
    ).statusCode,
    409,
  );
  assert.equal((await call('POST', resendUrl, confirmedOwner(), resendBody)).statusCode, 409);
  const current = await getDirect();
  assert.deepEqual(current.roleAssignments, prior.roleAssignments);
  const links = await db.staffCredentialToken.findMany({
    where: { userId: current.id, purpose: 'invite' },
    orderBy: { createdAt: 'asc' },
  });
  assert.equal(links.length, 2);
  assert.ok(links[0].revokedAt && !links[1].revokedAt);
  assert.equal(
    (await tool(ownerGrant, 'get_staff_invitation', { staffId: current.id })).emailDelivery
      .evidence,
    'linked',
  );

  // A pending, unassigned waiter must stay unassigned even after a concurrent resend.
  const unassigned = success(
    await call('POST', directPath, confirmedOwner(), {
      ...directBody,
      role: 'waiter',
      outletId: 'unassigned',
    }),
  );
  assert.equal(unassigned.user.id, prior.id);
  const unassignedUser = await getDirect();
  const unassignedBody = { ...resendBody, invitedAt: unassignedUser.invitedAt.toISOString() };
  const unassignedPreview = await tool(ownerGrant, resendTool, {
    ...resendInput,
    idempotencyKey: uuid(),
  });
  assert.match(unassignedPreview.preview.outlet, /Unassigned/);
  assert.match(unassignedPreview.preview.role, /intended/);
  const attempts = await Promise.all(
    [1, 2].map(() => call('POST', resendUrl, confirmedOwner(), unassignedBody)),
  );
  assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [201, 409]);
  assert.equal(sent, 5);
  assert.ok(!/activationUrl|hqs_invite_/.test(attempts.map((r) => r.payload).join('')));
  const unchanged = await getDirect();
  assert.deepEqual(unchanged.roleAssignments, []);
  assert.equal(unchanged.status, 'invited');
  assert.equal(
    await db.auditLog.count({ where: { action: 'staff.invitation.resent', targetId: prior.id } }),
    2,
  );
  assert.equal(
    await db.staffCredentialToken.count({
      where: { userId: prior.id, purpose: 'invite', revokedAt: null, consumedAt: null },
    }),
    1,
  );
  console.log(
    'PASS invitation resend, owner MFA, replay, pending-only, stale requests and unchanged access.',
  );
  // Correcting a recipient revokes the previous link. Keep the same staff record and access.
  const reissueTool = 'prepare_staff_invitation_reissue';
  const reissueUrl = resendUrl.replace('/resend', '/reissue');
  const revokeCurrent = async () => {
    const revoked = await db.staffCredentialToken.updateMany({
      where: { userId: prior.id, purpose: 'invite', revokedAt: null, consumedAt: null },
      data: { revokedAt: new Date() },
    });
    assert.equal(revoked.count, 1);
  };
  await denied(ownerGrant, reissueTool, { staffId: prior.id, idempotencyKey: uuid() });
  const oldBody = { ...unassignedBody, invitedAt: unchanged.invitedAt.toISOString() };
  assert.equal((await call('POST', reissueUrl, confirmedOwner(), oldBody)).statusCode, 409);
  await revokeCurrent();
  const correctedEmail = uuid() + '@example.invalid';
  await db.user.update({ where: { id: prior.id }, data: { email: correctedEmail } });
  ReportMail.prototype.send = async (_channel, to, subject, body) => {
    assert.equal(to, correctedEmail);
    assert.ok(body.includes('/activate#token='));
    sent++;
    return 'corrected-fixture';
  };
  const correctedStatus = () => tool(ownerGrant, 'get_staff_invitation', { staffId: prior.id });
  const revokedInvite = await correctedStatus();
  assert.equal(revokedInvite.status, 'revoked');
  assert.equal(revokedInvite.emailDelivery.evidence, 'previous_address');
  const reissueReviewLink = async () =>
    (await tool(ownerGrant, 'get_my_scope')).invitations.sample.items.find(
      (i) => i.staffId === prior.id,
    ).reissueReviewUrl;
  const url = new URL(await reissueReviewLink());
  assert.equal(url.searchParams.get('reissue'), prior.id);
  assert.equal(url.searchParams.get('issued'), String(unchanged.invitedAt.getTime()));
  const correctedBody = { ...oldBody, email: correctedEmail };
  const reissueInput = { email: correctedEmail, idempotencyKey: uuid() };
  for (const token of [limitedOwner, tokens.waiter, tokens.group_admin])
    await denied(token, reissueTool, reissueInput);
  await denied(ownerGrant, resendTool, reissueInput);
  await denied(ownerGrant, reissueTool, { email: directEmail, idempotencyKey: uuid() });
  await denied(ownerGrant, reissueTool, { staffId: invited.id, idempotencyKey: uuid() });
  await denied(ownerGrant, reissueTool, { ...reissueInput, role: 'cashier' });
  assert.equal((await call('POST', resendUrl, confirmedOwner(), correctedBody)).statusCode, 409);
  assert.equal((await call('POST', reissueUrl, confirmedOwner(), oldBody)).statusCode, 409);
  assert.equal(
    (await call('POST', reissueUrl, waiterSession.headers, correctedBody)).statusCode,
    403,
  );
  assert.equal(
    (await call('POST', reissueUrl, confirmedOwner(), { ...correctedBody, propertyId: foreign.id }))
      .statusCode,
    403,
  );
  const reissue = await tool(ownerGrant, reissueTool, reissueInput);
  assert.equal(reissue.preview.operation, 'reissue');
  assert.match(reissue.preview.outlet, /Unassigned/);
  assert.match(reissue.preview.role, /intended/);
  const reissueReview = base + '/invitations/' + reissue.commandId;
  assert.equal(
    (await call('POST', reissueReview, signedInOwner, { approve: true })).statusCode,
    403,
  );
  assert.equal(sent, 5);
  for (let i = 0; i < 2; i++) {
    const receipt = success(await call('POST', reissueReview, ownerHeaders(), { approve: true }));
    assert.deepEqual(receipt.result, { emailDelivery: 'email_accepted' });
    assert.ok(!/activationUrl|hqs_invite_|tokenHash/.test(JSON.stringify(receipt)));
  }
  assert.equal(sent, 6);
  assert.equal((await correctedStatus()).emailDelivery.evidence, 'linked');
  assert.equal((await correctedStatus()).status, 'awaiting_activation');
  assert.deepEqual((await getDirect()).roleAssignments, []);
  assert.equal((await call('POST', reissueUrl, confirmedOwner(), correctedBody)).statusCode, 409);
  await revokeCurrent();
  const nextBody = { ...correctedBody, invitedAt: (await getDirect()).invitedAt.toISOString() };
  const concurrent = await Promise.all(
    [1, 2].map(() => call('POST', reissueUrl, confirmedOwner(), nextBody)),
  );
  assert.deepEqual(concurrent.map((r) => r.statusCode).sort(), [201, 409]);
  assert.equal(sent, 7);
  const afterReissue = await getDirect();
  assert.deepEqual(afterReissue.roleAssignments, []);
  assert.equal(afterReissue.email, correctedEmail);
  const credentials = await db.staffCredentialToken.findMany({
    where: { userId: prior.id, purpose: 'invite' },
    orderBy: { createdAt: 'desc' },
  });
  assert.equal(credentials[0].revokedAt, null);
  assert.ok(credentials.slice(1).every((t) => t.revokedAt));
  assert.equal(
    await db.auditLog.count({ where: { action: 'staff.invitation.reissued', targetId: prior.id } }),
    2,
  );
  console.log(
    'PASS invitation reissue, corrected recipient, owner approval, concurrency and unchanged access.',
  );
  const correctTool = 'prepare_staff_invitation_correct',
    deleteTool = 'prepare_staff_invitation_delete';
  const correctUrl = resendUrl.replace('/resend', '/correct'),
    deleteUrl = resendUrl.replace('/resend', '/delete');
  const snapshot = (person) => ({
    propertyId: hotel.id,
    email: person.email,
    invitedAt: person.invitedAt.toISOString(),
  });
  const revisedEmail = uuid() + '@example.invalid';
  const correctedRequest = { ...snapshot(afterReissue), newEmail: revisedEmail };
  const editInput = { staffId: prior.id, newEmail: revisedEmail, idempotencyKey: uuid() };
  for (const token of [limitedOwner, tokens.waiter, tokens.group_admin]) {
    await denied(token, correctTool, editInput);
    await denied(token, deleteTool, { staffId: prior.id, idempotencyKey: uuid() });
  }
  for (const action of ['correct', 'delete']) {
    const path = action === 'delete' ? deleteUrl : correctUrl;
    const body = action === 'delete' ? snapshot(afterReissue) : correctedRequest;
    assert.equal((await call('POST', path, waiterSession.headers, body)).statusCode, 403);
    assert.equal(
      (await call('POST', path, confirmedOwner(), { ...body, propertyId: foreign.id })).statusCode,
      403,
    );
    assert.equal(
      (await call('POST', path, confirmedOwner(), { ...body, role: 'hotel_manager' })).statusCode,
      400,
    );
    assert.equal(
      (await call('POST', path, confirmedOwner(), { ...body, email: directEmail })).statusCode,
      409,
    );
    assert.equal(
      (await call('POST', path.replace(prior.id, invited.id), confirmedOwner(), body)).statusCode,
      409,
    );
  }
  for (const [newEmail, status] of [
    ['invalid', 400],
    [correctedEmail, 400],
    [admin.email, 409],
  ]) {
    assert.equal(
      (await call('POST', correctUrl, confirmedOwner(), { ...correctedRequest, newEmail }))
        .statusCode,
      status,
    );
  }
  await denied(ownerGrant, correctTool, { ...editInput, newEmail: admin.email });
  await denied(ownerGrant, deleteTool, editInput);
  const approveInvite = (command, headers = ownerHeaders()) =>
    call('POST', base + '/invitations/' + command.commandId, headers, { approve: true });
  const correction = await tool(ownerGrant, correctTool, editInput);
  assert.equal(correction.preview.newEmail, revisedEmail);
  assert.equal(correction.preview.email, correctedEmail);
  assert.match(correction.preview.outlet, /Unassigned/);
  const staleDelete = await tool(ownerGrant, deleteTool, {
    staffId: prior.id,
    idempotencyKey: uuid(),
  });
  assert.equal((await approveInvite(correction, signedInOwner)).statusCode, 403);
  assert.equal(sent, 7);
  const recipients = [];
  ReportMail.prototype.send = async (_channel, to, subject, body) => {
    assert.ok(body.includes('/activate#token='));
    recipients.push(to);
    return 'corrected-' + uuid();
  };
  for (let i = 0; i < 2; i++)
    assert.deepEqual(success(await approveInvite(correction)).result, {
      emailDelivery: 'email_accepted',
    });
  assert.deepEqual(recipients, [revisedEmail]);
  assert.equal((await approveInvite(staleDelete)).statusCode, 409);
  assert.equal(
    (await call('POST', correctUrl, confirmedOwner(), correctedRequest)).statusCode,
    409,
  );
  assert.equal((await correctedStatus()).emailDelivery.evidence, 'linked');
  const revised = await getDirect();
  assert.equal(revised.email, revisedEmail);
  assert.deepEqual(revised.roleAssignments, []);
  assert.ok(
    (await db.staffCredentialToken.findUniqueOrThrow({ where: { id: credentials[0].id } }))
      .revokedAt,
  );
  const deleteRequest = await tool(ownerGrant, deleteTool, {
    email: revisedEmail,
    idempotencyKey: uuid(),
  });
  assert.equal((await approveInvite(deleteRequest, signedInOwner)).statusCode, 403);
  for (let i = 0; i < 2; i++)
    assert.deepEqual(success(await approveInvite(deleteRequest)).result, { deleted: true });
  assert.equal(await db.user.count({ where: { id: prior.id } }), 0);
  assert.equal(await db.staffCredentialToken.count({ where: { userId: prior.id } }), 0);
  assert.equal(
    await db.auditLog.count({ where: { targetId: prior.id, action: 'staff.invitation.deleted' } }),
    1,
  );
  assert.deepEqual(recipients, [revisedEmail]);
  const cache = new Redis(process.env.VALKEY_URL);
  const batchKey = 'staff:invitation-queue:v1:' + hotel.id;
  const batchPath = '/api/v1/admin/properties/' + hotel.id + '/staff-invitation-queue';
  const batchRow = { ...directBody, expiresInHours: 48 };
  const otherRow = { ...batchRow, email: uuid() + '@example.invalid' };
  const draftPatch = (row, newEmail) =>
    call('PATCH', batchPath, confirmedOwner(), { row, newEmail });
  try {
    await cache.set(batchKey, JSON.stringify([batchRow, otherRow]), 'EX', 180);
    const rows = success(await call('GET', batchPath, signedInOwner));
    assert.equal(rows.length, 2);
    assert.equal((await draftPatch(rows[0], otherRow.email)).statusCode, 409);
    success(await draftPatch(rows[0], revisedEmail));
    assert.ok((await cache.ttl(batchKey)) > 0);
    assert.equal(
      (await call('POST', batchPath + '/send', confirmedOwner(), rows[0])).statusCode,
      409,
    );
    const [edited, remove] = success(await call('GET', batchPath, signedInOwner));
    assert.equal(edited.email, revisedEmail);
    success(await draftPatch(remove, null));
    assert.equal(
      (await call('POST', batchPath + '/send', confirmedOwner(), remove)).statusCode,
      409,
    );
    assert.deepEqual(recipients, [revisedEmail]);
    success(await call('POST', batchPath + '/send', confirmedOwner(), edited));
    assert.equal(await cache.exists(batchKey), 0);
  } finally {
    cache.disconnect();
  }
  const readAgain = () =>
    db.user.findUniqueOrThrow({
      where: { email: revisedEmail },
      include: { roleAssignments: true },
    });
  const issuedAgain = await readAgain();
  assert.equal(issuedAgain.roleAssignments[0].role, 'hotel_manager');
  const changeAgain = async (person) => {
    const newEmail = uuid() + '@example.invalid';
    const answer = success(
      await call('POST', correctUrl.replace(prior.id, person.id), confirmedOwner(), {
        ...snapshot(person),
        newEmail: newEmail.toUpperCase(),
      }),
    );
    assert.equal(answer.delivery, 'email_accepted');
    assert.ok(!/token=|activationUrl/.test(JSON.stringify(answer)));
    const current = await db.user.findUniqueOrThrow({
      where: { id: person.id },
      include: { roleAssignments: true },
    });
    assert.deepEqual(current.roleAssignments, issuedAgain.roleAssignments);
    assert.equal(current.email, newEmail);
    assert.equal(recipients.at(-1), newEmail);
    return current;
  };
  await db.staffCredentialToken.updateMany({
    where: { userId: issuedAgain.id },
    data: { expiresAt: new Date(0) },
  });
  const afterExpiry = await changeAgain(issuedAgain);
  await db.staffCredentialToken.updateMany({
    where: { userId: issuedAgain.id },
    data: { revokedAt: new Date() },
  });
  const afterRevocation = await changeAgain(afterExpiry);
  success(
    await call(
      'POST',
      deleteUrl.replace(prior.id, issuedAgain.id),
      confirmedOwner(),
      snapshot(afterRevocation),
    ),
  );
  assert.equal(await db.roleAssignment.count({ where: { userId: issuedAgain.id } }), 0);
  assert.equal(recipients.length, 4);
  console.log(
    'PASS invitation corrections and deletions, drafts, linked mail, expiry, revocation, stale actions, access and MFA.',
  );
  const signInStaff = await user('waiter', hotel.id, two.id);
  await db.user.update({
    where: { id: signInStaff.id },
    data: { passwordHash: await hashPassword(password), activatedAt: new Date() },
  });
  const oldLogin = success(
    await call('POST', '/api/v1/auth/login', {}, { email: signInStaff.email, password }),
  );
  const originalActive = await db.user.findUniqueOrThrow({
    where: { id: signInStaff.id },
    include: { roleAssignments: true },
  });
  const oldReset = await db.staffCredentialToken.create({
    data: {
      userId: signInStaff.id,
      tokenHash: uuid(),
      purpose: 'reset',
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const activePath = '/api/v1/admin/staff/' + signInStaff.id + '/email';
  const activeInput = {
    propertyId: hotel.id,
    email: signInStaff.email,
    newEmail: uuid() + '@example.invalid',
    updatedAt: originalActive.updatedAt.toISOString(),
  };
  const noStep = await call('PATCH', activePath, signedInOwner, activeInput);
  assert.equal(noStep.statusCode, 403);
  assert.match(noStep.payload, /STEP_UP_REQUIRED/);
  assert.equal(
    (await call('PATCH', activePath, waiterSession.headers, activeInput)).statusCode,
    403,
  );
  assert.equal(
    (await call('PATCH', activePath, ownerHeaders(), { ...activeInput, newEmail: admin.email }))
      .statusCode,
    409,
  );
  assert.equal(
    (await call('PATCH', activePath, ownerHeaders(), { ...activeInput, propertyId: foreign.id }))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await call('PATCH', activePath, ownerHeaders(), {
        ...activeInput,
        updatedAt: new Date(0).toISOString(),
      })
    ).statusCode,
    409,
  );
  assert.equal(
    success(await call('PATCH', activePath, ownerHeaders(), activeInput)).sessionsRevoked,
    true,
  );
  const changedActive = await db.user.findUniqueOrThrow({
    where: { id: signInStaff.id },
    include: { roleAssignments: true },
  });
  assert.equal(changedActive.email, activeInput.newEmail);
  assert.equal(changedActive.passwordHash, originalActive.passwordHash);
  assert.equal(changedActive.authVersion, originalActive.authVersion + 1);
  assert.deepEqual(changedActive.roleAssignments, originalActive.roleAssignments);
  assert.equal(
    await db.staffRefreshSession.count({ where: { userId: signInStaff.id, revokedAt: null } }),
    0,
  );
  assert.ok(
    (await db.staffCredentialToken.findUniqueOrThrow({ where: { id: oldReset.id } })).revokedAt,
  );
  assert.equal(
    (await call('GET', '/api/v1/auth/sessions', bearer(oldLogin.accessToken))).statusCode,
    401,
  );
  assert.equal(
    (await call('POST', '/api/v1/auth/login', {}, { email: signInStaff.email, password }))
      .statusCode,
    401,
  );
  assert.ok(
    success(await call('POST', '/api/v1/auth/login', {}, { email: activeInput.newEmail, password }))
      .accessToken,
  );
  assert.equal(recipients.length, 4);
  console.log(
    'PASS active staff email, fresh MFA, stale and duplicate changes, session revocation, old and new logins, preserved access.',
  );
  ReportMail.prototype.send = originalMail;
  console.log(
    'Direct owner invitation accepted with fresh action MFA, with property and email verified.',
  );
  console.log(
    'Owner invitation review, MFA gate, scoped tools, expiry, decline, email handoff and replay verified.',
  );
  // Keep the fresh quote distinct from the kitchen tickets seeded above.
  const quotedProduct = await product('general');
  const draft = {
    outletId: one.id,
    destination: { kind: 'pickup' },
    items: [
      {
        outletMenuItemId: quotedProduct.id,
        unitPriceMinor: quotedProduct.priceMinor,
        quantity: 1,
        selectedModifiers: [],
        notes: null,
      },
    ],
    payment: { method: 'cash_on_delivery' },
  };
  const quote = await tool(tokens.waiter, 'quote_order', draft);
  assert.ok(quote.quoteId && Number(quote.totals.total) >= quotedProduct.priceMinor);
  await denied(tokens.hotel_manager, 'place_assisted_order', {
    ...draft,
    quoteId: quote.quoteId,
    idempotencyKey: uuid(),
  });
  const placement = await tool(tokens.waiter, 'place_assisted_order', {
    ...draft,
    quoteId: quote.quoteId,
    idempotencyKey: uuid(),
  });
  const placed = success(
    await call('POST', '/api/v1/staff/mcp/actions/' + placement.commandId, people.waiter.headers, {
      approve: true,
    }),
  );
  assert.equal(placed.status, 'completed');
  const actual = await db.order.findUniqueOrThrow({
    where: { id: placed.result.id },
    include: { events: true },
  });
  assert.equal(actual.outletId, one.id);
  const history = await tool(tokens.waiter, 'list_my_orders', {
    outletId: one.id,
    day: 'all',
    q: actual.number,
  });
  assert.equal(history.orders[0].id, actual.id);
  assert.equal(
    (
      await tool(tokens.property_admin, 'list_my_orders', {
        outletId: one.id,
        day: 'all',
        q: actual.number,
      })
    ).total,
    0,
  );
  assert.ok(actual.events.some((e) => e.actorId === people.waiter.id && e.actorType === 'staff'));
  console.log(
    'Quoted and placed fixture order at approved outlet; recorded waiter attribution and declined reuse of the quote by another account.',
  );
  const invalidForm = await http.inject({
    method: 'POST',
    url: '/oauth/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: 'grant_type=authorization_code&code=invalid',
  });
  assert.equal(invalidForm.statusCode, 400);
  assert.equal(invalidForm.json().error, 'invalid_grant');
  const address = http.server.address();
  const live = new Client({ name: 'HotelQR acceptance client', version: '1' });
  await live.connect(
    new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + address.port + '/mcp'), {
      requestInit: { headers: bearer(tokens.property_admin) },
    }),
  );
  const pdf = await live.callTool({
    name: 'get_order_document',
    arguments: { outletId: one.id, orderId: actual.id, document: 'check' },
  });
  assert.equal(pdf.content[0].type, 'resource');
  assert.equal(
    Buffer.from(pdf.content[0].resource.blob, 'base64').subarray(0, 4).toString(),
    '%PDF',
  );
  console.log('Verified personal history isolation and guest check attachment.');
  {
    const lead = await user('property_admin', hotel.id, null);
    await db.staffJobTitle.create({ data: { propertyId: hotel.id, name: 'Supervisor' } });
    await db.user.update({
      where: { id: lead.id },
      data: { staffDirectoryPropertyId: hotel.id, jobTitle: 'Supervisor' },
    });
    const scope = (await connect(lead, groups.join(' '), null)).access_token;
    const headers = { ...lead.headers, 'x-step-up-token': lead.step };
    const approve = async (command, auth = headers) =>
      call('POST', '/api/v1/staff/mcp/actions/' + command.commandId, auth, { approve: true });
    const run = async (name, args = {}) => tool(scope, name, args);
    const proposal = async (name, args) => run(name, { idempotencyKey: uuid(), ...args });
    const apply = async (cmd) => {
      const response = success(await approve(cmd));
      assert.equal(response.status, 'completed');
      return response.result;
    };
    const tools = (await run('get_my_scope')).tools;
    console.log('Property manager tools', tools.length);
    await db.property.update({
      where: { id: hotel.id },
      data: { checkoutMethods: ['manual_pos', 'manual_transfer'], baseCurrency: 'NGN' },
    });
    const roomsOutlet = await db.outlet.create({
      data: { propertyId: hotel.id, type: 'in_room_dining', nameI18n: { en: 'Rooms' } },
    });
    const { supervisors } = await run('list_staff_supervisors');
    assert.equal(supervisors.length, 1);
    assert.equal(supervisors[0].id, lead.id);
    assert(supervisors[0].breakfastTransfers);
    assert(supervisors[0].teamTransferOutletIds.includes(roomsOutlet.id));
    await denied(scope, 'list_breakfast_rooms', { day: '2099-03-30' });
    const day = '2025-01-04';
    const clerk = await user('front_desk', hotel.id, null);
    await db.$executeRaw`insert into staff_page_grants(assignment_id,user_id,property_id,role,tasks)
        select id,"userId","propertyId",role,ARRAY['breakfast.supervise'] from role_assignments where "userId"=${clerk.id}`;
    await db.$executeRaw`INSERT INTO breakfast_permissions ("propertyId","userId",overrides,revision,"updatedBy") VALUES (${hotel.id},${clerk.id},'{"correct":true,"financial":true,"afterHours":true}',1,${admin.id})`;
    const clerkScope = (await connect(clerk, groups.join(' '), null)).access_token;
    const record = (name, args) => tool(clerkScope, name, { idempotencyKey: uuid(), ...args });
    const saveBreakfast = async (cmd) => {
      const response = success(
        await approve(cmd, { ...clerk.headers, 'x-step-up-token': clerk.step }),
      );
      assert.equal(response.status, 'completed');
      return response.result;
    };
    const room = async (number) => db.room.create({ data: { number, propertyId: hotel.id } });
    const r1 = await room('A102'),
      r2 = await room('A103'),
      r3 = await room('A104');
    const board = await run('list_breakfast_rooms', { day, q: r1.number });
    assert.equal(board.rooms[0].id, r1.id);
    const draft = {
      day,
      roomId: r1.id,
      guests: ['Guest A'],
      revision: 0,
      reason: 'Historical breakfast test',
      method: 'manual_pos',
    };
    const delivery = await record('prepare_breakfast_delivery', draft);
    assert.equal(delivery.preview.newBillsMinor, 100000);
    assert.equal((await approve(delivery, clerk.headers)).statusCode, 403);
    assert.equal((await run('list_breakfast_receipts', { day })).total, 0);
    const { orderId } = await saveBreakfast(delivery);
    assert(orderId);
    assert.equal((await saveBreakfast(delivery)).orderId, orderId);
    const receipt = await run('list_breakfast_receipts', { day, q: r1.number, status: 'due' });
    assert.equal(receipt.dueMinor, 100000);
    assert.equal(receipt.bills[0].id, orderId);
    assert.equal(receipt.bills[0].document, 'check');
    await denied(clerkScope, 'prepare_breakfast_delivery', { ...draft, idempotencyKey: uuid() });
    const bulk = await record('prepare_breakfast_rooms', {
      day: '2025-01-03',
      reason: 'Previous service',
      policyRevision: board.policy.revision,
      rooms: [
        {
          roomId: r2.id,
          requestId: uuid(),
          revision: 0,
          guests: ['Guest B'],
          mode: 'delivery',
          method: 'manual_transfer',
        },
        { roomId: r3.id, requestId: uuid(), revision: 0, guests: ['Guest C'], mode: 'restaurant' },
      ],
    });
    assert.equal(bulk.preview.newBillsMinor, 100000);
    assert.equal((await saveBreakfast(bulk)).count, 2);
    const past = await run('list_breakfast_receipts', { day: '2025-01-03', status: 'due' });
    assert.equal(past.total, 1);
    const orderIds = [past.bills[0].id, orderId, actual.id];
    const lookup = await run('list_all_orders', { day: 'all', q: actual.number, pageSize: 100 });
    assert.equal(lookup.orders[0].staffName, people.waiter.name);
    const recipient = await user('waiter', hotel.id, null);
    const preview = await run('preview_order_reassignment', { orderIds });
    assert(!preview.staff.some((s) => s.id === admin.id));
    assert(preview.staff.some((s) => s.id === recipient.id));
    assert(!preview.staff.some((s) => s.id === people.waiter.id));
    for (const t of [tokens.waiter, tokens.hotel_manager])
      await denied(t, 'preview_order_reassignment', { orderIds });
    await denied(scope, 'prepare_order_reassignment', {
      idempotencyKey: uuid(),
      orderIds,
      staffId: people.waiter.id,
      reason: 'Wrong outlet',
    });
    await denied(scope, 'preview_order_reassignment', { orderIds: [orderId, orderId] });
    const args = {
      idempotencyKey: uuid(),
      orderIds,
      staffId: recipient.id,
      reason: 'Sales credit correction',
    };
    const cmd = await run('prepare_order_reassignment', args);
    assert.equal(cmd.preview.moving, 3);
    assert.equal((await run('prepare_order_reassignment', args)).commandId, cmd.commandId);
    assert.equal((await approve(cmd, lead.headers)).statusCode, 403);
    assert.equal((await approve(cmd, ownerHeaders())).statusCode, 404);
    const stale = await proposal('prepare_order_reassignment', {
      orderIds: [orderId],
      staffId: recipient.id,
      reason: 'Overlapping transfer',
    });
    const moved = await apply(cmd);
    assert.equal(moved.count, 3);
    assert(moved.batchId);
    assert.equal((await apply(cmd)).batchId, moved.batchId);
    assert.equal((await run('get_command_status', { commandId: cmd.commandId })).result.count, 3);
    assert((await approve(stale)).statusCode >= 400);
    assert.equal(
      (await run('list_breakfast_receipts', { day })).bills[0].staffName,
      recipient.name,
    );
    assert.equal((await run('list_my_orders', { day: 'all', outletId: roomsOutlet.id })).total, 0);
    assert.equal(
      await db.auditLog.count({ where: { action: 'order.reassigned', propertyId: hotel.id } }),
      3,
    );
    // A job title is descriptive. Re-read explicit grants and OAuth scope before approving.
    const delegate = await user('runner', hotel.id, null);
    await db.user.update({
      where: { id: delegate.id },
      data: { staffDirectoryPropertyId: hotel.id, jobTitle: 'Supervisor' },
    });
    const observer = (await connect(delegate, groups.join(' '), null)).access_token;
    await denied(observer, 'list_breakfast_receipts', { day });
    await db.user.update({ where: { id: delegate.id }, data: { jobTitle: null } });
    const delegated = (await connect(delegate, groups.join(' '), null)).access_token;
    await denied(delegated, 'preview_order_reassignment', { orderIds: [actual.id] });
    await db.$executeRaw`insert into staff_page_grants(assignment_id,user_id,property_id,role,tasks)
        select id,"userId","propertyId",role,ARRAY['breakfast.supervise'] from role_assignments where "userId"=${delegate.id}`;
    const delegatedNames = (await rpc(delegated, 'tools/list')).result.tools.map((t) => t.name);
    assert.ok(delegatedNames.includes('list_breakfast_receipts'));
    assert.deepEqual((await tool(delegated, 'get_my_scope')).tools, delegatedNames);
    assert.equal(
      (await tool(delegated, 'explain_my_access', { tool: 'list_breakfast_receipts' })).reason,
      'allowed',
    );
    const restricted = (await connect(delegate, 'orders', null)).access_token;
    await denied(restricted, 'preview_order_reassignment', { orderIds: [orderId] });
    await denied(delegated, 'preview_order_reassignment', { orderIds });
    assert.equal((await tool(delegated, 'list_breakfast_receipts', { day })).total, 1);
    await denied(delegated, 'preview_order_reassignment', { orderIds: [orderId] });
    await db.$executeRaw`update staff_page_grants set tasks=ARRAY['orders.assignTeam','orders.reassign'] where user_id=${delegate.id}`;
    await denied(delegated, 'preview_order_reassignment', { orderIds });
    console.log('PASS breakfast and obsolete task grants cannot reassign staff orders.');
    const single = await proposal('prepare_order_reassignment', {
      orderIds: [actual.id],
      staffId: people.waiter.id,
      reason: 'Return credit',
    });
    assert.equal((await apply(single)).count, 1);
    assert.equal(await db.payment.count({ where: { orderId } }), 0);
    console.log(
      'PASS supervisor scope, dated billing, guest checks, outlet limits, single and mixed bulk credit, MFA, audits, replay and stale approval.',
    );
    for (const name of [
      'list_my_shifts',
      'list_service_dispatch',
      'list_shift_handovers',
      'list_stock_requests',
      'list_staff_notifications',
      'list_staff_approvals',
    ]) {
      const data = await run(name);
      assert(Array.isArray(data.rows), name);
    }
    const request = uuid();
    const create = await proposal('prepare_shift_handover', {
      command: {
        request,
        action: 'handover',
        outlet: one.id,
        title: 'Room service',
        note: 'Check breakfast list',
        urgent: true,
      },
    });
    assert.equal((await apply(create)).id, request);
    const items = await run('list_shift_handovers', { q: 'Room service' });
    assert.equal(items.rows[0].id, request);
    const resolve = await proposal('prepare_shift_handover', {
      command: {
        id: request,
        action: 'resolve',
        outlet: one.id,
        revision: 1,
        note: 'Checked list',
      },
    });
    await apply(resolve);
    assert.equal(
      (await run('list_shift_handovers', { q: 'Room service' })).rows[0].status,
      'resolved',
    );
    console.log('PASS all six staff desks and confirmed shift handover changes.');
  }

  assert.ok((await live.listTools()).tools.some((t) => t.name === 'get_shift_report'));
  assert.ok((await live.listPrompts()).prompts.some((p) => p.name === 'handover'));
  assert.ok((await live.readResource({ uri: 'hotelqr://staff/get_my_scope' })).contents.length);
  for (const name of ['list_checks', 'get_service_rates', 'get_handover', 'list_business_days'])
    await tool(tokens.property_admin, name, { outletId: one.id });
  await tool(tokens.property_admin, 'get_finance_summary', {
    outletId: one.id,
    period: { from: '2026-12-01', to: '2026-12-03' },
  });
  await tool(tokens.waiter, 'get_payment_options', {
    outletId: one.id,
    destination: { kind: 'pickup' },
  });
  const receipt = await live.callTool({
    name: 'get_receipt_pdf',
    arguments: { orderId: mixed.id, outletId: one.id },
  });
  assert.equal(receipt.isError, undefined, JSON.stringify(receipt.content).slice(0, 250));
  assert.equal(
    Buffer.from(receipt.content[0].resource.blob, 'base64').subarray(0, 4).toString(),
    '%PDF',
  );
  await live.close();
  console.log(
    'Official MCP client connected over HTTP; scoped resources, prompts, cashier settings, service rates, handover, finance and receipt PDF verified.',
  );
  const runToken = tokens.runner,
    key = uuid(),
    args = { outletId: one.id, orderId: ready.id, idempotencyKey: key };
  const command = await tool(runToken, 'claim_delivery', args);
  assert.equal(command.status, 'pending');
  assert.equal((await tool(runToken, 'claim_delivery', args)).commandId, command.commandId);
  const act = '/api/v1/staff/mcp/actions/' + command.commandId;
  assert.equal((await call('GET', act, people.waiter.headers)).statusCode, 404);
  const done = success(await call('POST', act, people.runner.headers, { approve: true }));
  assert.equal(done.status, 'completed');
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: ready.id } })).claimedByStaff,
    people.runner.id,
  );
  assert.equal(
    (await tool(runToken, 'get_command_status', { commandId: command.commandId })).status,
    'completed',
  );
  assert.equal(
    success(await call('POST', act, people.runner.headers, { approve: true })).status,
    'completed',
  );
  const limited = await connect(people.waiter, 'identity');
  await denied(limited.access_token, 'list_orders', { outletId: one.id });
  const rotated = success(
    await call(
      'POST',
      '/oauth/token',
      {},
      {
        grant_type: 'refresh_token',
        client_id: client.id,
        refresh_token: limited.refresh_token,
        resource,
      },
    ),
  );
  assert.ok(rotated.access_token);
  assert.equal(
    (
      await call(
        'POST',
        '/oauth/token',
        {},
        {
          grant_type: 'refresh_token',
          client_id: client.id,
          refresh_token: limited.refresh_token,
          resource,
        },
      )
    ).statusCode,
    400,
  );
  const revoked = await call('GET', '/mcp', bearer(rotated.access_token));
  assert.equal(revoked.statusCode, 401);
  const editedClient = {
    name: 'Fixture client',
    redirects: [redirect],
    roles: [...roles, 'director', 'stock_keeper', 'supervisor'],
    groups,
    outletIds: [],
    blockedTools: ['prepare_collection'],
  };
  const editPath = base + '/clients/' + client.id;
  assert.equal(
    (
      await call('PUT', editPath, ownerHeaders(), {
        ...editedClient,
        blockedTools: ['unknown_tool'],
      })
    ).statusCode,
    400,
  );
  success(await call('PUT', editPath, ownerHeaders(), editedClient));
  assert.equal((await call('GET', '/mcp', bearer(propertyOwner))).statusCode, 401);
  // Every connection tests invalid PKCE and replay. Allow the shared IP quota to reset.
  const delay = firstExchange + 61000 - Date.now();
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  const revisedToken = (await connect(admin, groups.join(' '), null)).access_token;
  const newTools = (await rpc(revisedToken, 'tools/list')).result.tools.map((t) => t.name);
  assert.ok(!newTools.includes('prepare_collection') && newTools.includes('confirm_collection'));
  await denied(revisedToken, 'prepare_collection', { outletId: one.id });
  success(await call('PUT', base, ownerHeaders(), { enabled: false }));
  assert.equal((await call('GET', '/mcp', bearer(revisedToken))).statusCode, 401);
  assert.equal((await call('GET', '/mcp', bearer(tokens.group_admin))).statusCode, 401);
  assert.equal((await register(callback)).statusCode, 403);
  console.log(
    'OAuth, staff consent, native write approval, replay protection, refresh rotation and emergency disable passed.',
  );
} finally {
  await app.close();
  await db.$disconnect();
}
