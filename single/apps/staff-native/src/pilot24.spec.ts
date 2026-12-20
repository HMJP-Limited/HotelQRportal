import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { rollClearance } from './printing';
import { restoreTransfer } from './mobile';
import { buildLine } from './policy';
import { translate } from './i18n';
describe('RC31 print geometry', () => {
  it.each([58, 76, 80])(
    'keeps %i mm roll width and adds exactly 3 mm above each page',
    async (width) => {
      const pdf = await PDFDocument.create();
      for (const h of [180, 550])
        pdf.addPage([(width * 72) / 25.4, h]).drawText('Receipt', { x: 5, y: 10 });
      const result = await PDFDocument.load(
        await rollClearance(await pdf.saveAsBase64({ dataUri: true })),
      );
      expect(result.getPageCount()).toBe(2);
      result.getPages().forEach((p, i) => {
        expect((p.getWidth() * 25.4) / 72).toBeCloseTo(width, 5);
        expect(p.getHeight()).toBeCloseTo([180, 550][i]! + (3 * 72) / 25.4, 5);
      });
    },
  );
  it('leaves sheet PDFs untouched', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]);
    const raw = await pdf.saveAsBase64({ dataUri: true });
    expect(await rollClearance(raw)).toBe(raw);
  });
});
describe('shared basket review', () => {
  const item = {
    id: 'id',
    name: 'Coffee',
    priceMinor: 1500,
    available: true,
    modifierGroups: [
      { id: 'milk', min: 1, options: [{ id: 'soy', priceDeltaMinor: 25, name: 'Soy' }] },
    ],
  };
  const line = buildLine(item, { soy: 1 }, 2, '');
  it('reconstitutes selections against the current outlet menu', () => {
    expect(restoreTransfer([item], [line.entry])).toEqual([line]);
    expect(restoreTransfer([], [line.entry])).toBeUndefined();
    expect(restoreTransfer([{ ...item, priceMinor: 2000 }], [line.entry])).toBeUndefined();
    expect(restoreTransfer([{ ...item, available: false }], [line.entry])).toBeUndefined();
    expect(restoreTransfer([{ ...item, allergenTags: ['milk'] }], [line.entry])).toBeUndefined();
  });
  it('localizes operational actions', () => {
    for (const lang of ['fr', 'pcm', 'ar'] as const)
      for (const label of [
        'Claim basket',
        'Feed lines',
        'Review missed tickets',
        'Payment activity',
        'Report alert issue',
      ])
        expect(translate(label, lang)).not.toBe(label);
  });
});
