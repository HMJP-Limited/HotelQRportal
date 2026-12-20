const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { repairLauncher } = require('./repair.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'HotelQRRepair.exe');
  fs.writeFileSync(file, 'signed fixture');
  const log = [];
  const opts = {
    home: dir,
    resources: dir,
    digest: createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
    blocked: async () => '',
    confirm: async () => true,
    launch: async (p) => {
      log.push(p);
      return '';
    },
    close: () => log.push('close'),
  };
  return { file, log, opts };
}

test('only launches the packaged helper and closes after a successful launch', async (t) => {
  const { file, log, opts } = fixture(t);
  await repairLauncher(opts)('other.exe');
  assert.deepEqual(log, [file, 'close']);
});

test('blocks a missing or modified executable, including changes during the confirmation', async (t) => {
  const { file, log, opts } = fixture(t);
  opts.confirm = async () => {
    fs.appendFileSync(file, 'changed');
    return true;
  };
  const start = repairLauncher(opts);
  assert.match(await start(), /Cannot verify/);
  fs.unlinkSync(file);
  assert.match(await start(), /Cannot verify/);
  assert.deepEqual(log, []);
});

test('does not interrupt an update or recovery', async (t) => {
  const { opts, log } = fixture(t);
  for (const name of ['pending.txt', 'applying', 'result', 'restore.json', 'restore.json.tmp']) {
    const marker = path.join(opts.home, name);
    fs.writeFileSync(marker, 'update');
    assert.match(await repairLauncher(opts)(), /pending update/);
    fs.unlinkSync(marker);
  }
  assert.deepEqual(log, []);
});

test('cancellation, declined UAC and work arriving during elevation keep the app open', async (t) => {
  const { opts, log } = fixture(t);
  assert.match(await repairLauncher({ ...opts, confirm: async () => false })(), /cancelled/);
  assert.match(await repairLauncher({ ...opts, launch: async () => 'denied' })(), /approval/);
  let busy = '';
  opts.blocked = async () => busy;
  opts.launch = async () => {
    busy = 'pending print';
    return '';
  };
  const start = repairLauncher(opts);
  assert.equal(await start(), 'pending print');
  assert.equal(await start(), 'pending print');
  assert.deepEqual(log, []);
});

test('serializes requests and rechecks pending work after the prompt', async (t) => {
  const { opts, log } = fixture(t);
  let busy = '';
  opts.blocked = async () => busy;
  opts.confirm = async () => {
    busy = 'sync';
    return true;
  };
  const start = repairLauncher(opts);
  const first = start();
  assert.match(await start(), /already starting/);
  assert.equal(await first, 'sync');
  assert.deepEqual(log, []);
});
