// Public product photos are immutable and content-addressed. Keep bulk files
// out of the payment journal (Legacy flushes the entire journal on each save).
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const route = /^\/api\/v1\/catalog\/images\/[a-f0-9-]{36}\/([a-f0-9]{64})\.webp$/;
const photoLimit = 700000;
function valid(bytes, hash) {
  return (
    bytes.length > 12 &&
    bytes.length <= photoLimit &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' &&
    createHash('sha256').update(bytes).digest('hex') === hash
  );
}
function cataloguePhotos(folder, limit = 192 * 1024 * 1024) {
  const root = path.join(folder, 'catalogue-v1');
  const pending = new Map();
  const sizes = new Map();
  let total = 0;
  let writes = Promise.resolve();
  async function scan() {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const files = [];
    for (const dirent of await fs.readdir(root, { withFileTypes: true })) {
      if (!dirent.isFile()) continue;
      const file = path.join(root, dirent.name);
      if (/^[a-f0-9-]{36}\.tmp$/.test(dirent.name)) await fs.unlink(file).catch(() => {});
      if (/^[a-f0-9]{64}\.webp$/.test(dirent.name)) files.push([file, await fs.stat(file)]);
    }
    for (const [file, info] of files.sort((a, b) => a[1].mtimeMs - b[1].mtimeMs)) {
      sizes.set(file, info.size);
      total += info.size;
    }
    return true;
  }
  const ready = scan().catch(() => false);
  async function save(file, bytes) {
    const temp = path.join(root, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, bytes, { mode: 0o600, flag: 'wx' });
      while (total + bytes.length - (sizes.get(file) || 0) > limit && sizes.size) {
        const oldest = sizes.keys().next().value;
        await fs.unlink(oldest).catch((e) => {
          if (e.code !== 'ENOENT') throw e;
        });
        total -= sizes.get(oldest);
        sizes.delete(oldest);
      }
      await fs.rename(temp, file);
      total += bytes.length - (sizes.get(file) || 0);
      sizes.set(file, bytes.length);
      return true;
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }
  async function load(hash, send) {
    const file = path.join(root, hash + '.webp');
    const available = await ready;
    if (available && sizes.has(file) && sizes.get(file) <= photoLimit) {
      const bytes = await fs.readFile(file).catch(() => null);
      if (bytes && valid(bytes, hash)) {
        sizes.delete(file);
        sizes.set(file, bytes.length);
        return { bytes, saved: true };
      }
    }
    const response = await send();
    if (
      !response.ok ||
      response.headers.get('content-type')?.split(';')[0] !== 'image/webp' ||
      Number(response.headers.get('content-length')) > photoLimit
    )
      return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!valid(bytes, hash)) return null;
    const saved =
      available && (await (writes = writes.then(() => save(file, bytes)).catch(() => false)));
    return { bytes, saved };
  }
  return async function photo(pathname, send) {
    const hash = route.exec(pathname)?.[1];
    if (!hash) return send();
    if (!pending.has(hash))
      pending.set(
        hash,
        load(hash, send).finally(() => pending.delete(hash)),
      );
    const data = await pending.get(hash);
    if (!data) return new Response(null, { status: 502 });
    return new Response(data.bytes, {
      headers: {
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'X-HotelQR-Photo': data.saved ? 'saved' : 'temporary',
      },
    });
  };
}
module.exports = { cataloguePhotos };
