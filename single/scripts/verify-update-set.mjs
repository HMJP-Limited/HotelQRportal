// Run from a built checkout. Accept only release envelopes and version references, never device credentials.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { unpack, sameEdition } from '../apps/api/dist/staff/pos-release.js';

const directory = process.argv[2];
if (!directory)
  throw Error('Usage: node scripts/verify-update-set.mjs ARTIFACT_DIRECTORY < inventory.json');
let json = '';
for await (const chunk of process.stdin) json += chunk;
const { devices, releases, include = [] } = JSON.parse(json);
if (!Array.isArray(devices) || !Array.isArray(releases) || !(devices.length || include.length))
  throw Error('Empty or invalid deployment inventory');
const needed = new Set(include);
for (const device of devices) {
  const { version, previous, target } = device;
  if (!version) throw Error('Terminal has no reported version');
  for (const v of [version, previous, target].filter(Boolean)) {
    if (!sameEdition(version, v))
      throw Error('Edition mismatch on installed, assigned or recovery version');
    needed.add(v);
  }
}
for (const v of needed) {
  const rows = releases.filter((r) => r.version === v);
  const meta = rows.length === 1 && unpack(rows[0]);
  if (!meta) throw Error('Missing, invalid or expired release ' + v);
  const file = await open(
    join(directory, meta.sha256 + '.exe'),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== meta.size)
      throw Error('Unexpected installer size for ' + v);
    const hash = createHash('sha256');
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
    if (hash.digest('hex') !== meta.sha256) throw Error('Installer mismatch for ' + v);
  } finally {
    await file.close();
  }
  console.log('Verified', v, meta.size, 'bytes');
}
console.log('Protected versions:', needed.size, 'Terminals:', devices.length);
