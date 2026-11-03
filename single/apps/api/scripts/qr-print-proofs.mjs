import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { URL } from 'node:url';
import sharp from 'sharp';
import jsQR from 'jsqr';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { QR_CARD_DESIGNS, QR_IMAGE_EXPORT, QR_PAPER_SIZES } from '@hotelqr/contracts';
import { buildQrArtwork, buildQrSvg, renderQrImage } from '../dist/admin/qr-artwork.js';
import { buildQrPdf } from '../dist/admin/qr-pdf.js';

const { values } = parseArgs({
  options: { input: { type: 'string' }, output: { type: 'string' } },
});
const output = resolve(values.output ?? `${tmpdir()}/hotelqr-print-proofs`);
const config = JSON.parse(
  await readFile(new URL('../../../config/hotel/guest-locations.json', import.meta.url), 'utf8'),
);
const fixture = {
  brand: {
    name: 'Ternopil Dew Hotel & Suite',
    ternopilIdentity: true,
    websiteLabel: 'ternopildew.com · Asaba',
  },
  cards: config.groups.flatMap((g) =>
    g.locations.map((location) => ({
      label: `${g.destinationType === 'room' ? 'Room' : 'Table'} ${location}`,
      type: g.destinationType,
      outletName: g.name,
      placement: g.placement,
      url: `https://order.example.invalid/r/${encodeURIComponent(g.name)}/${location}`,
    })),
  ),
};
const input = values.input ? JSON.parse(await readFile(resolve(values.input), 'utf8')) : fixture;
assert(Array.isArray(input.cards) && input.cards.length > 0 && input.cards.length <= 500);
const room = input.cards.find((c) => c.type === 'room' && c.label === 'Room 001');
const table = input.cards.find((c) => c.type === 'table' && c.label === 'Table 20');
assert(room && table, 'Proof input must include Room 001 and Table 20.');
const outlet = input.cards.find((c) => c.type === 'outlet') ?? {
  label: 'Outside Pool Bar',
  outletName: 'Outside Pool Bar',
  type: 'outlet',
  placement: 'desk',
  url: 'https://preview.example.invalid/outlet',
};
const cases = [
  room,
  { ...room, placement: 'desk' },
  { ...room, placement: 'bathroom' },
  table,
  outlet,
];
await Promise.all(
  ['pdf', 'images', 'a6'].map((dir) => mkdir(`${output}/${dir}`, { recursive: true })),
);
const combined = await PDFDocument.create();
combined.setTitle('Ternopil Dew - revised A6 designs 1-15');
combined.setAuthor(input.brand.name);
const manifest = {
  generatedWith: 'qr-print-proofs',
  property: input.brand.name,
  labels: cases.map((c) => c.label),
  urls: cases.map((c) => c.url),
  designs: [],
};
const stats = {
  designs: QR_CARD_DESIGNS.length,
  checkedLocations: input.cards.length,
  textRuns: 0,
  minimumA6Points: Infinity,
  minimumA6MarginMm: Infinity,
  pdfPages: 0,
  pdfScanChecks: 0,
  rasterScanChecks: 0,
  oneUprightFullPageFace: true,
};

async function scan(bytes, expected, raw) {
  const source = raw ? sharp(bytes, { raw }) : sharp(bytes);
  const { data, info } = await source
    .resize({ width: 840 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  assert.equal(qr?.data, expected, 'QR payload mismatch in exported pixels');
}
function streams(doc, page) {
  const contents = page.node.Contents();
  return contents instanceof PDFArray
    ? contents.asArray().map((ref) => doc.context.lookup(ref, PDFRawStream))
    : [contents];
}
async function checkPdf(bytes, paper) {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), cases.length);
  for (const [index, page] of doc.getPages().entries()) {
    assert(Math.abs((page.getWidth() * 25.4) / 72 - paper.widthMm) < 0.001);
    assert(Math.abs((page.getHeight() * 25.4) / 72 - paper.heightMm) < 0.001);
    const operators = streams(doc, page)
      .map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('ascii'))
      .join('\n');
    assert.equal((operators.match(/\bDo\b/g) ?? []).length, 1);
    assert(!/\bS\b/.test(operators), 'Unexpected PDF fold/guide stroke');
    const matrices = [
      ...operators.matchAll(
        /([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\b/g,
      ),
    ].map((m) => m.slice(1).map(Number));
    const [a, b, c, d, x, y] = matrices.reduce(
      ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
        a * g + c * h,
        b * g + d * h,
        a * i + c * j,
        b * i + d * j,
        a * k + c * l + e,
        b * k + d * l + f,
      ],
      [1, 0, 0, 1, 0, 0],
    );
    assert(
      Math.abs(b) < 0.001 && Math.abs(c) < 0.001 && a > 0 && d > 0,
      'PDF design must be upright',
    );
    assert(
      x <= 0.001 &&
        y <= 0.001 &&
        x + a >= page.getWidth() - 0.001 &&
        y + d >= page.getHeight() - 0.001,
      'PDF design must cover the entire page',
    );
    const images = page.node
      .Resources()
      .lookup(PDFName.of('XObject'), PDFDict)
      .entries()
      .map(([, ref]) => doc.context.lookup(ref, PDFRawStream));
    assert.equal(images.length, 1);
    const image = images[0],
      width = image.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber(),
      height = image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber();
    assert.equal(image.dict.get(PDFName.of('ColorSpace')).toString(), '/DeviceRGB');
    const pixels = decodePDFRawStream(image).decode();
    assert.equal(pixels.length, width * height * 3);
    await scan(Buffer.from(pixels), cases[index].url, { width, height, channels: 3 });
    stats.pdfPages++;
    stats.pdfScanChecks++;
  }
  return doc;
}
for (const [index, design] of QR_CARD_DESIGNS.entries()) {
  for (const card of [...input.cards, outlet]) {
    const art = await buildQrArtwork(card, input.brand, design.id);
    for (const run of art.texts) {
      const pt = (run.fontSize * 0.25 * 72) / 25.4;
      const margin =
        Math.min(run.bounds.minX, run.bounds.minY, 420 - run.bounds.maxX, 592 - run.bounds.maxY) *
        0.25;
      assert(pt >= 12 && margin >= 5, `${design.id}: unreadable or unsafe text`);
      stats.textRuns++;
      stats.minimumA6Points = Math.min(stats.minimumA6Points, pt);
      stats.minimumA6MarginMm = Math.min(stats.minimumA6MarginMm, margin);
    }
  }
  const entry = {
    option: index + 1,
    id: design.id,
    name: design.name,
    pdfs: [],
    images: [],
    a6File: `${String(index + 1).padStart(2, '0')}-${design.id.replaceAll('_', '-')}-a6.pdf`,
  };
  for (const [size, paper] of Object.entries(QR_PAPER_SIZES)) {
    const bytes = await buildQrPdf(cases, input.brand, design.id, size);
    const doc = await checkPdf(bytes, paper);
    const file = `${design.id}-${size}.pdf`;
    await writeFile(`${output}/pdf/${file}`, bytes);
    entry.pdfs.push({ file, size });
    if (size === 'a6') {
      const single = await PDFDocument.create();
      single.setTitle(`${index + 1}. ${design.name} - Room 001 - A6`);
      single.setAuthor(input.brand.name);
      const [page] = await single.copyPages(doc, [0]);
      single.addPage(page);
      await writeFile(`${output}/a6/${entry.a6File}`, await single.save());
      const [all] = await combined.copyPages(doc, [0]);
      combined.addPage(all);
      if (index === 0) {
        const tableProof = await PDFDocument.create();
        const [tablePage] = await tableProof.copyPages(doc, [3]);
        tableProof.addPage(tablePage);
        tableProof.setTitle('Signature Evergreen - corrected table layout - A6');
        await writeFile(
          `${output}/a6/01-signature-evergreen-table-a6.pdf`,
          await tableProof.save(),
        );
      }
    }
  }
  const svg = await buildQrSvg(room, input.brand, design.id);
  await writeFile(`${output}/images/${design.id}.svg`, svg);
  for (const format of ['png', 'jpeg']) {
    const bytes = await renderQrImage(svg, format),
      metadata = await sharp(bytes).metadata();
    assert.equal(metadata.width, QR_IMAGE_EXPORT.width);
    assert.equal(metadata.height, QR_IMAGE_EXPORT.height);
    assert.equal(metadata.density, QR_IMAGE_EXPORT.dpi);
    if (format === 'jpeg') assert.equal(metadata.chromaSubsampling, '4:4:4');
    await scan(bytes, room.url);
    stats.rasterScanChecks++;
    const file = `${design.id}.${format}`;
    await writeFile(`${output}/images/${file}`, bytes);
    entry.images.push(file);
  }
  manifest.designs.push(entry);
  console.log(`Verified ${index + 1}/15: ${design.name}`);
}
assert.equal(combined.getPageCount(), 15);
await writeFile(`${output}/a6/all-15-revised-designs-a6.pdf`, await combined.save());
await writeFile(`${output}/manifest.json`, JSON.stringify(manifest, null, 2));
await writeFile(`${output}/verification.json`, JSON.stringify(stats, null, 2));
console.log(JSON.stringify(stats));
