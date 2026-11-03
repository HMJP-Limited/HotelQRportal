import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { QR_CARD_DESIGNS, QR_PAPER_SIZES } from '@hotelqr/contracts';
import { buildQrArtwork, buildQrSvg, rasterizeQrSvg } from './qr-artwork.js';
import type { QrArtworkCard } from './qr-artwork.js';

const brand = {
  name: 'Ternopil Dew Hotel & Suite',
  ternopilIdentity: true,
  websiteLabel: 'ternopildew.com · Asaba',
};
const url = 'https://order.example.invalid/r/v1.print-legibility.check';
const config = JSON.parse(
  await readFile(new URL('../../../../config/hotel/guest-locations.json', import.meta.url), 'utf8'),
) as {
  groups: {
    name: string;
    destinationType: 'room' | 'table';
    placement: QrArtworkCard['placement'];
    locations: string[];
  }[];
};
const cards: QrArtworkCard[] = config.groups.flatMap((g) =>
  g.locations.map((location) => ({
    label: `${g.destinationType === 'room' ? 'Room' : 'Table'} ${location}`,
    outletName: g.name,
    placement: g.placement,
    type: g.destinationType,
    url,
  })),
);

describe('QR print legibility', () => {
  it.each(QR_CARD_DESIGNS)(
    'retains strong rendered contrast behind every text run: $name',
    async ({ id }) => {
      const channels = Array.from({ length: 256 }, (_, i) => {
        const v = i / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      const luminance = (r: number, g: number, b: number) =>
        0.2126 * channels[r]! + 0.7152 * channels[g]! + 0.0722 * channels[b]!;
      for (const card of [
        cards[0]!,
        cards.find((c) => c.label === 'Table 20')!,
        {
          label: 'Outside Pool Bar',
          outletName: 'Outside Pool Bar',
          type: 'outlet' as const,
          placement: 'desk' as const,
          url,
        },
      ]) {
        const art = await buildQrArtwork(card, brand, id);
        let background = art.svg;
        const masks = art.texts.map((run, i) => {
          background = background.replace(run.svg, '');
          return run.svg.replace(`fill="${run.colour}"`, `fill="rgb(${i + 1},128,200)"`);
        });
        const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592" viewBox="0 0 420 592">${masks.join('')}</svg>`;
        const [bg, ink] = await Promise.all(
          [background, mask].map(async (svg) =>
            sharp(await rasterizeQrSvg(svg, 840))
              .ensureAlpha()
              .raw()
              .toBuffer(),
          ),
        );
        const fg = art.texts.map((t) => {
          const hex = t.colour.slice(1);
          return luminance(
            parseInt(hex.slice(0, 2), 16),
            parseInt(hex.slice(2, 4), 16),
            parseInt(hex.slice(4, 6), 16),
          );
        });
        const minimum = art.texts.map(() => Infinity);
        const samples = art.texts.map(() => 0);
        let quietZoneInk = 0;
        for (let p = 0; p < ink.length; p += 4) {
          const px = (p / 4) % 840,
            py = Math.floor(p / 4 / 840);
          if (
            ink[p + 3]! >= 128 &&
            px >= art.qr.x * 2 &&
            px < (art.qr.x + art.qr.size) * 2 &&
            py >= art.qr.y * 2 &&
            py < (art.qr.y + art.qr.size) * 2
          )
            quietZoneInk++;
          if (ink[p + 3] !== 255 || ink[p + 1] !== 128 || ink[p + 2] !== 200) continue;
          const i = ink[p]! - 1;
          if (i < 0 || i >= fg.length) continue;
          const b = luminance(bg[p]!, bg[p + 1]!, bg[p + 2]!);
          const ratio = (Math.max(fg[i]!, b) + 0.05) / (Math.min(fg[i]!, b) + 0.05);
          minimum[i] = Math.min(minimum[i]!, ratio);
          samples[i]!++;
        }
        for (const [i, run] of art.texts.entries()) {
          expect(samples[i], `${id}: no opaque glyph samples for ${run.value}`).toBeGreaterThan(0);
          expect(minimum[i], `${id}: contrast behind ${run.value}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(quietZoneInk, `${id}: text must not enter the QR quiet zone`).toBe(0);
      }
    },
    20_000,
  );

  it.each(QR_CARD_DESIGNS)(
    'keeps every location readable with safe margins on all papers: $name',
    async ({ id }) => {
      expect(cards).toHaveLength(76);
      for (const card of [
        ...cards,
        {
          label: 'Outside Pool Bar',
          outletName: 'Outside Pool Bar',
          type: 'outlet' as const,
          placement: 'desk' as const,
          url,
        },
      ]) {
        const artwork = await buildQrArtwork(card, brand, id);
        expect(artwork.svg).not.toMatch(/arc-type-|band-and-type|#C9A227.*<text/);
        for (const text of artwork.texts) {
          for (const paper of Object.values(QR_PAPER_SIZES)) {
            const scaleMm = Math.max(paper.widthMm / 420, paper.heightMm / 592);
            const x = (paper.widthMm - 420 * scaleMm) / 2;
            const y = (paper.heightMm - 592 * scaleMm) / 2;
            expect(
              (text.fontSize * scaleMm * 72) / 25.4,
              `${id}: ${text.value}`,
            ).toBeGreaterThanOrEqual(12);
            expect(
              Math.min(
                x + text.bounds.minX * scaleMm,
                paper.widthMm - x - text.bounds.maxX * scaleMm,
                y + text.bounds.minY * scaleMm,
                paper.heightMm - y - text.bounds.maxY * scaleMm,
              ),
            ).toBeGreaterThanOrEqual(5);
          }
        }
        for (let i = 0; i < artwork.texts.length; i++)
          for (const b of artwork.texts.slice(i + 1)) {
            const a = artwork.texts[i]!.bounds;
            expect(
              Math.min(a.maxX, b.bounds.maxX) <= Math.max(a.minX, b.bounds.minX) ||
                Math.min(a.maxY, b.bounds.maxY) <= Math.max(a.minY, b.bounds.minY),
            ).toBe(true);
          }
      }
    },
    60_000,
  );

  it('keeps default option 1 and separates the actual table headline and instruction ink', async () => {
    const card: QrArtworkCard = {
      label: 'Table 20',
      outletName: 'Outside Pool Bar',
      type: 'table',
      placement: 'table_tent',
      url,
    };
    expect(await buildQrSvg(card, brand)).toBe(
      await buildQrSvg(card, brand, 'signature_evergreen'),
    );
    const artwork = await buildQrArtwork(card, brand);
    const headline = artwork.texts.find((t) => t.value === 'Something delicious.')!;
    const instruction = artwork.texts.find((t) => t.role === 'instruction')!;
    expect(instruction.bounds.minY - headline.bounds.maxY).toBeGreaterThan(4);
    const masks = await Promise.all(
      [headline, instruction].map(async (t) =>
        sharp(
          await rasterizeQrSvg(
            `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592" viewBox="0 0 420 592">${t.svg}</svg>`,
            840,
          ),
        )
          .ensureAlpha()
          .raw()
          .toBuffer(),
      ),
    );
    let overlap = 0;
    for (let i = 3; i < masks[0]!.length; i += 4)
      if (masks[0]![i]! >= 128 && masks[1]![i]! >= 128) overlap++;
    expect(overlap).toBe(0);
  });

  it.each(QR_CARD_DESIGNS)(
    'keeps previews and wrapped outlet labels readable: $name',
    async ({ id }) => {
      const art = await buildQrArtwork(
        {
          label: 'Outside Pool Bar',
          outletName: 'Outside Pool Bar',
          type: 'outlet',
          placement: 'desk',
          url,
        },
        brand,
        id,
        true,
      );
      expect(art.texts.find((t) => t.role === 'footer')!.value).toBe('DESIGN PREVIEW');
      expect(art.texts.every((t) => (t.fontSize * 0.25 * 72) / 25.4 >= 12)).toBe(true);
    },
  );
});
