const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { guardedVault } = require('./guard.cjs');
test('pending cash and order holds survive restart and clear only after all users sync', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pos-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const data = new Map(),
    marker = () => fs.existsSync(path.join(dir, 'pending-work'));
  const store = (op, k, v) =>
    op === 'keys'
      ? [...data.keys()]
      : op === 'read'
        ? data.get(k)
        : v == null
          ? data.delete(k)
          : data.set(k, v);
  const a = guardedVault(store, dir);
  a('write', 'hotelqr.finance.a.offline', '{"entries":[]}');
  assert.equal(marker(), true);
  a('write', 'hotelqr.finance.a.offline', '{"submitted":true}');
  assert.equal(marker(), true);
  guardedVault(store, dir);
  assert.equal(marker(), true);
  a('write', 'hotelqr.finance.a.offline', '{"result":{"shiftId":"done"}}');
  assert.equal(marker(), false);
  a('write', 'hotelqr.favourites.a', '[]');
  assert.equal(marker(), false);
  a('write', 'hotelqr.cash.pending.a', 'sensitive');
  a('write', 'hotelqr.outbox.b.tx', '{}x');
  assert.equal(fs.readFileSync(path.join(dir, 'pending-work'), 'utf8'), '1');
  const b = guardedVault(store, dir);
  b('write', 'hotelqr.cash.pending.a', null);
  assert.equal(marker(), true);
  b('write', 'hotelqr.outbox.b.tx', '{"number":"A-001","failure":"Review"}');
  assert.equal(marker(), true);
  b('write', 'hotelqr.outbox.b.tx', '{"number":"A-001"}');
  assert.equal(marker(), false);
  b('write', 'hotelqr.outbox.b.tx', null);
  assert.equal(marker(), false);
});
test('a print review survives sign-out, restart and another operator reviewing their own job', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pos-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const data = new Map(),
    marker = () => fs.existsSync(path.join(dir, 'pending-work'));
  const store = (op, key, v) =>
    op === 'keys'
      ? [...data.keys()].filter((k) => k.startsWith(key))
      : op === 'printBatch'
        ? key.forEach(([k, x]) => data.set(k, x))
        : op === 'read'
          ? data.get(key)
          : data.set(key, v);
  const a = guardedVault(store, dir);
  a('printBatch', [
    ['jobs.a', '[{"state":"check output"}]'],
    ['print.1', '1'],
  ]);
  assert.equal(marker(), false);
  fs.writeFileSync(path.join(dir, 'pending-work'), '1');
  const b = guardedVault(store, dir);
  assert.equal(marker(), false);
  b('write', 'hotelqr.cash.pending.b', '[1]');
  b('write', 'jobs.b', '[]');
  assert.equal(marker(), true);
  const c = guardedVault(store, dir);
  assert.equal(marker(), true);
  c('write', 'hotelqr.cash.pending.b', '[]');
  assert.equal(marker(), false);
  assert.equal(c('read', 'jobs.a'), '[{"state":"check output"}]');
  assert.equal(c('read', 'print.1'), '1');
  assert.throws(() =>
    guardedVault(() => {
      throw Error('vault damaged');
    }, dir),
  );
  assert.equal(marker(), true);
});
