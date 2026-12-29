const { test } = require('node:test');
const assert = require('node:assert/strict');
const { receiptQueue, receiptOptions, reprintStamp } = require('./printer.cjs');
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

test('marked copies use hotel time across midnight and daylight saving changes', () => {
  const at = Date.parse('2026-12-17T23:59:00Z');
  assert.equal(reprintStamp('Africa/Lagos', at), '18 Dec 2026, 00:59');
  assert.equal(reprintStamp('America/New_York', at), '17 Dec 2026, 18:59');
  assert.equal(reprintStamp('America/New_York', Date.parse('2026-07-17T23:59Z')), '17 Jul 2026, 19:59');
  for (const zone of [null, undefined, '', 'not-a-zone']) assert.throws(() => reprintStamp(zone, at));
});

test('print validation distinguishes a malformed document from a large report or bad reference', () => {
  const { validatePrintDocument } = require('./printer.cjs');
  const pdf = new Uint8Array(Buffer.from('%PDF-1.7\n')).buffer;
  assert.doesNotThrow(() => validatePrintDocument(pdf, 'Summary-' + 'a'.repeat(64), 'outlet'));
  assert.throws(() => validatePrintDocument(pdf, 'A'.repeat(121), 'outlet'), /reference invalid/);
  assert.throws(() => validatePrintDocument(new ArrayBuffer(5), 'Summary', 'outlet'), /valid PDF/);
  const large = new Uint8Array(15000001);
  large.set(new Uint8Array(pdf));
  assert.throws(() => validatePrintDocument(large.buffer, 'Summary', 'outlet'), /too large/);
});

test('new print jobs never evict unconfirmed output', () => {
  const review = { ref: 'test', state: 'check output' };
  const result = require('./printer.cjs').priorJobs([...Array(75).fill({state:'submitted'}),review]);
  assert.equal(result.length, 50);
  assert.equal(result.at(-1), review);
});

test('outlet jobs enforce copies, exact destination, suppression and separate reprints',()=>{
 const { printPlan }=require('./printer.cjs');
 const plan={original:{printer:'Front desk',copies:2},embedded:3,repeat:{printer:null,copies:0}};
 assert.deepEqual(printPlan(plan,false),{printer:'Front desk',copies:2,embedded:3});
 assert.throws(()=>printPlan(plan,true),/disabled/);
 assert.deepEqual(printPlan(undefined,false),{});
 for(const printer of ['Microsoft Print to PDF','\\\\host\\share','Fax',''])assert.throws(()=>printPlan({...plan,original:{printer,copies:1}},false));
 for(const embedded of [0,4,1.5])assert.throws(()=>printPlan({...plan,embedded},false));
});

test('manual A4 reports open printer selection and never silently target the receipt queue', () => {
  const a4 = receiptOptions('Xprinter XP-80', true, { width: 210000, height: 297000 }, true);
  assert.equal(a4.silent, false);
  assert.equal(a4.pageSize, 'A4');
  assert.equal(a4.deviceName, undefined);
  assert.throws(() => receiptOptions('', false, { width: 80000, height: 200000 }, true));
});
