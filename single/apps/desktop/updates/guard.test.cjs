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
  a('write', 'hotelqr.favourites.a', '[]');
  assert.equal(marker(), false);
  a('write', 'hotelqr.cash.pending.a', 'sensitive');
  a('write', 'hotelqr.outbox.b.tx', '{}x');
  assert.equal(fs.readFileSync(path.join(dir, 'pending-work'), 'utf8'), '1');
  const b = guardedVault(store, dir);
  b('write', 'hotelqr.cash.pending.a', null);
  assert.equal(marker(), true);
  b('write', 'hotelqr.outbox.b.tx', null);
  assert.equal(marker(), false);
});
