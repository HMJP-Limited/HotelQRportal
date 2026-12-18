const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openVault } = require('./vault.cjs');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
test('restart, account isolation, corruption and deletion', () => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pos-'));
  const path = dir + '/journal';
  const key = randomBytes(32);
  const a = openVault(path, key);
  a('write', 'order.1.1', 'sensitive order');
  a('write', 'order.2.1', 'someone else');
  const b = openVault(path, key);
  assert.deepEqual(b('keys', 'order.1.'), ['order.1.1']);
  assert.equal(b('read', 'order.1.1'), 'sensitive order');
  assert.throws(() => openVault(path, randomBytes(32))('read', 'order.1.1'));
  assert.throws(() => b('write', 'x', 'A'.repeat(4000001)));
  assert.ok(!fs.readFileSync(path + '-wal').includes('sensitive order'));
  b('write', 'order.1.1', null);
  assert.equal(a('read', 'order.1.1'), null);
});

test('print history, receipt and duplicate guard persist together or not at all', (t) => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'print-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = dir + '/vault';
  const key = randomBytes(32);
  const a = openVault(db, key);
  const pair = [['print.doc', 'receipt'], ['jobs.operator', 'journal']];
  a('printBatch', pair);
  assert.throws(() => a('printBatch', [['print.doc', 'wrong'], ['hotelqr.outbox', 'unsafe']]));
  assert.equal(a('read', 'print.doc'), 'receipt');
  assert.equal(a('read', 'hotelqr.outbox'), null);
  a('printBatch', [...pair, ['auto.event', 'submitted']]);
  const b = openVault(db, key);
  assert.equal(b('read', 'auto.event'), 'submitted');
  assert.equal(b('read', 'jobs.operator'), 'journal');
  assert.equal(b('read', 'print.doc'), 'receipt');
});
