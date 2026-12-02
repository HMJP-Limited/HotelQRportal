import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import jsQR from 'jsqr';
import type { QrCardDesign } from '@hotelqr/contracts';
import { QR_CARD_DESIGNS } from '@hotelqr/contracts';
import { buildQrArtwork, buildQrSvg, rasterizeQrSvg } from './qr-artwork.js';
import type { QrArtworkBrand, QrArtworkCard } from './qr-artwork.js';
const approved = JSON.parse(
  await readFile(new URL('./fixtures/qr-approved-layouts.json', import.meta.url), 'utf8'),
) as {
  brand: QrArtworkBrand;
  cases: Array<{
    design: QrCardDesign;
    type: 'room' | 'table' | 'outlet';
    preview: boolean;
    sha256: string;
  }>;
};
const card = (type: 'room' | 'table' | 'outlet'): QrArtworkCard => ({
  type,
  label: type === 'room' ? 'Room 001' : type === 'table' ? 'Table 1' : 'Outside Pool Bar',
  outletName: type === 'room' ? 'Rooms' : 'Outside Pool Bar',
  placement: type === 'table' ? 'table_tent' : 'nightstand',
  url: 'https://example.invalid/hotelqr-design-preview',
});
// These independent fingerprints come from the archived renderer that produced the
// user's approved PDF. Do not regenerate them from the implementation under test.
describe('approved QR artwork identity', () => {
  it.each(approved.cases)(
    'preserves $design $type preview=$preview composition, spacing, palette and outlined typography',
    async (ref) => {
      expect(
        createHash('sha256')
          .update(await buildQrSvg(card(ref.type), approved.brand, ref.design, ref.preview))
          .digest('hex'),
      ).toBe(ref.sha256);
    },
  );
  it.each(QR_CARD_DESIGNS)(
    'keeps $name machine-readable for rooms, tables and outlets',
    async ({ id }) => {
      for (const type of ['room', 'table', 'outlet'] as const) {
        const input = card(type),
          art = await buildQrArtwork(input, approved.brand, id);
        const { data, info } = await sharp(await rasterizeQrSvg(art.svg, 840))
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).toBe(input.url);
        expect(art.qr.x).toBeGreaterThanOrEqual(0);
        expect(art.qr.y).toBeGreaterThanOrEqual(0);
        expect(art.qr.x + art.qr.size).toBeLessThanOrEqual(420);
        expect(art.qr.y + art.qr.size).toBeLessThanOrEqual(art.height);
      }
    },
    20000,
  );
  it('restores the supplied Palm Pavilion hierarchy and retains a single renderer for preview and export', async () => {
    const art = await buildQrArtwork(
      { ...card('table'), outletName: 'Pool Bar Inside' },
      approved.brand,
      'palm_pavilion',
    );
    expect(art.qr).toEqual({ x: 94, y: 309, size: 232 });
    expect(art.texts.find((t) => t.role === 'outlet')).toMatchObject({
      value: 'POOL BAR INSIDE',
    });
    expect(art.texts.find((t) => t.role === 'instruction')!.fontSize).toBeCloseTo(10, 1);
    expect(art.texts.find((t) => t.role === 'location')).toMatchObject({
      value: 'TABLE 1',
    });
    expect(art.svg).toContain('x="299" y="119"');
    expect(art.svg).toContain('y="407"');
    expect(await buildQrSvg(card('table'), approved.brand)).toBe(
      await buildQrSvg(card('table'), approved.brand, 'signature_evergreen'),
    );
  });
});
