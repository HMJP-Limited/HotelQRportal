const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { terminalAccess, browserTransfer } = require('./access.cjs');
const base = 'https://staff.example.invalid/api/v1/';
const login = 'auth/login',
  terminal = 'staff/mobile/terminal';
const session = { user: { id: 'clerk' }, accessToken: 'first' };
const policy = { name: 'Till', printer: 'Windows', cash: true, outletId: 'test' };
const request = (guard, path, body, token = 'first', status = 200) =>
  guard.request(
    new Request(base + path, { method: 'POST', headers: { authorization: 'Bearer ' + token } }),
    () => Response.json(body, { status }),
  );
test('one-use browser challenge requires an outstanding request and matching state', async () => {
  const transfer = browserTransfer();
  let url;
  const result = transfer.begin((fragment) => {
    url = new URLSearchParams(fragment.slice(1));
  });
  await Promise.resolve();
  const state = url.get('native_state');
  const valid = 'hotelqr-native://signin?state=' + state + '&code=' + 'c'.repeat(64);
  for (const wrong of [
    valid.replace(state, '0'.repeat(64)),
    valid + '&extra=x',
    valid.replace('signin', 'attacker'),
    valid.slice(0, -1),
  ])
    assert.equal(transfer.complete(wrong), false);
  assert.equal(transfer.complete(valid), true);
  assert.equal(transfer.complete(valid), false);
  const { verifier, code } = await result;
  assert.equal(code, 'c'.repeat(64));
  assert.equal(createHash('sha256').update(verifier).digest('hex'), url.get('native_challenge'));
  const cancel = transfer.begin(() => {});
  transfer.cancel();
  assert.equal(await cancel, null);
});
test('operator records require authentication, terminal approval and matching account', async () => {
  const guard = terminalAccess(false);
  const key = 'hotelqr.held.clerk.';
  const get = (k = key, op = 'keys') => guard.storage(() => true, op, k);
  assert.throws(() => get());
  await request(guard, login, session);
  assert.throws(() => get());
  assert.equal((await request(guard, terminal, policy, 'other')).status, 403);
  assert.throws(() => get());
  await request(guard, terminal, policy);
  assert.equal(get(), true);
  assert.equal(get('hotelqr.delivery.clerk.outlet', 'write'), true);
  assert.equal(get('hotelqr.catalogue.clerk.outlet', 'write'), true);
  assert.equal(guard.printer(), 'Windows');
  for (const k of [
    'hotelqr.held.',
    'hotelqr.held.clerk2.',
    'hotelqr.catalogue.clerk2.outlet',
    'hotelqr.delivery.clerk2.outlet',
    'hotelqr.mobile.draft.other',
    'settings.name',
    'jobs.clerk',
  ])
    assert.throws(() => get(k, 'write'));
  await request(guard, 'auth/refresh', { accessToken: 'next' });
  assert.equal((await request(guard, terminal, policy, 'next')).status, 200);
  await request(guard, terminal, {}, 'next', 403);
  assert.throws(() => get());
});
test('locking discards late approvals', async () => {
  const guard = terminalAccess(false);
  await request(guard, login, session);
  const late = request(guard, terminal, policy);
  guard.reset();
  assert.equal((await late).status, 401);
  assert.throws(() => guard.operator());
});
test('kitchen and bar can only read and update their own approved offline queue', async () => {
  const guard = terminalAccess(false);
  const key = 'hotelqr.kds.offline-actions.v1.clerk';
  const records = new Map();
  const store = (op, k, v) => (op === 'read' ? records.get(k) : records.set(k, v));
  const read = () => guard.storage(store, 'read', key);
  assert.throws(read);
  await request(guard, login, session);
  assert.throws(read);
  await request(guard, terminal, policy);
  guard.storage(store, 'write', key, '[]');
  assert.equal(read(), '[]');
  assert.throws(() => guard.storage(store, 'keys', key));
  for (const other of [key + '2', key + '.other', key.replace('v1', 'v2')]) {
    assert.throws(() => guard.storage(store, 'read', other));
    assert.throws(() => guard.storage(store, 'write', other, '[]'));
  }
  guard.reset();
  assert.throws(read);
});

test('heartbeat expiry during checkout retains the draft through rotation, denial removes access', async () => {
  const guard = terminalAccess(false);
  await request(guard, 'auth/profiles/login', session);
  await request(guard, terminal, policy);
  const draft = () => guard.storage(() => 'draft', 'read', 'hotelqr.held.clerk.cart');
  await request(guard, terminal, {}, 'first', 401);
  assert.equal(draft(), 'draft');
  await request(guard, 'auth/refresh', { accessToken: 'next' });
  assert.equal((await request(guard, terminal, policy, 'first')).status, 401);
  assert.equal((await request(guard, terminal, policy, 'next')).status, 200);
  assert.equal(draft(), 'draft');
  await request(guard, 'auth/refresh', {}, 'next', 401);
  assert.throws(draft);
});
test('offline PIN is per terminal, expires, locks after five misses, and requires order authority', () => {
  const { independent } = require('./independent.cjs');
  const data = new Map();
  const store = (op, k, v) =>
    op === 'keys'
      ? [...data.keys()].filter((key) => key.startsWith(k))
      : op === 'read'
        ? data.get(k)
        : v === null
          ? data.delete(k)
          : data.set(k, v);
  let now = 1000;
  const make = (device) => independent(store, device, () => now);
  const device = make('terminal-a');
  const profile = { id: 'test-profile', pin: '347829' };
  const staff = {
    id: 'clerk',
    name: 'Test',
    roles: [{ role: 'waiter', outletId: 'test' }],
    accessToken: 'secret-value',
  };
  const till = { ...policy, station: 'all' };
  for (const other of [
    { ...till, station: 'kitchen' },
    { ...till, outletId: 'other' },
  ]) {
    device.enroll(staff, other, profile);
    assert.equal(device.profiles().length, 0);
  }
  device.enroll(staff, till, profile);
  assert.doesNotMatch([...data.values()][0], /"pin"|secret-value/);
  assert.equal(make('terminal-b').unlock('clerk', profile.pin), null);
  assert.equal(make('terminal-a').unlock('clerk', profile.pin).user.id, 'clerk');
  for (let i = 0; i < 5; i++) assert.equal(device.unlock('clerk', '123123'), null);
  assert.equal(make('terminal-a').unlock('clerk', profile.pin), null);
  device.enroll(staff, till, profile);
  now += 12 * 3600000;
  assert.equal(device.unlock('clerk', profile.pin), null);
  device.enroll(staff, till, profile);
  device.prune([]);
  assert.equal(device.unlock('clerk', profile.pin), null);
});

test('only the approved terminal heartbeat delivers a managed header layout', async () => {
  const changes = [];
  const guard = terminalAccess(false, (layout) => changes.push(layout));
  const configured = { ...policy, headerLayout: 'title_bar' };
  assert.equal((await request(guard, terminal, configured)).status, 403);
  await request(guard, login, session);
  await request(guard, terminal, configured, 'first', 401);
  assert.deepEqual(changes, []);
  await request(guard, terminal, configured);
  await request(guard, terminal, { ...policy, headerLayout: 'compact' });
  assert.deepEqual(changes, ['title_bar', 'compact']);
  assert.equal(guard.operator(), 'clerk');
});
