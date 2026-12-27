const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { origin, downloadName } = require('./origin.cjs');

test('manual downloads use the approved filename and identical updater bytes', async (t) => {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pos-'));
  const server = origin(root);
  t.after(() => { server.close(); fs.rmSync(root, { force: true, recursive: true }); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const sha = 'a'.repeat(64);
  const link = base + '/downloads/' + sha + '.exe';
  fs.writeFileSync(root + '/' + sha + '.exe', 'test installer');
  const sidecar = root + '/' + sha + '.name';
  assert.equal((await fetch(link)).status, 404);
  fs.writeFileSync(sidecar, 'HotelQR-POS-bad"\r\nOther: header-x64.exe');
  assert.equal((await fetch(link)).status, 404);
  const name = downloadName('1.0.0-rc.26-legacy', true);
  assert.equal(name, 'HotelQR-POS-RC26-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  assert.equal(downloadName('1.0.0-rc.26'), 'HotelQR-POS-RC26-Standard-Windows10-11-x64.exe');
  assert.notEqual(name, downloadName('1.0.0-rc.26-legacy'));
  assert.throws(() => downloadName('1.0.0-rc.26', true));
  fs.writeFileSync(sidecar, name);
  for (const method of ['GET','HEAD']) {
    const res = await fetch(link, {method});
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="' + name + '"');
    assert.equal(await res.text(), method === 'HEAD' ? '' : 'test installer');
  }
  const named = base + '/downloads/' + sha + '/' + name;
  for (const method of ['GET', 'HEAD']) {
    const res = await fetch(named, { method });
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="' + name + '"');
    assert.equal(await res.text(), method === 'HEAD' ? '' : 'test installer');
  }
  for (const wrong of [
    named.replace('RC26', 'RC27'),
    named.replace('AutoSetup', 'Update'),
    named.replace('/downloads/', '/windows/'),
    named + '?name=wrong.exe',
  ]) assert.equal((await fetch(wrong)).status, 404);
  const old = await fetch(base + '/windows/' + sha + '.exe');
  assert.equal(old.headers.has('content-disposition'), false);
  assert.equal(await old.text(), 'test installer');
  assert.equal((await fetch(link + '?file=wrong.exe')).status, 404);
  assert.equal((await fetch(link, { method: 'POST' })).status, 405);
});

test('current release names isolate Standard, Legacy updates and Legacy Auto Setup', () => {
  const { version } = require('../package.json');
  const match = /^1\.0\.0-rc\.48\.(\d+)$/.exec(version);
  assert.ok(match);
  const prefix = 'HotelQR-POS-RC48.' + match[1];
  assert.equal(downloadName(version), prefix + '-Standard-Windows10-11-x64.exe');
  assert.equal(downloadName(version + '-legacy'), prefix + '-Legacy-Update-Windows7-SP1-x64.exe');
  assert.equal(downloadName(version + '-legacy', true), prefix + '-Legacy-AutoSetup-Windows7-SP1-x64.exe');
  const next = '48.' + (Number(match[1]) + 1);
  for (const invalid of ['48.0', '48.05', next]) assert.throws(() => downloadName('1.0.0-rc.' + invalid));
});
