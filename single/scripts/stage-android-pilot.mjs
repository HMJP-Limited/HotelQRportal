// Run after the staff web build and before assembling the portal image.
// Only the exact APK verified for this release may be published at its URL.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = 'HotelQR-Staff-Pilot21-2.0.0.apk';
const expected = 'd198c69523b6046fa3da271f983f217f241951452f23b488433f53504c9cee04';
const source = process.argv[2];
if (!source) throw new Error('Provide the signed Pilot 21 APK path');
const dist = process.argv[3] || fileURLToPath(new URL('../apps/staff/dist', import.meta.url));
const bytes = await readFile(source);
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw new Error('Unexpected Android package digest');
const target = join(dist, 'downloads');
await mkdir(target, { recursive: true });
await writeFile(join(target, file), bytes);
await writeFile(join(target, file + '.sha256'), expected + '  ' + file + '\n');
