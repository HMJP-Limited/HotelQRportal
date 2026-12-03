// Run only after migrating a disposable loopback database and starting a disposable Valkey.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { PrismaClient } from '@prisma/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AppModule } from '../dist/app.module.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { groups } from '../dist/mcp/access.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/hotelqr_mcp_test');
assert.equal(new URL(process.env.VALKEY_URL).hostname, '127.0.0.1');
assert.equal(process.env.STAFF_MCP_ORIGIN, 'https://mcp.example.test');
const db = new PrismaClient();
const app = await NestFactory.create(AppModule, new FastifyAdapter(), {
  logger: false,
  abortOnError: false,
});
const http = app.getHttpAdapter().getInstance();
http.addHook('onRequest', (req, rep, done) => tenantContextMiddleware(req.raw, rep.raw, done));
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
  return success(
    await call(
      'POST',
      '/mcp',
      {
        ...bearer(token),
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
      { jsonrpc: '2.0', id: ++sequence, method, params },
    ),
  );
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
  const outlet = async (p) =>
    db.outlet.create({
      data: { propertyId: p.id, nameI18n: { en: 'Outlet ' + uuid() }, type: 'restaurant' },
    });
  const [one, two, three] = await Promise.all([outlet(hotel), outlet(hotel), outlet(foreign)]);
  const roles = [
    'group_admin',
    'property_admin',
    'manager',
    'kitchen',
    'bar',
    'runner',
    'waiter',
    'front_desk',
  ];
  async function user(role, propertyId, outletId) {
    const u = await db.user.create({
      data: {
        propertyId,
        email: uuid() + '@example.invalid',
        name: role,
        roleAssignments: {
          create: { role, propertyId, outletId, scope: outletId ? 'outlet' : 'property' },
        },
      },
    });
    return {
      ...u,
      headers: bearer(jwt.signJwt({ sub: u.id, type: 'access', av: u.authVersion })),
      step: jwt.signJwt({ sub: u.id, type: 'step_up' }, 300),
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
    ownerHeaders = { ...admin.headers, 'x-step-up-token': admin.step };
  const base = '/api/v1/superadmin/staff-mcp/' + hotel.id;
  assert.equal((await call('GET', base, external.headers)).statusCode, 403);
  assert.equal((await call('GET', base, people.bar.headers)).statusCode, 403);
  assert.equal((await call('PUT', base, admin.headers, { enabled: true })).statusCode, 403);
  success(await call('PUT', base, ownerHeaders, { enabled: true }));
  const client = success(
    await call('POST', base + '/clients', ownerHeaders, {
      name: 'Fixture client',
      redirects: [redirect],
      roles,
      groups,
      outletIds: [],
    }),
  );
  async function connect(account, scope = groups.join(' '), outletId = one.id) {
    const verifier = randomBytes(40).toString('base64url'),
      challenge = createHash('sha256').update(verifier).digest('base64url');
    const q = {
      response_type: 'code',
      client_id: client.id,
      redirect_uri: redirect,
      state: uuid(),
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope,
      resource,
    };
    const start = await call('GET', '/oauth/authorize?' + new URLSearchParams(q));
    assert.equal(start.statusCode, 302, start.payload);
    const req = new URL(start.headers.location).searchParams.get('mcp_connect');
    const input = { request: req, outletId, allow: true };
    const consent = await call('POST', '/api/v1/staff/mcp/consent', account.headers, input);
    const link = new URL(success(consent).redirect);
    assert.equal(link.searchParams.get('state'), q.state);
    const payload = {
      grant_type: 'authorization_code',
      code: link.searchParams.get('code'),
      code_verifier: verifier,
      redirect_uri: redirect,
      resource,
      client_id: client.id,
    };
    assert.equal(
      (await call('POST', '/oauth/token', {}, { ...payload, code_verifier: 'a'.repeat(43) }))
        .statusCode,
      400,
    );
    const tokens = success(await call('POST', '/oauth/token', {}, payload));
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
    assert.equal(
      names.includes('accept_ticket'),
      ['kitchen', 'manager', 'group_admin'].includes(role),
      role,
    );
    assert.equal(
      names.includes('place_assisted_order'),
      ['waiter', 'front_desk', 'manager', 'property_admin', 'group_admin'].includes(role),
      role,
    );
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
  const draft = {
    outletId: one.id,
    destination: { kind: 'pickup' },
    items: [
      {
        outletMenuItemId: food.id,
        unitPriceMinor: food.priceMinor,
        quantity: 1,
        selectedModifiers: [],
        notes: null,
      },
    ],
    payment: { method: 'cash_on_delivery' },
  };
  const quote = await tool(tokens.waiter, 'quote_order', draft);
  assert.ok(quote.quoteId && Number(quote.totals.total) >= food.priceMinor);
  await denied(tokens.manager, 'place_assisted_order', {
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
      requestInit: { headers: bearer(tokens.manager) },
    }),
  );
  assert.ok((await live.listTools()).tools.some((t) => t.name === 'get_shift_report'));
  assert.ok((await live.listPrompts()).prompts.some((p) => p.name === 'handover'));
  assert.ok((await live.readResource({ uri: 'hotelqr://staff/get_my_scope' })).contents.length);
  for (const name of ['list_checks', 'get_service_rates', 'get_handover', 'list_business_days'])
    await tool(tokens.manager, name, { outletId: one.id });
  await tool(tokens.manager, 'get_finance_summary', {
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
  success(await call('PUT', base, ownerHeaders, { enabled: false }));
  assert.equal((await call('GET', '/mcp', bearer(tokens.group_admin))).statusCode, 401);
  console.log(
    'OAuth, staff consent, native write approval, replay protection, refresh rotation and emergency disable passed.',
  );
} finally {
  await app.close();
  await db.$disconnect();
}
