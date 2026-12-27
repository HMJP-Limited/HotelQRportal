const test = require('node:test');
const assert = require('node:assert/strict');
const { automatic } = require('./automatic.cjs');
function fixture() {
  let time = 0,
    gate = { job: 'test', target: 'rc30', ready: true },
    local = null;
  const notices = [],
    installs = [];
  const c = automatic({
    clock: () => time,
    local: () => local,
    check: async () => gate,
    notice: (n) => notices.push(n),
    install: async (target, safe) => {
      if (safe()) installs.push(target);
    },
  });
  return {
    ...c,
    installs,
    notices,
    advance: async (ms) => {
      time += ms;
      await c.poll();
    },
    set: (v) => (gate = v),
    hold: (v) => (local = v),
  };
}
test('needs two idle minutes, a full minute of notice and a fresh approval', async () => {
  const x = fixture();
  await x.advance(119999);
  assert.equal(x.notices.length, 0);
  await x.advance(1);
  assert.equal(x.notices[0].deadline, 180000);
  await x.advance(59999);
  assert.deepEqual(x.installs, []);
  await x.advance(1);
  assert.deepEqual(x.installs, ['rc30']);
});
test('postponement, input, pending work, withdrawn assignments and loss of connectivity cancel closure', async () => {
  for (const cancel of [
    (x) => x.postpone(),
    (x) => x.input(),
    (x) => x.hold('printing'),
    (x) => x.hold('sync'),
    (x) => x.set(null),
    (x) => x.set({ ready: false }),
    (x) => x.set({ ready: true, job: 'changed', target: 'rc30' }),
    (x) => x.set(Promise.reject(Error('offline'))),
  ]) {
    const x = fixture();
    await x.advance(120000);
    cancel(x);
    await x.advance(61000);
    assert.deepEqual(x.installs, []);
    assert.equal(x.notices.at(-1), null);
  }
});
test('postpone lasts 30 minutes and then repeats the full countdown', async () => {
  const x = fixture();
  await x.advance(120000);
  x.postpone();
  await x.advance(1799999);
  assert.equal(x.notices.at(-1), null);
  await x.advance(1);
  assert.equal(x.notices.at(-1).deadline, 1980000);
  await x.advance(60000);
  assert.equal(x.installs.length, 1);
});

test('restart waits for a complete readiness message and rejects an early exit', async () => {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const { reopen } = require('./automatic.cjs');
  const root = process.env.SystemRoot;
  process.env.SystemRoot = root || 'C:\\Windows';
  try {
    const child = () =>
      Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        kill() {},
        unref() {},
      });
    const good = child();
    let ready = false;
    const pending = reopen(() => good).then(() => {
      ready = true;
    });
    good.emit('spawn');
    good.stdout.write('REA');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ready, false);
    good.stdout.write('DY\r\n');
    await pending;
    const bad = child();
    const rejected = reopen(() => bad);
    bad.emit('exit', 1);
    await assert.rejects(rejected, /restart helper/);
  } finally {
    if (root === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = root;
  }
});
const force = { job: 'test', target: 'rc30', ready: true, force: true };
test('force skips inactivity but displays a full warning during activity', async () => {
  const x = fixture();
  x.set(force);
  await x.advance(0);
  assert.equal(x.notices[0].force, true);
  x.input();
  await x.advance(59999);
  x.input();
  assert.deepEqual(x.installs, []);
  await x.advance(1);
  assert.deepEqual(x.installs, ['rc30']);
});
test('force never overrides work, navigation, lost approval or a changed job', async () => {
  for (const block of [
    (x) => x.hold('printing'),
    (x) => x.hold('sync'),
    (x) => x.hold('busy'),
    (x) => x.set(null),
    (x) => x.cancel(),
    (x) => x.set({ ...force, ready: false }),
    (x) => x.set({ ...force, job: 'replacement' }),
    (x) => x.set({ ...force, force: false }),
    (x) => x.set(Promise.reject(Error('offline'))),
  ]) {
    const x = fixture();
    x.set(force);
    await x.advance(0);
    block(x);
    await x.advance(60000);
    assert.deepEqual(x.installs, []);
  }
});
test('input during final helper startup invalidates force', async () => {
  let time = 0,
    result;
  const x = automatic({
    clock: () => time,
    local: () => null,
    check: async () => force,
    notice: () => {},
    install: async (_, safe) => {
      x.input();
      result = safe();
    },
  });
  await x.poll();
  time = 60000;
  await x.poll();
  assert.equal(result, false);
});

test('resume after sleep requires a new warning and a fresh clean-screen interval', async () => {
  const x = fixture();
  await x.advance(120000);
  await x.advance(3600000);
  assert.deepEqual(x.installs, []);
  await x.advance(15000);
  await x.advance(60000);
  assert.deepEqual(x.installs, ['rc30']);
});
