import { receiptPrintWidthMm } from '@hotelqr/contracts';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import { breakfastWorksheetPdf, worksheetRoll } from './breakfast-worksheet.js';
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

it('fits 43 rooms on A4 sheets with three cards across and three checkboxes in a row', async () => {
  const shapes = vi.spyOn(PDFPage.prototype, 'drawRectangle');
  const text = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const pdf = await PDFDocument.load(await breakfastWorksheetPdf(worksheet));
    expect(pdf.getPageCount()).toBe(2);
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
      const marks = boxes.slice(index * 3, index * 3 + 3);
      expect(new Set(marks.map(({ y }) => y)).size).toBe(1);
      for (const [position, box] of marks.entries()) {
        expect(box.x).toBeGreaterThan(card.x!);
        expect(box.x! + box.width!).toBeLessThan(card.x! + card.width!);
        if (position > 0) expect(box.x).toBeGreaterThan(marks[position - 1]!.x! + box.width!);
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
    const legend =
      'RD: Room Delivery     |     ER: Showed Up at Restaurant     |     NR: No Response';
    expect(content).toContain('Service date: 23 Dec 2026');
    expect(content.indexOf(legend)).toBeGreaterThan(0);
    expect(content.indexOf(legend)).toBeLessThan(content.indexOf('Room 001'));
    expect(content.filter((line) => /^(RD|ER|NR)$/.test(line))).toEqual(
      worksheet.rooms.flatMap(() => ['RD', 'ER', 'NR']),
    );
    expect(content).toContain('Floor Ground');
    expect(content).toContain('Page 1 of 2  |  43 rooms');
    expect(content).not.toContain('PRIVATE GUEST NAME');
  } finally {
    shapes.mockRestore();
    text.mockRestore();
  }
});

it('repeats the key before the rooms on a continuation page', async () => {
  const text = vi.spyOn(PDFPage.prototype, 'drawText');
  try {
    const rooms = [
      ...worksheet.rooms,
      ...Array.from({ length: 3 }, (_, index) => ({
        number: String(index + 44).padStart(3, '0'),
        floor: null,
      })),
    ];
    const pdf = await PDFDocument.load(await breakfastWorksheetPdf({ ...worksheet, rooms }));
    expect(pdf.getPageCount()).toBe(2);
    const content = text.mock.calls.map(([value]) => value);
    const legends = content.flatMap((value, index) =>
      value.startsWith('RD: Room Delivery') ? [index] : [],
    );
    expect(legends).toHaveLength(2);
    expect(legends[1]).toBeLessThan(content.indexOf('Room 046'));
    expect(content).toContain('Page 2 of 2  |  46 rooms');
  } finally {
    text.mockRestore();
  }
});

it.each(['58mm', '76mm', '80mm'] as const)(
  'fits two room boxes and all three marks across a %s roll within the print head',
  async (paper) => {
    const shapes = vi.spyOn(PDFPage.prototype, 'drawRectangle');
    const text = vi.spyOn(PDFPage.prototype, 'drawText');
    try {
      const pdf = await PDFDocument.load(await breakfastWorksheetPdf(worksheet, paper));
      expect(pdf.getPageCount()).toBe(4);
      for (const part of pdf.getPages()) expect(part.getHeight()).toBeLessThan((205 * 72) / 25.4);
      const page = pdf.getPage(0);
      expect(page.getWidth()).toBeCloseTo((Number.parseInt(paper) * 72) / 25.4);
      expect(page.getHeight()).toBeLessThan((297 * 72) / 25.4);
      const printableWidth = (receiptPrintWidthMm(paper) * 72) / 25.4;
      const rectangles = shapes.mock.calls.map(([options]) => options!);
      const cards = rectangles.filter(({ width }) => width! > 10);
      const boxes = rectangles.filter(({ width }) => width! < 10);
      expect(cards).toHaveLength(43);
      expect(new Set(cards.map(({ x }) => x)).size).toBe(2);
      expect(new Set(cards.slice(0, 2).map(({ y }) => y)).size).toBe(1);
      expect(boxes).toHaveLength(129);

      const content = text.mock.calls.map(([value]) => value);
      expect(content.filter((v) => v.startsWith('Room '))).toEqual(
        worksheet.rooms.map((r) => 'Room ' + r.number),
      );
      for (const service of ['Extra breakfast', 'Extra protein']) {
        const labels = text.mock.calls.filter(([v]) => v === service);
        expect(labels).toHaveLength(cards.length);
        labels.forEach(([, opt], i) => {
          expect(opt!.y).toBeLessThan(boxes[i * 3]!.y!);
          expect(opt!.y).toBeGreaterThan(cards[i]!.y!);
          expect(opt!.x! + opt!.font!.widthOfTextAtSize(service, opt!.size!) + 12).toBeLessThan(
            cards[i]!.x! + cards[i]!.width!,
          );
        });
      }
      const first = content.indexOf('Room 001');
      for (const legend of [
        'RD: Room Delivery',
        'ER: Showed Up at Restaurant',
        'NR: No Response',
      ]) {
        expect(content.indexOf(legend)).toBeGreaterThan(0);
        expect(content.indexOf(legend)).toBeLessThan(first);
      }
      expect(content.filter((line) => /^(RD|ER|NR)$/.test(line))).toEqual(
        worksheet.rooms.flatMap(() => ['RD', 'ER', 'NR']),
      );
      for (const [index, card] of cards.entries()) {
        const marks = boxes.slice(index * 3, index * 3 + 3);
        expect(new Set(marks.map(({ y }) => y)).size).toBe(1);
        expect(card.x! + card.width!).toBeLessThan(printableWidth);
      }
      const marks = text.mock.calls.filter(([value]) => /^(RD|ER|NR)$/.test(value));
      for (const [index, [value, options]] of marks.entries()) {
        const card = cards[Math.floor(index / 3)]!;
        const nextBox = index % 3 === 2 ? undefined : boxes[index + 1];
        const textRight = options!.x! + options!.font!.widthOfTextAtSize(value, options!.size!);
        expect(textRight).toBeLessThan(nextBox?.x ?? card.x! + card.width!);
      }
    } finally {
      shapes.mockRestore();
      text.mockRestore();
    }
  },
);

it('uses the configured receipt roll and falls back to 80 mm for a sheet setting', () => {
  expect(['58mm', '76mm', '80mm', 'a4'].map(worksheetRoll)).toEqual([
    '58mm',
    '76mm',
    '80mm',
    '80mm',
  ]);
});

it('requires breakfast reporting access and a room list', async () => {
  await expect(
    breakfastWorksheetPdf({ ...worksheet, rights: { ...worksheet.rights, reports: false } }),
  ).rejects.toThrow('Breakfast reports permission required.');
  await expect(breakfastWorksheetPdf({ ...worksheet, rooms: [] })).rejects.toThrow(
    'There are no rooms',
  );
});
