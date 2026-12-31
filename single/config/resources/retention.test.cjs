const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { plan, schedule, aliases, verifyFile, purge } = require('./retention.cjs');
const h = 3600000;
const now = Date.now();
const state = () => ({
  settings: {
    enabled: true,
    standard: 3,
    legacy: 3,
    setup: 3,
    postPublish: true,
    daily: true,
    threshold: 90,
    grace: 48,
  },
  pins: [],
  queue: {},
  devices: [],
  last: {},
  releases: [],
});
const files = Array.from({ length: 10 }, (_, i) =>
  ['standard', 'legacy', 'setup'].map((kind) => ({
    kind,
    sha: i + kind,
    version: 'v' + i + (kind === 'standard' ? '' : '-legacy'),
    issued: i,
    channel: 'pilot',
  })),
).flat();
test('keep both editions, holds, repairs, installed, target, rollback and blocked computers', () => {
  const s = state();
  s.pins = ['v1'];
  s.devices = [
    { name: 'Desk', version: 'v2', previous: 'v3', target: 'v4', paused: true },
    { name: 'Spare', version: 'v5-legacy', blocked: true },
  ];
  const result = plan(
    s,
    [
      ...files,
      { version: 'v0', kind: 'repair' },
      { version: 'held', kind: 'standard', held: true, issued: 0, channel: 'pilot' },
    ],
    now,
    true,
  );
  assert.equal(result.rows.filter((f) => f.reasons.length).length, 17);
  assert.equal(result.rows.filter((f) => f.reasons.some((r) => r.includes('blocked'))).length, 2);
  assert.deepEqual(result.due, []);
  assert(!Object.hasOwn(result.next, 'v2'));
  assert.throws(() => plan({ ...s, pins: ['missing'] }, files, now, true));
});
test('grace is continuous, preview never deletes, references cancel and restart grace', () => {
  const s = state();
  assert.deepEqual(plan(s, files, now, false).next, {});
  s.queue = plan(s, files, now, true).next;
  assert.deepEqual(plan(s, files, now + 48 * h - 1, true).due, []);
  assert.deepEqual(plan(s, files, now + 49 * h, false).due, []);
  s.devices = [{ target: 'v1' }];
  s.queue = plan(s, files, now + 24 * h, false).next;
  assert(!s.queue.v1);
  s.devices = [];
  const end = plan(s, files, now + 48 * h, true);
  assert.equal(end.due.length, 20);
  assert.equal(end.next.v1, now + 48 * h);
});
test('post-publication, daily and pressure schedules obey policy and do not bypass grace', () => {
  const s = state();
  assert.equal(schedule(s, now, 91).reason, 'publication');
  s.last = schedule(s, now, 91).last;
  assert(!schedule(s, now, 99).reason);
  assert.equal(schedule(s, now + 24 * h, 99).reason, 'daily');
  s.settings.daily = false;
  assert.equal(schedule(s, now + h, 91).reason, 'pressure');
  s.settings.enabled = false;
  assert(!schedule(s, now + 48 * h, 99).reason);
  s.requested = 'preview';
  assert.equal(schedule(s, now + 48 * h, 99).reason, 'preview');
});
test(
  'identical staged links can retire while external downloads and symbolic links stay untouched',
  { skip: process.getuid() !== 0 },
  (t) => {
    const root = fs.mkdtempSync('/tmp/retention-check-');
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const store = root + '/store',
      draft = root + '/workspaces99/release/origin';
    fs.mkdirSync(store);
    fs.mkdirSync(draft, { recursive: true });
    const sha = require('node:crypto').createHash('sha256').update('binary').digest('hex');
    const file = store + '/' + sha + '.exe',
      f = { sha, title: 'approved', kind: 'standard', version: 'v', links: 3, bytes: 4096 };
    fs.writeFileSync(file, 'binary');
    fs.writeFileSync(store + '/' + sha + '.name', f.title);
    fs.linkSync(file, draft + '/' + sha + '.exe');
    fs.linkSync(file, root + '/saved.exe');
    fs.symlinkSync(draft, root + '/release77');
    const paths = aliases(root, store, [f]).get(sha);
    assert.equal(paths.length, 1);
    assert.equal(f.recoverable, 0);
    const stamp = verifyFile(store, f);
    assert.throws(() => purge(store, { ...f, held: true }, paths, stamp));
    assert.equal(purge(store, f, paths, stamp), 0);
    assert.equal(fs.readFileSync(root + '/saved.exe', 'utf8'), 'binary');
    assert(!fs.existsSync(file));
  },
);
test('volume samples count available blocks, replace today and cap history', () => {
  const { capacity } = require('./retention.cjs');
  let s = {};
  for (let d = 0; d < 101; d++)
    s = capacity(s, { blocks: 500, bavail: d, bsize: 4096 }, d * 86400000);
  s = capacity(s, { blocks: 500, bavail: 51, bsize: 4096 }, 100 * 86400000);
  assert.equal(s.history.length, 90);
  assert.equal(s.history.at(-1).free, 51 * 4096);
});
