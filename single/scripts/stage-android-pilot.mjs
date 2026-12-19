// Run after the staff web build and before assembling the portal image.
// Only the exact APK verified for this release may be published at its URL.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = 'HotelQR-Staff-Pilot20-1.9.0.apk';
const expected = 'd0dc3b450f4e1a1b22b33666144d2f5baabf865fc4b26f5f2c9d614cdf98ebf0';
const source = process.argv[2];
if (!source) throw new Error('Provide the signed Pilot 20 APK path');
const dist = process.argv[3] || fileURLToPath(new URL('../apps/staff/dist', import.meta.url));
const bytes = await readFile(source);
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw new Error('Unexpected Android package digest');
const target = join(dist, 'downloads');
await mkdir(target, { recursive: true });
await writeFile(join(target, file), bytes);
await writeFile(join(target, file + '.sha256'), expected + '  ' + file + '\n');
