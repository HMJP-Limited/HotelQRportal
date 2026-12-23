const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { bindComputer } = require('./machine.cjs');

test('only the registration is shared between different profile cookie stores', async () => {
  const identity = randomBytes(32);
  const origin = 'https://staff.example.test';
  for (const profile of ['A', 'B']) {
    const cookies = new Map([['hqr_staff_refresh', profile]]);
    const raw = Buffer.from(identity);
    await bindComputer(
      {
        set: async (cookie) => {
          assert.deepEqual(cookie, {
            name: '__Host-hqr_staff_device',
            value: identity.toString('base64url'),
            url: origin,
            secure: true,
            httpOnly: true,
            sameSite: 'strict',
            path: '/',
          });
          cookies.set(cookie.name, cookie.value);
        },
      },
      origin,
      () => raw,
    );
    assert.deepEqual(raw, Buffer.alloc(32));
    assert.equal(cookies.size, 2);
    assert.equal(cookies.get('hqr_staff_refresh'), profile);
  }
});

test('missing or corrupt machine registration fails closed', async () => {
  for (const read of [
    () => Buffer.alloc(0),
    () => Buffer.alloc(33),
    () => {
      throw Error('unavailable');
    },
  ]) {
    let calls = 0;
    await assert.rejects(
      bindComputer({ set: async () => calls++ }, 'https://staff.example.test', read),
    );
    assert.equal(calls, 0);
  }
});

test('repairs a lost device cookie without restoring a signed-out session', async () => {
  const { ensureComputer } = require('./machine.cjs');
  const identity = randomBytes(32);
  const expected = identity.toString('base64url');
  const origin = 'https://staff.example.test';
  const jar = new Map();
  const cookies = {
    get: async ({ name }) => [{ value: jar.get(name) }],
    set: async ({ name, value }) => jar.set(name, value),
  };
  for (const event of ['login', 'signout', 'restart', 'update']) {
    jar.clear();
    await ensureComputer(cookies, origin, expected, () => Buffer.from(identity));
    assert.deepEqual([...jar], [['__Host-hqr_staff_device', expected]], event);
    await ensureComputer(cookies, origin, expected, () => assert.fail('unneeded machine read'));
  }
  jar.clear();
  await assert.rejects(ensureComputer(cookies, origin, expected, () => randomBytes(32)));
});
