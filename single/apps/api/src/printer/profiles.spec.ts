import { describe, expect, it } from 'vitest';
import { DocumentDraftSchema, standardStyle } from '@hotelqr/contracts';
import { PDFDocument } from 'pdf-lib';
import { automatic, profile, copies } from './profiles.js';
import { combined } from './bill.js';
import { renderEscPosTicket } from './printer.service.js';
import { buildFolioPdf } from '../pms/folio-pdf.js';
const at = new Date('2026-12-01T10:00:00Z');
const round = {
  number: 'BILL-1',
  currency: 'NGN',
  lines: [
    {
      name: 'Grilled fish',
      quantity: 2,
      unitMinor: 3000,
      amountMinor: 6000,
      modifiers: ['Sauce on the side'],
    },
  ],
  totalMinor: 6000,
  serviceChargeMinor: 0,
  tipMinor: 0,
  creditMinor: 0,
  taxMinor: 419,
  vat: 'VAT included',
  dueMinor: 3000,
};
describe('Print profiles', () => {
  it('keeps new hotels on existing routes and rejects unsafe copy counts and invoice sizes', () => {
    expect(automatic([])).toEqual({ kitchen: true, bar: true, sales: true });
    expect(profile([], 'combined').paper).toBeNull();
    for (const style of [
      { ...standardStyle('folio'), paper: '80mm' },
      { ...standardStyle('folio'), copies: 0 },
      { ...standardStyle('folio'), footer: 'Bad\u001b@' },
    ])
      expect(DocumentDraftSchema.safeParse({ kind: 'folio', style }).success).toBe(false);
  });
  it('keeps the complete bill within a 72 mm head and duplicates all pages for a direct job', async () => {
    const data = await combined(
      { hotel: 'Sample' },
      { ...standardStyle('combined'), paper: '80mm', font: 'large' },
      'Restaurant · Table 5',
      at,
      Array(15).fill(round),
      'Clerk',
    );
    const pdf = await PDFDocument.load(data);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect(pdf.getPages().every((p) => p.getWidth() <= (72 * 72) / 25.4 + 0.01)).toBe(true);
    expect((await PDFDocument.load(await copies(data, 2))).getPageCount()).toBe(
      pdf.getPageCount() * 2,
    );
  });
  it('blocks mixing currencies in a folio', async () => {
    await expect(
      buildFolioPdf({
        hotel: 'Sample',
        zone: 'UTC',
        reference: 'F1',
        arrival: at,
        rooms: ['A'],
        amounts: { currency: 'NGN', accommodation: 5000, other: 0, paid: 0, revision: 1 },
        charges: [{ date: at, order: 'A', outlet: 'Bar', amount: 20, currency: 'USD' }],
      }),
    ).rejects.toThrow('currency mismatch');
  });
  it('sends two cut commands for two bar copies with instructions and local time', () => {
    const bytes = renderEscPosTicket({
      style: { ...standardStyle('bot'), paper: '58mm', copies: 2 },
      kind: 'bot',
      zone: 'Africa/Lagos',
      outletName: 'Pool',
      destination: 'Table 3',
      number: '004',
      placedAt: at,
      notes: 'No ice',
      items: [{ name: 'Juice', quantity: 1, modifiers: [], allergens: [], notes: null }],
    });
    const text = bytes.toString();
    expect(text.split('BAR ORDER TICKET')).toHaveLength(3);
    expect(text).toContain('11:00');
    expect(text).toContain('No ice');
    expect(text.split('\x1dVA\x03')).toHaveLength(3);
  });
});
