import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { QR_CARD_DESIGNS } from '@hotelqr/contracts';
import { buildQrSvg, rasterizeQrSvg } from './qr-artwork.js';
import { buildQrPdf } from './qr-pdf.js';

const card = {
  label: 'Room 001',
  outletName: 'Rooms',
  placement: 'nightstand' as const,
  type: 'room' as const,
  url: 'https://order.example.invalid/r/v1.reference.signed',
};
const primary = await sharp({
  create: { width: 300, height: 100, channels: 4, background: '#e400d4' },
})
  .png()
  .toBuffer();
const light = await sharp({
  create: { width: 300, height: 100, channels: 4, background: '#00d8ff' },
})
  .png()
  .toBuffer();
const brand = {
  name: 'Uploaded Identity',
  ternopilIdentity: true,
  logoDataUri: `data:image/png;base64,${primary.toString('base64')}`,
  logoDarkDataUri: `data:image/png;base64,${light.toString('base64')}`,
};
const dark = new Set([
  'signature_evergreen',
  'midnight_brass',
  'poolside_azure',
  'burgundy_reserve',
  'cobalt_atelier',
  'dew_afterglow',
  'rose_quartz',
  'imperial_crest',
  'royal_meridian',
  'onyx_atelier',
]);
function countColor(bytes: Uint8Array, color: number[]) {
  let count = 0;
  for (let i = 0; i < bytes.length - 2; i += 3)
    if (color.every((value, index) => Math.abs(bytes[i + index]! - value) < 3)) count++;
  return count;
}

describe('admin logo propagation through every QR export renderer', () => {
  it.each(QR_CARD_DESIGNS)(
    'embeds and actually paints the uploaded $name logo variation',
    async ({ id }) => {
      const svg = await buildQrSvg(card, brand, id);
      expect(svg).toContain(`data-brand-logo="${dark.has(id) ? 'light' : 'primary'}"`);
      expect(svg).toContain(dark.has(id) ? brand.logoDarkDataUri : brand.logoDataUri);
      expect(svg).not.toMatch(/href="(?:https?:|file:)|<script/);
      const pixels = await sharp(await rasterizeQrSvg(svg, 420))
        .removeAlpha()
        .raw()
        .toBuffer();
      expect(countColor(pixels, dark.has(id) ? [0, 216, 255] : [228, 0, 212])).toBeGreaterThan(
        1000,
      );
    },
  );
  it.each(['a4', 'a5'] as const)(
    'paints the uploaded logo inside one full-page PDF design on %s',
    async (paper) => {
      const pdf = await PDFDocument.load(await buildQrPdf([card], brand, 'ivory_editorial', paper));
      expect(pdf.getPageCount()).toBe(1);
      const images = pdf.context
        .enumerateIndirectObjects()
        .filter(
          ([, object]) =>
            object instanceof PDFRawStream && object.dict.toString().includes('/Subtype /Image'),
        );
      expect(
        images.some(
          ([, object]) =>
            countColor(decodePDFRawStream(object as PDFRawStream).decode(), [228, 0, 212]) > 1000,
        ),
      ).toBe(true);
    },
  );
  it('uses the primary logo on white when no light logo exists and rejects remote/SVG images', async () => {
    const svg = await buildQrSvg(card, { ...brand, logoDarkDataUri: undefined });
    expect(svg).toContain('data-brand-logo="primary"');
    expect(svg).toContain('rx="6" fill="#ffffff"');
    const unsafe = await buildQrSvg(card, {
      name: 'Safe',
      logoDataUri: 'https://127.0.0.1/private',
    });
    expect(unsafe).not.toContain('<image');
  });
});
