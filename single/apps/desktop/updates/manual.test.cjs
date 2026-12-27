const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the registered Electron callback with a synthetic Windows profile and confirmation.
test('manual installation requires a verified matching stage, clean profile and consent', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-manual-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  const start = main.indexOf("ipc('update',");
  assert.ok(start > 0);
  let update,
    closed = false,
    answer = 0,
    printing = false,
    review = false,
    startPrint = false,
    changed = false;
  const marker = path.join(folder, 'pending-work');
  const staged = path.join(folder, 'pending.txt');
  const env = {
    fs,
    path,
    folder,
    updateHome: folder,
    ipc: (name, cb) => {
      update = cb;
    },
    shared: true,
    finishUpdate: async (version, safe) => {
      if (safe()) closed = true;
    },
    access: { operator: () => 'operator' },
    locking: false,
    closing: false,
    get printing() {
      return printing;
    },
    jobs: () => (review ? [{ state: 'check output' }] : []),
    app: { getVersion: () => '1.0.0-rc.24' },
    win: {
      close: () => {
        closed = true;
      },
    },
    dialog: {
      showMessageBox: async () => {
        if (startPrint) printing = true;
        if (changed) fs.writeFileSync(marker, '1');
        return { response: answer };
      },
    },
  };
  vm.runInNewContext(main.slice(start, main.indexOf('\n  if (practice)', start)), env);
  const target = '1.0.0-rc.25';
  const install = () => update('install', target);
  assert.match(await update('request', target), /Waiting/);
  assert.equal(fs.readFileSync(path.join(folder, 'check-updates'), 'utf8'), '1');
  fs.writeFileSync(staged, '1.0.0-rc.26');
  assert.match(await install(), /Waiting/);
  fs.writeFileSync(staged, target);
  assert.equal(await update('inspect', target), 'staged');
  assert.equal(await install(), 'staged');
  answer = 1;
  printing = true;
  assert.match(await install(), /printing/);
  printing = false;
  startPrint = true;
  assert.match(await install(), /printing/);
  assert.equal(closed, false);
  startPrint = false;
  printing = false;
  review = true;
  assert.equal(await update('inspect', target), 'staged');
  changed = true;
  assert.match(await install(), /Sync/);
  assert.equal(closed, false);
  fs.unlinkSync(marker);
  changed = false;
  await install();
  assert.equal(closed, true);
});
