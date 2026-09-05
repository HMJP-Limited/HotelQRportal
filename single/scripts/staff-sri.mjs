import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function applyStaffSri(distDirectory, checkOnly = false) {
  const indexPath = resolve(distDirectory, 'index.html');
  const original = await readFile(indexPath, 'utf8');
  let referenced = 0;
  let changed = false;
  const replacements = [];
  const assetTag = /<(script|link)\b[^>]*(?:src|href)="([^"]+)"[^>]*>/g;

  for (const match of original.matchAll(assetTag)) {
    const [tag, , url] = match;
    if (!url?.startsWith('/staff/')) continue;
    const assetPath = resolve(distDirectory, url.slice('/staff/'.length));
    const bytes = await readFile(assetPath);
    const integrity = `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
    referenced += 1;
    const existing = tag.match(/\sintegrity="([^"]+)"/)?.[1];
    if (checkOnly && existing !== integrity) throw new Error(`SRI mismatch for ${url}`);
    let secured = tag.replace(/\sintegrity="[^"]+"/g, '');
    if (!/\scrossorigin(?:=|\s|>)/.test(secured)) {
      secured = secured.replace(/>$/, ' crossorigin="anonymous">');
    }
    secured = secured.replace(/>$/, ` integrity="${integrity}">`);
    if (secured !== tag) changed = true;
    replacements.push({ start: match.index, end: match.index + tag.length, value: secured });
  }

  if (referenced === 0) throw new Error('No staff script or stylesheet assets found for SRI');
  if (!checkOnly && changed) {
    let secured = original;
    for (const replacement of replacements.reverse()) {
      secured = `${secured.slice(0, replacement.start)}${replacement.value}${secured.slice(replacement.end)}`;
    }
    await writeFile(indexPath, secured);
  }
  return referenced;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Usage: node scripts/staff-sri.mjs DIST_DIRECTORY [--check]');
  const count = await applyStaffSri(directory, process.argv.includes('--check'));
  process.stdout.write(`Staff SRI verified for ${count} assets\n`);
}
