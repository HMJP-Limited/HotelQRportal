import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';

const appRequire = createRequire(new URL('../apps/mobile/package.json', import.meta.url));
const expoRequire = createRequire(appRequire.resolve('expo/package.json'));
const configRequire = createRequire(expoRequire.resolve('@expo/config/package.json'));
const apiRequire = createRequire(new URL('../apps/api/package.json', import.meta.url));
const socketRequire = createRequire(apiRequire.resolve('socket.io'));

test('Expo config merges use the maintained implementation and reject prototype keys', () => {
  const factory = configRequire('deepmerge');
  assert.equal(configRequire('deepmerge/package.json').name, '@fastify/deepmerge');
  const merge = factory();
  const source = JSON.parse(
    '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"nested":{"__proto__":{"polluted":true},"allowed":1}}',
  );
  const result = merge({}, source);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal(result.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(result.nested.polluted, undefined);
  assert.equal(result.nested.allowed, 1);
  assert.equal(Object.hasOwn(result, 'constructor'), false);
});

test('Expo merge compatibility retains nested values and concatenates arrays without mutation', () => {
  const merge = configRequire('deepmerge')();
  const before = { nested: { a: 1 }, plugins: ['existing'] };
  const after = merge(before, { nested: { b: 2 }, plugins: ['new'] });
  assert.deepEqual(after, { nested: { a: 1, b: 2 }, plugins: ['existing', 'new'] });
  assert.deepEqual(before, { nested: { a: 1 }, plugins: ['existing'] });
});

test('Lighthouse can load the maintained Chrome launcher API on the committed Node version', () => {
  const rootRequire = createRequire(new URL('../package.json', import.meta.url));
  const lighthouseRequire = createRequire(rootRequire.resolve('@lhci/cli/package.json'));
  const launcher = lighthouseRequire('chrome-launcher');
  assert.equal(typeof launcher.launch, 'function');
  assert.equal(typeof launcher.Launcher.getInstallations, 'function');
});

test('Engine.IO tolerates a reset on an unrelated upgrade request', async () => {
  const { Server } = socketRequire('engine.io');
  const http = createServer();
  const engine = new Server();
  engine.attach(http, { destroyUpgradeTimeout: 1 });
  const socket = new EventEmitter();
  socket.writable = false;
  try {
    http.emit('upgrade', { url: '/unrelated-upgrade', headers: {} }, socket, Buffer.alloc(0));
    // GHSA-v775-f652-7rv6: this reset must not become an uncaught error event.
    assert.doesNotThrow(() =>
      socket.emit('error', Object.assign(new Error('connection reset'), { code: 'ECONNRESET' })),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
  } finally {
    engine.close();
  }
});

test(
  'Socket.IO retains websocket handshake and acknowledgement compatibility',
  { timeout: 5000 },
  async () => {
    const { Server } = apiRequire('socket.io');
    const { io: connect } = apiRequire('socket.io-client');
    const http = createServer();
    const server = new Server(http);
    let client;
    try {
      server.on('connection', (socket) =>
        socket.on('receipt-probe', (value, reply) => reply(value)),
      );
      http.listen(0, '127.0.0.1');
      await once(http, 'listening');
      client = connect(`http://127.0.0.1:${http.address().port}`, {
        transports: ['websocket'],
        reconnection: false,
        timeout: 2000,
      });
      await Promise.race([
        once(client, 'connect'),
        once(client, 'connect_error').then(([error]) => Promise.reject(error)),
      ]);
      const reply = await client.timeout(2000).emitWithAck('receipt-probe', 'connection-ok');
      assert.equal(reply, 'connection-ok');
    } finally {
      client?.close();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

test('BullMQ repeat and scheduler paths preserve Lagos time, bounds and intervals', () => {
  const { getNextMillis, defaultRepeatStrategy } = apiRequire('bullmq');
  const before = Date.parse('2026-12-26T22:59:00Z');
  const midnight = Date.parse('2026-12-26T23:00:00Z');
  const options = { pattern: '0 0 * * *', tz: 'Africa/Lagos' };
  for (const schedule of [getNextMillis, defaultRepeatStrategy]) {
    assert.equal(schedule(before, options), midnight);
    assert.equal(schedule(midnight, options), midnight + 86_400_000);
    assert.equal(schedule(before, { ...options, endDate: new Date(before + 1000) }), undefined);
    assert.throws(() => schedule(before, { pattern: 'invalid' }));
  }
  assert.equal(getNextMillis(before, { every: 60_000 }), midnight);
});

test('The staff stock importer declares the same XML parser version as the workspace', () => {
  // GitHub also indexes the manifest, even when pnpm overrides the installed version.
  const staff = createRequire(new URL('../apps/staff-native/package.json', import.meta.url));
  const declared = staff('./package.json').dependencies['fast-xml-parser'];
  const override = staff('../../package.json').pnpm.overrides['fast-xml-parser'];
  assert.ok(declared);
  assert.equal(declared, override);
});
