const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { cataloguePhotos } = require('./catalogue.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const url = (bytes) =>
  '/api/v1/catalog/images/00000000-0000-4000-8000-000000000000/' +
  createHash('sha256').update(bytes).digest('hex') +
  '.webp';
const one = Buffer.from('RIFF0000WEBPfirst');
const two = Buffer.from('RIFF0000WEBPother');
const download = (data) => new Response(data, { headers: { 'content-type': 'image/webp' } });
async function root(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hotelqr-photos-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
test('published photos survive restart, concurrent reads share work, corrupt bytes require repair', async (t) => {
  const dir = await root(t);
  const serve = cataloguePhotos(dir);
  let sends = 0;
  const request = () => {
    sends++;
    return download(one);
  };
  const replies = await Promise.all([serve(url(one), request), serve(url(one), request)]);
  assert.equal(sends, 1);
  for (const r of replies) {
    assert.equal(r.headers.get('X-HotelQR-Photo'), 'saved');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), one);
  }
  const after = cataloguePhotos(dir);
  assert.equal((await after(url(one), request)).status, 200);
  assert.equal(sends, 1);
  await fs.writeFile(path.join(dir, 'catalogue-v1', path.basename(url(one))), two);
  assert.equal((await after(url(one), request)).status, 200);
  assert.equal(sends, 2);
});
test('never activate a mismatched photo or cache an unrelated API response', async (t) => {
  const dir = await root(t);
  const serve = cataloguePhotos(dir);
  assert.equal((await serve(url(one), () => download(two))).status, 502);
  assert.equal(
    (await serve('/api/v1/auth/login', () => new Response(null, { status: 403 }))).status,
    403,
  );
  assert.deepEqual(await fs.readdir(path.join(dir, 'catalogue-v1')), []);
});
test('photo budget only evicts managed public photos', async (t) => {
  const dir = await root(t);
  await fs.writeFile(path.join(dir, 'journal.sqlite'), 'draft');
  const serve = cataloguePhotos(dir, one.length);
  await serve(url(one), () => download(one));
  await serve(url(two), () => download(two));
  assert.deepEqual(await fs.readdir(path.join(dir, 'catalogue-v1')), [path.basename(url(two))]);
  assert.equal(await fs.readFile(path.join(dir, 'journal.sqlite'), 'utf8'), 'draft');
});
