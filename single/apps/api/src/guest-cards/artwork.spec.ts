import { describe, it, expect } from 'vitest';
import { blankGuestCard, GUEST_CARD_DESIGNS, type GuestCardDesign } from '@hotelqr/contracts';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { guestCardLogo, guestCardPages, exportGuestCard } from './artwork.js';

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
  it('places the trimmed hotel logo above the title and gives directory and notices distinct sections', async () => {
    const padded = await sharp({
      create: { width: 160, height: 80, channels: 4, background: '#00000000' },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="100" height="30"><rect width="100" height="30" fill="#16382e"/></svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    const logo = await guestCardLogo(padded);
    const meta = await sharp(Buffer.from(logo.split(',')[1]!, 'base64')).metadata();
    expect([meta.width, meta.height]).toEqual([100, 30]);
    const [page] = guestCardPages(sample, 'Hotel', logo);
    expect(page!.indexOf('<image')).toBeLessThan(page!.indexOf('id="title-band"'));
    expect(page!.indexOf('id="title-band"')).toBeLessThan(
      page!.indexOf('data-section="directory"'),
    );
    expect(page!.indexOf('data-section="directory"')).toBeLessThan(
      page!.indexOf('data-section="notices"'),
    );
    expect(page!.match(/<image /g)).toHaveLength(1);
    expect(guestCardPages({ ...sample, contacts: [] }, 'Hotel')[0]).not.toContain(
      'data-section="directory"',
    );
    expect(guestCardPages({ ...sample, notices: [] }, 'Hotel')[0]).not.toContain(
      'data-section="notices"',
    );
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
