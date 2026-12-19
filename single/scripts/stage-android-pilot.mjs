// Run after the staff web build and before assembling the portal image.
// Only the exact APK verified for this release may be published at its URL.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = 'HotelQR-Staff-Pilot18-1.7.0.apk';
const expected = '1d7c020d47cb39d395c0c05bbf5378613b1257bb2aaef2880770084a729e281d';
const source = process.argv[2];
if (!source) throw new Error('Provide the signed Pilot 18 APK path');
const dist = process.argv[3] || fileURLToPath(new URL('../apps/staff/dist', import.meta.url));
const bytes = await readFile(source);
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw new Error('Unexpected Android package digest');
const target = join(dist, 'downloads');
await mkdir(target, { recursive: true });
await writeFile(join(target, file), bytes);
await writeFile(join(target, file + '.sha256'), expected + '  ' + file + '\n');
