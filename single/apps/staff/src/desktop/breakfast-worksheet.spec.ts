import { PDFDocument, PDFPage } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import { breakfastWorksheetPdf } from './breakfast-worksheet.js';
import type { Board } from './breakfast.js';

const worksheet = {
  day: '2026-12-23',
  zone: 'Africa/Lagos',
  policy: { start: '06:00', end: '10:30' } as Board['policy'],
  rights: { reports: true } as Board['rights'],
  rooms: Array.from({ length: 43 }, (_, index) => ({
    number: String(index + 1).padStart(3, '0'),
    floor: index === 0 ? 'Ground' : null,
    people: [{ guest: 'PRIVATE GUEST NAME', status: 'served' }],
  })),
};

it('lays out every room three across on A4 with three blank checkboxes per room', async () => {
  const shapes = vi.spyOn(PDFPage.prototype, 'drawRectangle');
  const text = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const pdf = await PDFDocument.load(await breakfastWorksheetPdf(worksheet));
    expect(pdf.getPageCount()).toBe(3);
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo((210 * 72) / 25.4);
      expect(page.getHeight()).toBeCloseTo((297 * 72) / 25.4);
    }

    const cards = shapes.mock.calls.map(([shape]) => shape!).filter(({ width }) => width! > 11);
    const boxes = shapes.mock.calls.map(([shape]) => shape!).filter(({ width }) => width === 11);
    expect(cards).toHaveLength(43);
    expect(new Set(cards.map(({ x }) => x)).size).toBe(3);
    expect(new Set(cards.slice(0, 3).map(({ y }) => y)).size).toBe(1);
    expect(cards[3]!.y).toBeLessThan(cards[0]!.y!);
    expect(cards[3]!.x).toBe(cards[0]!.x);
    expect(boxes).toHaveLength(129);
    for (const [index, card] of cards.entries()) {
      expect(card.x! + card.width!).toBeLessThan(pdf.getPage(0).getWidth());
      expect(card.y).toBeGreaterThan(32);
      for (const box of boxes.slice(index * 3, index * 3 + 3)) {
        expect(box.color).toBeUndefined();
        expect(box.borderColor).toBeDefined();
        expect(box.y).toBeGreaterThan(card.y!);
        expect(box.y! + box.height!).toBeLessThan(card.y! + card.height!);
      }
    }

    const content = text.mock.calls.map(([value]) => value);
    expect(content.filter((line) => /^Room \d/.test(line))).toEqual(
      worksheet.rooms.map(({ number }) => 'Room ' + number),
    );
    expect(content.filter((line) => line === 'Service date: 23 Dec 2026')).toHaveLength(3);
    expect(content.filter((line) => line === 'RD  Room delivery')).toHaveLength(43);
    expect(content.filter((line) => line === 'ER  Showed up at restaurant')).toHaveLength(43);
    expect(content.filter((line) => line === 'NO RESPONSE')).toHaveLength(43);
    expect(content).toContain('Floor Ground');
    expect(content).toContain('Page 3 of 3  |  43 rooms');
    expect(content).not.toContain('PRIVATE GUEST NAME');
  } finally {
    shapes.mockRestore();
    text.mockRestore();
  }
});

it('requires breakfast reporting access and a room list', async () => {
  await expect(
    breakfastWorksheetPdf({ ...worksheet, rights: { ...worksheet.rights, reports: false } }),
  ).rejects.toThrow('Breakfast reports permission required.');
  await expect(breakfastWorksheetPdf({ ...worksheet, rooms: [] })).rejects.toThrow(
    'There are no rooms',
  );
});
