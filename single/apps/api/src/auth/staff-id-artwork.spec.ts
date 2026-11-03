import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { unzipSync } from 'fflate';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { STAFF_ID_DESIGNS } from '@hotelqr/contracts';
import { exportStaffIds, staffIdPng, staffIdSvg, type StaffIdArtwork } from './staff-id-artwork.js';
const card: StaffIdArtwork = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Alex Morgan',
  hotel: 'Ternopil Dew Hotel & Suite',
  employeeNumber: 'HQ-0024',
  department: 'Guest services',
  jobTitle: 'Front desk associate',
  photoDataUrl: null,
  expiresAt: new Date('2028-12-31'),
  credential:
    'hqr_badge_v1_11111111-1111-4111-8111-111111111111_aP6-7wS5wS_8BS5K75wS_8BS5K75wS_8BS5K75wS_8B',
  design: 'signature_evergreen',
  orientation: 'portrait',
};
function operators(pdf: PDFDocument, index: number) {
  const contents = pdf.getPage(index).node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => pdf.context.lookup(ref, PDFRawStream))
      : [contents as PDFRawStream];
  return streams
    .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii'))
    .join('\n');
}
describe('staff ID production artwork', () => {
  it.each(
    STAFF_ID_DESIGNS.flatMap((d) =>
      (['portrait', 'landscape'] as const).map((orientation) => ({ ...d, orientation })),
    ),
  )(
    'renders and scans $name in $orientation at 300 dpi',
    async ({ id, orientation }) => {
      const data = { ...card, design: id, orientation };
      for (const side of ['front', 'back'] as const) {
        const svg = await staffIdSvg(data, side);
        expect(svg).not.toMatch(/<script|<text|https?:\/\/(?!www\.w3\.org)/);
        const png = await staffIdPng(svg, orientation);
        expect(await sharp(png).metadata()).toMatchObject({
          density: 300,
          width: orientation === 'landscape' ? 1011 : 638,
          hasAlpha: false,
        });
        if (side === 'back') {
          const { data: raw, info } = await sharp(png)
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          expect(jsQR(new Uint8ClampedArray(raw), info.width, info.height)?.data).toBe(
            card.credential,
          );
        }
      }
    },
    15000,
  );
  it.each(['portrait', 'landscape'])(
    'exports exact CR80 front/back PDF pages for %s',
    async (orientation) => {
      const file = await exportStaffIds([{ ...card, orientation }], {
        badgeIds: [card.id],
        format: 'pdf',
        side: 'both',
      });
      const pdf = await PDFDocument.load(file.data);
      expect(pdf.getPageCount()).toBe(2);
      for (const page of pdf.getPages()) {
        expect((page.getWidth() * 25.4) / 72).toBeCloseTo(
          orientation === 'landscape' ? 85.6 : 54,
          4,
        );
        expect((page.getHeight() * 25.4) / 72).toBeCloseTo(
          orientation === 'landscape' ? 54 : 85.6,
          4,
        );
      }
    },
  );
  it('exports A4 duplex sheets with aligned mirrored backs and crop marks', async () => {
    const records = Array.from({ length: 7 }, (_, i) => ({ ...card, id: `card-${i}` }));
    const file = await exportStaffIds(records, {
      badgeIds: records.map((c) => c.id),
      format: 'a4',
      side: 'both',
    });
    const pdf = await PDFDocument.load(file.data);
    expect(pdf.getPageCount()).toBe(4);
    for (const page of pdf.getPages()) {
      expect((page.getWidth() * 25.4) / 72).toBeCloseTo(210, 4);
      expect((page.getHeight() * 25.4) / 72).toBeCloseTo(297, 4);
    }
    expect(operators(pdf, 0).match(/\bDo\b/g)).toHaveLength(6);
    expect(operators(pdf, 1).match(/\bDo\b/g)).toHaveLength(6);
    expect(operators(pdf, 0)).toMatch(/\bS\b/);
  }, 20_000);
  it('includes all image formats and sides in a safe named ZIP', async () => {
    const result = await exportStaffIds([card], {
      badgeIds: [card.id],
      format: 'zip',
      side: 'both',
    });
    expect(Object.keys(unzipSync(result.data)).sort()).toEqual(
      [
        'README.txt',
        `staff-id-${card.id}-front.jpg`,
        `staff-id-${card.id}-back.jpg`,
        `staff-id-${card.id}-back.png`,
        `staff-id-${card.id}-back.svg`,
        `staff-id-${card.id}-front.png`,
        `staff-id-${card.id}-front.svg`,
      ].sort(),
    );
  });
  it('exports maximum-quality 300-dpi JPEG artwork', async () => {
    const result = await exportStaffIds([card], {
      badgeIds: [card.id],
      format: 'jpeg',
      side: 'front',
    });
    expect(result.mime).toBe('image/jpeg');
    expect(await sharp(result.data).metadata()).toMatchObject({
      density: 300,
      width: 638,
      chromaSubsampling: '4:4:4',
      hasAlpha: false,
    });
  });
  it('uses a non-credential QR value in sample previews', async () => {
    const png = await staffIdPng(
      await staffIdSvg(
        { ...card, credential: 'HOTELQR STAFF CARD DESIGN PREVIEW — NOT A LOGIN CREDENTIAL' },
        'back',
        true,
      ),
      'portrait',
    );
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).not.toMatch(
      /^hqr_badge/,
    );
  });
});
