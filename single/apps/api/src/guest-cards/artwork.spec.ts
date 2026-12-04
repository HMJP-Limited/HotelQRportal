import { describe, it, expect } from 'vitest';
import { blankGuestCard, GUEST_CARD_DESIGNS, type GuestCardDesign } from '@hotelqr/contracts';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { guestCardPages, exportGuestCard } from './artwork.js';

const sample = {
  ...blankGuestCard(),
  contacts: [
    { label: 'Hotel WhatsApp', number: '+2349050313992' },
    { label: 'Reception', number: '101' },
  ],
  notices: [
    { text: 'Fee for smoking in a guest room', fee: { amount: '100000', currency: 'NGN' } },
  ],
};
describe('guest information stationery', () => {
  it('renders 25 independent one-page designs with unique artwork', () => {
    const seen = new Set<string>();
    for (const design of Object.keys(GUEST_CARD_DESIGNS) as GuestCardDesign[]) {
      const pages = guestCardPages({ ...sample, design }, 'Ternopil Dew Hotel & Suite');
      expect(pages).toHaveLength(1);
      seen.add(pages[0]!);
    }
    expect(seen.size).toBe(25);
  });
  it('paginates long directories and exports each page and the full PDF', async () => {
    const pages = guestCardPages(
      {
        ...sample,
        contacts: Array.from({ length: 28 }, (_, i) => ({
          label: 'Guest services ' + i,
          number: '01234 567 890',
        })),
      },
      'Hotel',
    );
    expect(pages.length).toBeGreaterThan(1);
    const pdf = await PDFDocument.load(await exportGuestCard(pages, 'pdf', 'a5', 0));
    expect(pdf.getPageCount()).toBe(pages.length);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo((148 * 72) / 25.4);
    for (const [format, paper, w, h] of [
      ['jpeg', 'letter', 2550, 3300],
      ['png', 'a4', 2480, 3508],
    ] as const) {
      const image = await sharp(await exportGuestCard(pages, format, paper, 1)).metadata();
      expect([image.format, image.width, image.height, image.density]).toEqual([format, w, h, 300]);
    }
  }, 30000);
});
