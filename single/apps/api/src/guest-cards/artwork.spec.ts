import { describe, it, expect } from 'vitest';
import {
  blankGuestCard,
  defaultGuestHeading,
  GUEST_HEADING_FONTS,
  GuestCardSchema,
  type GuestHeadingStyle,
  guestContactEmphasis,
  guestContactKind,
  GUEST_CARD_DESIGNS,
  type GuestCardDesign,
} from '@hotelqr/contracts';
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
      expect(pages).toEqual(
        guestCardPages(
          {
            ...sample,
            design,
            title: 'GUEST INFORMATION',
            directoryHeading: 'HOTEL DIRECTORY',
            noticeHeading: 'HOUSE NOTICES',
          },
          'Ternopil Dew Hotel & Suite',
        ),
      );
      seen.add(pages[0]!);
    }
    expect(seen.size).toBe(25);
  });
  it('embeds real font variants, preserves legacy defaults and applies each heading independently', () => {
    const defaults = {
      title: defaultGuestHeading('title'),
      directory: defaultGuestHeading('directory'),
      notices: defaultGuestHeading('notices'),
    };
    const original = guestCardPages(sample, 'Hotel')[0];
    const render = (typography: NonNullable<typeof sample.typography>) =>
      guestCardPages({ ...sample, typography }, 'Hotel')[0]!;
    expect(render(defaults)).toBe(original);
    const variants = new Set<string>();
    for (const family of Object.keys(GUEST_HEADING_FONTS) as GuestHeadingStyle['family'][]) {
      for (const weight of [400, 500, 700] as const)
        variants.add(render({ title: { family, weight, size: 30 } }));
    }
    expect(variants.size).toBe(9);
    for (const key of ['title', 'directory', 'notices'] as const) {
      expect(render({ [key]: { ...defaults[key], size: defaults[key].size + 1 } })).not.toBe(
        original,
      );
      expect(
        GuestCardSchema.safeParse({
          ...sample,
          typography: { [key]: { ...defaults[key], size: 0 } },
        }).success,
      ).toBe(false);
    }
    const formatted = {
      ...sample,
      contacts: [{ label: 'Hotel WhatsApp', number: '+234 905 031 3992' }, sample.contacts[1]!],
    };
    expect(guestCardPages(formatted, 'Hotel')[0]).toBe(original);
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
  it('distinguishes extensions and direct numbers, and honors explicit emphasis and type', () => {
    const [external, reception] = sample.contacts;
    expect(guestContactKind(external!)).toBe('whatsapp');
    expect(guestContactKind({ label: 'External line', number: '+234 905 031 3992' })).toBe('phone');
    expect(guestContactKind({ ...external!, kind: 'extension' })).toBe('extension');
    expect(guestContactEmphasis(reception!)).toBe(true);
    expect(guestContactEmphasis({ label: 'Security', number: '127' })).toBe(true);
    const [page] = guestCardPages(sample, 'Hotel');
    expect(page!.indexOf('data-section="directory"')).toBeLessThan(
      page!.indexOf('data-section="direct"'),
    );
    expect(page!.indexOf('data-section="direct"')).toBeLessThan(
      page!.indexOf('data-section="notices"'),
    );
    expect(
      guestCardPages(
        { ...sample, contacts: [external!, { ...reception!, emphasized: false }] },
        'Hotel',
      )[0],
    ).not.toBe(page);
    expect(guestCardPages({ ...sample, extensionHeading: 'Ext.' }, 'Hotel')[0]).not.toBe(page);
    expect(guestCardPages({ ...sample, contacts: [external!] }, 'Hotel')[0]).not.toContain(
      'data-section="directory"',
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
