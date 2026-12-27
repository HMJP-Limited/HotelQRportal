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
