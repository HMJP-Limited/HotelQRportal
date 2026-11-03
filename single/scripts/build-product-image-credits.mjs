import { readFile, writeFile, mkdir } from 'node:fs/promises';
import console from 'node:console';
import { URL } from 'node:url';

const source = JSON.parse(
  await readFile(new URL('../config/hotel/product-image-sources.json', import.meta.url), 'utf8'),
);
const escape = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
function link(url, label) {
  if (!url || !['http:', 'https:'].includes(new URL(url).protocol)) return escape(label);
  return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
}
// Credit each image once without publishing the private catalogue's SKU/name mapping.
const images = [
  ...new Map(
    source.images.filter((entry) => entry.status === 'ready').map((entry) => [entry.sha256, entry]),
  ).values(),
];
const rows = images
  .map(
    (entry) => `<article id="${escape(entry.sha256)}">
<h2>${escape(entry.referenceTitle)}</h2>
<p>${link(entry.sourceUrl, entry.referenceTitle)} — ${escape(entry.author ?? entry.sourceName)}.</p>
<p>${link(entry.licenseUrl, entry.license ?? 'Product reference; respective rights holders')}. Resized and converted to WebP.</p>
<p class="note">${escape(entry.imageKind === 'category_reference' ? 'Category reference; exact legacy product identity is awaiting confirmation.' : 'Reference image; not a photograph of the hotel’s own serving or stock.')}</p>
<small>Image reference: ${escape(entry.sha256)}</small>
</article>`,
  )
  .join('\n');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Product photo credits · HotelQR</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:920px;padding:24px;margin:auto;color:#17372b;background:#faf9f5}h1{font-size:2rem}h2{font-size:1.1rem;margin:0}article{border-top:1px solid #c7d6cb;padding:18px 0;overflow-wrap:anywhere}p{margin:7px 0}a{color:#125a43;text-underline-offset:3px}small,.note{font-size:.85rem;color:#465a4c}small{display:block}header{margin-bottom:32px}</style></head>
<body><header><h1>Product photo credits</h1><p>Reference library for the hotel catalogue. Portions and packaging may vary. An admin may replace a reference with a hotel photo.</p><p>Credits describe the linked reference assets, identified below by their content hash. A replaced dashboard photo may have a different source.</p></header>
${rows}
</body></html>\n`;
const folder = new URL('../apps/api/assets/catalog/', import.meta.url);
await mkdir(folder, { recursive: true });
await writeFile(new URL('product-image-credits.html', folder), html);
console.log(`Built photo credits for ${images.length} reference images.`);
