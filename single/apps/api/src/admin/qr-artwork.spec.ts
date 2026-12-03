import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { QR_CARD_DESIGNS, QR_IMAGE_EXPORT, QR_PAPER_SIZES } from '@hotelqr/contracts';
import { buildQrArtwork, buildQrSvg, rasterizeQrSvg, renderQrImage } from './qr-artwork.js';
import { buildQrPdf } from './qr-pdf.js';

describe('QR production artwork', () => {
  const brand = {
    name: 'Ternopil Dew Hotel & Suite',
    ternopilIdentity: true,
    websiteLabel: 'ternopildew.com · Asaba',
  };
  const card = {
    label: 'Room 001',
    outletName: 'Rooms',
    placement: 'nightstand' as const,
    type: 'room' as const,
    url: 'https://order.example.invalid/r/v1.sample.signature',
  };
  it.each(QR_CARD_DESIGNS)(
    'renders $name offline as SVG and full-resolution PNG/JPEG',
    async ({ id }) => {
      const { svg, width, height } = await buildQrArtwork(card, brand, id);
      expect(width).toBe(420);
      expect(height).toBe(QR_CARD_DESIGNS.findIndex((design) => design.id === id) < 15 ? 592 : 594);
      expect(svg).toContain(`viewBox="0 0 ${width} ${height}"`);
      expect(svg).not.toMatch(/<script|<text|@font-face|(?:href|src)=/);
      const png = await rasterizeQrSvg(svg, 840);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      for (const format of ['png', 'jpeg'] as const) {
        const metadata = await sharp(await renderQrImage(svg, format)).metadata();
        expect(metadata).toMatchObject({
          format,
          width: QR_IMAGE_EXPORT.width,
          height:
            height === 592
              ? QR_IMAGE_EXPORT.height
              : Math.round((QR_IMAGE_EXPORT.width * height) / width),
          density: QR_IMAGE_EXPORT.dpi,
          hasAlpha: false,
        });
        if (format === 'jpeg') expect(metadata.chromaSubsampling).toBe('4:4:4');
      }
    },
    20_000,
  );
  it.each(
    QR_CARD_DESIGNS.flatMap((design) =>
      (['a4', 'a5', 'a6'] as const).map((paperSize) => ({ ...design, paperSize })),
    ),
  )(
    'prints one upright full-page $name design on $paperSize for every placement',
    async ({ id, paperSize }) => {
      const pdf = await PDFDocument.load(
        await buildQrPdf(
          [
            card,
            { ...card, placement: 'desk' },
            { ...card, placement: 'bathroom' },
            { ...card, label: 'Table 1', type: 'table', placement: 'table_tent' },
          ],
          brand,
          id,
          paperSize,
        ),
      );
      expect(pdf.getPageCount()).toBe(4);
      for (const page of pdf.getPages()) {
        expect((page.getWidth() * 25.4) / 72).toBeCloseTo(QR_PAPER_SIZES[paperSize].widthMm, 4);
        expect((page.getHeight() * 25.4) / 72).toBeCloseTo(QR_PAPER_SIZES[paperSize].heightMm, 4);
        const contents = page.node.Contents();
        const streams =
          contents instanceof PDFArray
            ? contents.asArray().map((ref) => pdf.context.lookup(ref, PDFRawStream))
            : [contents as PDFRawStream];
        const operators = streams
          .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii'))
          .join('\n');
        expect(operators.match(/\bDo\b/g)).toHaveLength(1);
        expect(operators).not.toMatch(/\bS\b/); // No fold-guide stroke.
        // Inspect the PDF's image transform: one upright face must cover the page.
        const matrices = [
          ...operators.matchAll(
            /([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\b/g,
          ),
        ].map((match) => match.slice(1).map(Number));
        const [a, b, c, d, x, y] = matrices.reduce(
          ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
            a! * g! + c! * h!,
            b! * g! + d! * h!,
            a! * i! + c! * j!,
            b! * i! + d! * j!,
            a! * k! + c! * l! + e!,
            b! * k! + d! * l! + f!,
          ],
          [1, 0, 0, 1, 0, 0],
        );
        expect(b).toBeCloseTo(0);
        expect(c).toBeCloseTo(0);
        expect(a).toBeGreaterThan(0);
        expect(d).toBeGreaterThan(0);
        expect(x!).toBeLessThanOrEqual(0.001);
        expect(y!).toBeLessThanOrEqual(0.001);
        expect(x! + a!).toBeGreaterThanOrEqual(page.getWidth() - 0.001);
        expect(y! + d!).toBeGreaterThanOrEqual(page.getHeight() - 0.001);
      }
    },
    // Each case rasterizes four full-resolution pages on the CI runner.
    60_000,
  );
  it('outlines untrusted markup without executing it', async () => {
    const svg = await buildQrSvg(
      {
        ...card,
        label: '<b>Room 001</b>',
        outletName: 'Rooms & dining',
      },
      { name: 'Other hotel' },
    );
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('Ternopil Dew Hotel');
    await expect(rasterizeQrSvg(svg, 420)).resolves.toBeInstanceOf(Buffer);
  });
  it('rejects overlong or unsupported labels instead of silently shrinking or losing characters', async () => {
    for (const label of ['W'.repeat(100), '長'.repeat(20)]) {
      await expect(buildQrSvg({ ...card, label }, brand)).rejects.toMatchObject({ status: 400 });
    }
  });
});
