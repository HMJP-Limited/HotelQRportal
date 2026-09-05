import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applyStaffSri } from './staff-sri.mjs';

test('injects and verifies SHA-384 integrity for staff entry assets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hotelqr-sri-'));
  try {
    await mkdir(join(directory, 'assets'));
    const script = 'console.log("secured")';
    const style = 'body{color:#123}';
    await Promise.all([
      writeFile(join(directory, 'assets/app.js'), script),
      writeFile(join(directory, 'assets/app.css'), style),
      writeFile(
        join(directory, 'index.html'),
        '<script type="module" src="/staff/assets/app.js"></script><link rel="stylesheet" href="/staff/assets/app.css">',
      ),
    ]);

    assert.equal(await applyStaffSri(directory), 2);
    const html = await readFile(join(directory, 'index.html'), 'utf8');
    const scriptHash = createHash('sha384').update(script).digest('base64');
    assert.equal(html.includes(`integrity="sha384-${scriptHash}"`), true);
    assert.equal(await applyStaffSri(directory, true), 2);

    await writeFile(join(directory, 'assets/app.js'), 'tampered');
    await assert.rejects(() => applyStaffSri(directory, true), /SRI mismatch/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
