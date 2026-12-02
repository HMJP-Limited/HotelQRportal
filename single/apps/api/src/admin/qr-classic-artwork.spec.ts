import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { QR_CARD_DESIGNS } from '@hotelqr/contracts';
import type { QrCardDesign } from '@hotelqr/contracts';
import { buildQrArtwork, buildQrSvg, rasterizeQrSvg } from './qr-artwork.js';
import type { QrArtworkBrand, QrArtworkCard } from './qr-artwork.js';
import { buildQrPdf } from './qr-pdf.js';

const approved = JSON.parse(
  await readFile(new URL('./fixtures/qr-classic-approved-layouts.json', import.meta.url), 'utf8'),
) as {
  brand: QrArtworkBrand;
  url: string;
  cards: Record<'room' | 'table' | 'outlet', Omit<QrArtworkCard, 'url'>>;
  cases: Array<{
    design: QrCardDesign;
    type: 'room' | 'table' | 'outlet';
    compositionPixelSha256: string;
    logo: { x: number; y: number; width: number; height: number };
    qr: { x: number; y: number; size: number };
  }>;
};
const classic = QR_CARD_DESIGNS.slice(15);
const pixelHash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const logo = await sharp({
  create: { width: 300, height: 100, channels: 4, background: '#123456' },
})
  .png()
  .toBuffer();
const brand: QrArtworkBrand = {
  ...approved.brand,
  logoDataUri: `data:image/png;base64,${logo.toString('base64')}`,
  logoDarkDataUri: `data:image/png;base64,${logo.toString('base64')}`,
};
const input = (type: 'room' | 'table' | 'outlet'): QrArtworkCard => ({
  ...approved.cards[type],
  url: approved.url,
});

// These pixel hashes were captured from the user's published concept SVG files.
// Removing only the logo isolates the unchanged composition from the switch to a
// managed raster identity. Logo choice, coordinates and actual pixels are tested separately.
describe('classic QR collection approved artwork', () => {
  it.each(approved.cases)(
    'matches the approved $design $type typography, palette and geometry exactly',
    async (ref) => {
      const art = await buildQrArtwork(input(ref.type), brand, ref.design);
      expect(art).toMatchObject({ width: 420, height: 594, qr: ref.qr });
      const logoTag = art.svg.match(/<image\s+data-brand-logo="(?:primary|light)"[^>]+\/>/);
      expect(logoTag).not.toBeNull();
      for (const [attribute, value] of Object.entries(ref.logo)) {
        const actual = Number(logoTag![0].match(new RegExp(`\\b${attribute}="([^"]+)"`))?.[1]);
        expect(actual).toBeCloseTo(value, 4);
      }
      const withoutLogo = art.svg.replace(logoTag![0], '');
      const pixels = await sharp(await rasterizeQrSvg(withoutLogo, 420))
        .ensureAlpha()
        .raw()
        .toBuffer();
      expect(pixelHash(pixels)).toBe(ref.compositionPixelSha256);
      expect(await buildQrSvg(input(ref.type), brand, ref.design, true)).toBe(art.svg);
    },
  );
  it.each(classic)(
    '$name embeds the exact preview composition in its downloadable A5 PDF',
    async ({ id }) => {
      const card = input('table');
      const svg = await buildQrSvg(card, brand, id, true);
      const pdf = await PDFDocument.load(await buildQrPdf([card], brand, id, 'a5'));
      const images = pdf.context
        .enumerateIndirectObjects()
        .map(([, object]) => object)
        .filter(
          (object): object is PDFRawStream =>
            object instanceof PDFRawStream &&
            object.dict.toString().includes('/Subtype /Image') &&
            object.dict.toString().includes('/DeviceRGB'),
        );
      expect(images).toHaveLength(1);
      const image = images[0]!;
      const imageWidth = Number(image.dict.toString().match(/\/Width\s+(\d+)/)?.[1]);
      const imageHeight = Number(image.dict.toString().match(/\/Height\s+(\d+)/)?.[1]);
      const expected = await sharp(await rasterizeQrSvg(svg, imageWidth))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(expected.info).toMatchObject({ width: imageWidth, height: imageHeight, channels: 3 });
      expect(pixelHash(decodePDFRawStream(image).decode())).toBe(pixelHash(expected.data));
    },
    20_000,
  );
  it.each(classic)(
    '$name rejects unusable labels while retaining bounded destination text',
    async ({ id }) => {
      for (const label of ['W'.repeat(100), '長'.repeat(20)]) {
        await expect(buildQrSvg({ ...input('table'), label }, brand, id)).rejects.toMatchObject({
          status: 400,
        });
      }
      for (const type of ['table', 'room', 'outlet'] as const) {
        const art = await buildQrArtwork(input(type), brand, id);
        for (const text of art.texts) {
          expect(text.bounds.minX, text.value).toBeGreaterThanOrEqual(0);
          expect(text.bounds.minY, text.value).toBeGreaterThanOrEqual(0);
          expect(text.bounds.maxX, text.value).toBeLessThanOrEqual(420);
          expect(text.bounds.maxY, text.value).toBeLessThanOrEqual(594);
        }
      }
    },
  );
  it.each(classic)(
    '$name keeps longer hotel and destination names within the card and away from the QR',
    async ({ id }) => {
      for (const type of ['room', 'table', 'outlet'] as const) {
        const card = {
          ...input(type),
          label:
            type === 'room'
              ? 'Room Presidential Terrace 204'
              : type === 'table'
                ? 'Table Garden Terrace 12'
                : 'Presidential Garden Terrace',
          outletName: 'The Conservatory & Garden Restaurant',
        };
        const art = await buildQrArtwork(
          card,
          {
            ...brand,
            name: 'The Presidential Grand Hotel',
            websiteLabel: 'grand.hotel.example · Lagos',
          },
          id,
        );
        for (const text of art.texts) {
          const bounds = text.bounds;
          expect(bounds.minX, text.value).toBeGreaterThanOrEqual(0);
          expect(bounds.minY, text.value).toBeGreaterThanOrEqual(0);
          expect(bounds.maxX, text.value).toBeLessThanOrEqual(420);
          expect(bounds.maxY, text.value).toBeLessThanOrEqual(594);
          const overlapsQr =
            bounds.minX < art.qr.x + art.qr.size &&
            bounds.maxX > art.qr.x &&
            bounds.minY < art.qr.y + art.qr.size &&
            bounds.maxY > art.qr.y;
          expect(overlapsQr, text.value).toBe(false);
        }
        const location = art.texts.find((text) => text.role === 'location');
        expect(location?.value.toLocaleLowerCase()).toBe(card.label.toLocaleLowerCase());
      }
    },
  );
});
