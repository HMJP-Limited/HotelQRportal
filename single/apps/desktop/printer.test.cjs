const { test } = require('node:test');
const assert = require('node:assert/strict');
const { receiptQueue, receiptOptions } = require('./printer.cjs');
const installed = [
  { name: 'Microsoft Print to PDF', isDefault: true },
  { name: 'Xprinter XP-80 (Copy 1)' },
  { name: 'Xprinter XP-80' },
];
test('exact queue with no printer selection and no print dialog', () => {
  for (const name of ['', 'xprinter xp-80']) {
    const { printer, xp80, save } = receiptQueue(name, installed, true);
    assert.equal(save, false);
    const opts = receiptOptions(printer, xp80, { width: 80000, height: 123000 });
    assert.equal(opts.deviceName, 'Xprinter XP-80');
    assert.equal(opts.silent, true);
    assert.equal(opts.pageSize.width, 80000);
    assert.throws(() => receiptOptions(printer, xp80, { width: 210000, height: 297000 }));
  }
});
test('never substitutes the Windows default, similarly named queue, or virtual device', () => {
  assert.throws(() => receiptQueue('', installed.slice(0, 2), true));
  assert.throws(() => receiptQueue('Missing', installed, false));
  assert.throws(() => receiptQueue('Microsoft Print to PDF', installed, true));
  assert.equal(receiptQueue('Microsoft Print to PDF', installed, false).save, true);
});
