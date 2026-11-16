import { BadRequestException } from '@nestjs/common';
import QRCode from 'qrcode';
import type { QrCardDesign } from '@hotelqr/contracts';
import { getQrArtworkSize } from '@hotelqr/contracts';
import { outlineText, normalisePrintText } from './qr-text.js';
import type { QrTextOptions } from './qr-text.js';
import type { QrArtwork, QrArtworkCard, QrArtworkBrand, QrPrintText } from './qr-artwork.js';

// These layouts are the approved Classic Collection (16–25). They belong only
// to QR printing and never supply layouts, fonts or settings for IDs/reports.
const classicDesigns = [
  'imperial_crest',
  'porcelain_court',
  'regency_ribbon',
  'royal_meridian',
  'heritage_ledger',
  'pearl_salon',
  'botanical_conservatory',
  'grand_colonnade',
  'onyx_atelier',
  'silk_residence',
] as const satisfies readonly QrCardDesign[];
type ClassicDesign = (typeof classicDesigns)[number];
export const isClassicQrDesign = (design: QrCardDesign): design is ClassicDesign =>
  (classicDesigns as readonly string[]).includes(design);
type LogoRenderer = (
  brand: QrArtworkBrand,
  dark: boolean,
  x: number,
  y: number,
  width: number,
  height: number,
) => string;
const xml = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const r = (
  x: number,
  y: number,
  w: number,
  h: number,
  c: string,
  rx = 0,
  stroke = 'none',
  sw = 1,
) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" rx="${rx}" stroke="${stroke}" stroke-width="${sw}"/>`;
const p = (d: string, c: string, w = 1, fill = 'none') =>
  `<path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${w}"/>`;
const line = (x: number, y: number, xx: number, yy: number, c: string, w = 0.65) =>
  p(`M${x} ${y}H${xx}`, c, w).replace(`H${xx}`, `L${xx} ${yy}`);
const circle = (x: number, y: number, rad: number, c: string, w = 0.6, fill = 'none') =>
  `<circle cx="${x}" cy="${y}" r="${rad}" stroke="${c}" stroke-width="${w}" fill="${fill}"/>`;

export async function buildClassicQrArtwork(
  card: QrArtworkCard,
  brand: QrArtworkBrand,
  design: ClassicDesign,
  renderLogo: LogoRenderer,
): Promise<QrArtwork> {
  const texts: QrPrintText[] = [];
  let qrBounds: QrArtwork['qr'] | undefined;
  const room = card.type === 'room' || (!card.type && /^Room\s/i.test(card.label));
  const outlet = card.type === 'outlet';
  const footer = brand.websiteLabel ?? brand.name;
  const s = {
    name: card.label,
    type: room ? 'IN-ROOM DINING' : card.outletName.toUpperCase(),
    n: outlet
      ? card.label
          .trim()
          .split(/\s+/)
          .slice(0, 3)
          .map((word) => Array.from(word)[0] ?? '')
          .join('')
          .toUpperCase()
      : card.label.replace(/^(Room|Table)\s+/i, ''),
  };
  const d = { n: classicDesigns.indexOf(design) + 16 };
  const t = (
    value: string,
    x: number,
    y: number,
    size: number,
    colour: string,
    options: QrTextOptions = {},
  ) => {
    const clean = normalisePrintText(value);
    if (Array.from(clean).length > 100)
      throw new BadRequestException('A QR label is too long to print clearly.');
    const outlined = outlineText(clean, x, y, size, colour, {
      width: 340,
      ...options,
      font: options.serif ? brand.headingFont : brand.bodyFont,
    });
    if (outlined.missingGlyphs || outlined.fontSize < Math.min(size, 8) * 0.5)
      throw new BadRequestException(
        'A QR label cannot be printed clearly. Shorten it or use supported characters.',
      );
    texts.push({
      value: clean,
      role:
        clean === card.label || clean === card.label.toUpperCase()
          ? 'location'
          : clean === s.type
            ? 'outlet'
            : clean === footer || clean === brand.name.toUpperCase()
              ? 'footer'
              : clean.startsWith('Scan to')
                ? 'instruction'
                : 'text',
      fontSize: outlined.fontSize,
      fontName: outlined.fontName,
      colour,
      bounds: outlined.bounds,
      svg: outlined.svg,
    });
    return outlined.svg;
  };
  const ct = (
    value: string,
    y: number,
    size: number,
    colour: string,
    options: QrTextOptions = {},
  ) => t(value, 210, y, size, colour, { centre: true, ...options });
  const logo = (x: number, y: number, w: number, light = false) =>
    renderLogo(brand, light, x, y, w, (w * 468) / 1368.517);
  const ornament = (y: number, c: string) =>
    line(145, y, 193, y, c) + line(227, y, 275, y, c) + p(`M210 ${y - 5}l5 5-5 5-5-5Z`, c, 0.65);
  const ribbon = () => {
    const svg = t('DINING · AT YOUR LEISURE', 0, 0, 10, '#e5d2a9', { spacing: 3, width: 420 });
    const text = texts[texts.length - 1]!;
    const b = text.bounds;
    text.bounds = { minX: 28 + b.minY, maxX: 28 + b.maxY, minY: 490 - b.maxX, maxY: 490 - b.minX };
    text.svg = `<g transform="translate(28 490) rotate(-90)">${svg}</g>`;
    return text.svg;
  };
  const qrSvg = await QRCode.toString(card.url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#172420', light: '#ffffff' },
  });
  const viewBox = qrSvg.match(/viewBox="([\d .]+)"/)?.[1];
  if (!viewBox) throw new Error('QR artwork has no viewBox');
  const q = (x: number, y: number, size: number) => {
    if (qrBounds) throw new Error('A print design must contain exactly one QR code');
    qrBounds = { x, y, size };
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${viewBox}">${qrSvg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</svg>`;
  };
  let a = '';
  const green = '#123b30',
    gold = '#af8b50';
  if (d.n === 16) {
    a =
      r(0, 0, 420, 594, green) +
      r(19, 19, 382, 556, 'none', 0, gold, 0.8) +
      r(25, 25, 370, 544, 'none', 0, gold, 0.35);
    for (const [x, y, sx, sy] of [
      [32, 32, 1, 1],
      [388, 32, -1, 1],
      [32, 562, 1, -1],
      [388, 562, -1, -1],
    ])
      a += `<g transform="translate(${x} ${y}) scale(${sx} ${sy})">${p('M0 19V0H19M5 25V5H25', gold, 0.8)}${circle(7, 7, 3, gold, 0.8)}</g>`;
    a +=
      logo(100, 48, 220, true) +
      ct(s.type, 141, 9, '#dfc99a', { spacing: 2 }) +
      ct('At your leisure.', 171, 35, '#fff9e9', { serif: true }) +
      ornament(228, gold) +
      ct('Scan to explore the menu', 247, 11, '#f8f3e6') +
      r(101, 280, 218, 218, 'none', 0, gold, 0.6) +
      q(110, 289, 200) +
      r(91, 519, 238, 32, '#f8f3e6') +
      ct(s.name.toUpperCase(), 529, 10, green, { spacing: 2, width: 218 }) +
      ct(footer, 558, 7, '#dfc99a', { spacing: 1.5 });
  }
  if (d.n === 17) {
    const blue = '#243e62';
    a = r(0, 0, 420, 594, '#f8faf9') + r(22, 22, 376, 550, 'none', 0, '#92a8b7', 0.6);
    for (let y = 40; y < 555; y += 25)
      for (const x of [34, 386])
        a += p(`M${x} ${y - 6}q-8 6 0 12q8-6 0-12Z`, blue, 0.5) + circle(x, y, 1, blue, 0.5);
    a +=
      logo(100, 44, 220) +
      ornament(139, blue) +
      ct(s.type, 158, 8, blue, { spacing: 2 }) +
      ct('A moment', 184, 34, blue, { serif: true }) +
      ct('to savour.', 220, 34, blue, { serif: true }) +
      circle(210, 369, 112, '#92a8b7', 0.65) +
      circle(210, 369, 116, '#92a8b7', 0.35) +
      q(114, 273, 192) +
      ct('Scan to view the menu & order', 493, 10, blue) +
      ct(s.name, 521, 23, blue, { serif: true }) +
      ct(footer, 555, 7, blue, { spacing: 1.8 });
  }
  if (d.n === 18) {
    const ink = '#182e45';
    a =
      r(0, 0, 420, 594, '#f3ead9') +
      r(0, 0, 77, 594, ink) +
      line(64, 26, 64, 568, '#b29768') +
      ribbon() +
      logo(108, 38, 260) +
      t(s.type, 110, 148, 8, ink, { spacing: 1.6, width: 264 }) +
      t(
        s.name.startsWith('Room')
          ? 'Your stay,'
          : s.name.startsWith('Table')
            ? 'Your table,'
            : 'Your moment,',
        110,
        179,
        36,
        ink,
        { serif: true },
      ) +
      t('beautifully served.', 110, 218, 29, ink, { serif: true, width: 280 }) +
      line(110, 267, 374, 267, '#b29768') +
      q(143, 288, 198) +
      t('Scan to view the menu & order', 110, 507, 10, ink, { width: 276 }) +
      t(s.name, 110, 531, 23, ink, { serif: true, width: 264 }) +
      t(footer, 110, 570, 7, ink, { spacing: 1.4, width: 264 });
  }
  if (d.n === 19) {
    const ink = '#142330',
      g = '#dccb9c';
    a =
      r(0, 0, 420, 594, ink) +
      p('M26 568V74H65V42H97V25H323V42H355V74H394V568Z', g, 0.6) +
      p('M33 560V81H72V49H104V32H316V49H348V81H387V560Z', g, 0.3);
    for (let i = -3; i <= 3; i++) a += line(210, 26, 210 + i * 16, 49, g, 0.4);
    a +=
      logo(99, 65, 222, true) +
      ct(s.type, 158, 8, g, { spacing: 2 }) +
      ct('An invitation', 183, 32, '#faf4e8', { serif: true }) +
      ct('to indulge.', 219, 32, '#faf4e8', { serif: true }) +
      p('M92 485V315L126 281H294L328 315V485', g, 0.8) +
      q(111, 291, 198) +
      ct('Scan to view the menu & order', 506, 10, g) +
      ct(s.name.toUpperCase(), 532, 11, '#faf4e8', { spacing: 2 }) +
      ct(footer, 550, 7, g, { spacing: 1.4 });
  }
  if (d.n === 20) {
    const ink = '#262a25',
      g = '#8d8069';
    a =
      r(0, 0, 420, 594, '#f6f1e8') +
      logo(32, 32, 230) +
      line(32, 126, 388, 126, ink, 1) +
      t(s.type, 33, 143, 8, ink, { spacing: 1.8 }) +
      t('The dining', 32, 174, 43, ink, { serif: true }) +
      t('collection.', 32, 219, 43, ink, { serif: true }) +
      line(32, 281, 388, 281, g, 0.5) +
      q(32, 306, 208) +
      line(259, 306, 259, 514, g, 0.6) +
      t(s.n, 278, 305, s.n.length > 2 ? 37 : 47, ink, { serif: true, width: 105 }) +
      t(
        s.name.startsWith('Table')
          ? 'YOUR TABLE'
          : s.name.startsWith('Room')
            ? 'YOUR ROOM'
            : 'YOUR LOUNGE',
        279,
        364,
        7,
        ink,
        { spacing: 1, width: 110 },
      ) +
      t('Scan.', 279, 402, 19, ink, { serif: true }) +
      t('Choose.', 279, 427, 19, ink, { serif: true }) +
      t('Enjoy.', 279, 452, 19, ink, { serif: true }) +
      line(32, 532, 388, 532, ink, 0.8) +
      t(s.name, 33, 549, 13, ink, { width: 180 }) +
      t(footer, 388, 552, 7, ink, { right: true, spacing: 1, width: 160 });
  }
  if (d.n === 21) {
    const ink = '#684e52',
      g = '#b69b8c';
    a = r(0, 0, 420, 594, '#f5efec') + r(23, 23, 374, 548, 'none', 0, g, 0.5);
    for (const [x, y, sx, sy] of [
      [35, 35, 1, 1],
      [385, 35, -1, 1],
      [35, 559, 1, -1],
      [385, 559, -1, -1],
    ])
      a += `<g transform="translate(${x} ${y}) scale(${sx} ${sy})">${p('M0 34V15Q0 0 15 0H34M5 28V16Q5 5 16 5H28M0 19Q22 22 19 0', g, 0.8)}</g>`;
    a +=
      logo(99, 43, 222) +
      ct(s.type, 151, 8, ink, { spacing: 2.1 }) +
      ct('The pleasure', 182, 34, ink, { serif: true }) +
      ct('is all yours.', 218, 34, ink, { serif: true }) +
      ornament(267, g) +
      q(113, 287, 194) +
      ct('Scan to explore the menu', 497, 10, ink) +
      r(54, 524, 312, 28, '#e7dcd6') +
      ct(s.name.toUpperCase(), 533, 9, ink, { spacing: 2, width: 280 }) +
      ct(footer, 562, 7, ink, { spacing: 1.3 });
  }
  if (d.n === 22) {
    const ink = '#304d39',
      g = '#839572';
    a = r(0, 0, 420, 594, '#f5f7ed') + r(19, 19, 382, 556, 'none', 0, g, 0.5);
    for (const flip of [false, true]) {
      let leaf = p('M43 543C48 440 26 340 44 184', g, 0.8);
      for (let y = 210; y < 530; y += 34)
        leaf += p(
          `M40 ${y}C18 ${y - 5} 20 ${y - 22} 22 ${y - 24}C38 ${y - 21} 42 ${y - 10} 40 ${y}M41 ${y + 9}C61 ${y + 1} 60 ${y - 17} 57 ${y - 18}C44 ${y - 12} 40 ${y - 2} 41 ${y + 9}`,
          g,
          0.6,
        );
      a += `<g${flip ? ' transform="translate(420 0) scale(-1 1)"' : ''}>${leaf}</g>`;
    }
    a +=
      logo(100, 40, 220) +
      ct(s.type, 148, 8, ink, { spacing: 1.8 }) +
      ct('Good taste.', 180, 35, ink, { serif: true }) +
      ct('Naturally.', 218, 35, ink, { serif: true }) +
      ct('Scan to view the menu & order', 270, 10, ink) +
      q(113, 299, 194) +
      ct(s.name, 515, 23, ink, { serif: true, width: 280 }) +
      ct(footer, 555, 7, ink, { spacing: 1.5 });
  }
  if (d.n === 23) {
    const ink = '#51473c',
      g = '#a79b89';
    a =
      r(0, 0, 420, 594, '#e8e1d5') +
      r(20, 20, 380, 554, '#faf7ef') +
      logo(96, 39, 228) +
      line(39, 139, 381, 139, g, 0.6) +
      ct(s.type, 158, 8, ink, { spacing: 1.9 }) +
      ct('Timeless hospitality.', 187, 30, ink, { serif: true }) +
      ct('A menu made for you.', 223, 12, ink, { serif: true });
    for (const x of [43, 354])
      a +=
        r(x - 6, 268, 35, 5, ink) +
        r(x - 3, 276, 29, 4, 'none', 0, g, 0.7) +
        r(x + 2, 283, 19, 226, 'none', 0, g, 0.6) +
        line(x + 8, 285, x + 8, 508, g, 0.5) +
        line(x + 15, 285, x + 15, 508, g, 0.5) +
        r(x - 3, 512, 29, 4, 'none', 0, g, 0.7) +
        r(x - 6, 519, 35, 5, ink);
    a +=
      q(114, 292, 192) +
      ct('Scan to view the menu & order', 501, 9, ink) +
      line(40, 536, 380, 536, g, 0.6) +
      ct(s.name.toUpperCase(), 548, 10, ink, { spacing: 2 });
  }
  if (d.n === 24) {
    const ink = '#1b1b19',
      g = '#bda36b';
    a =
      r(0, 0, 420, 594, ink) +
      logo(36, 34, 228, true) +
      t(s.type, 37, 143, 8, '#d9c899', { spacing: 2, width: 300 }) +
      t('Exceptionally', 35, 175, 37, '#f8f7f2', { serif: true }) +
      t('yours.', 35, 215, 42, '#f8f7f2', { serif: true }) +
      r(0, 299, 420, 295, '#f8f7f2') +
      r(351, 0, 3, 261, g) +
      r(95, 280, 230, 223, '#f8f7f2') +
      q(111, 288, 198) +
      ct('Scan to view the menu & order', 515, 10, ink) +
      line(36, 546, 384, 546, g, 0.8) +
      t(s.name, 36, 559, 14, ink, { width: 170 }) +
      t(brand.name.toUpperCase(), 384, 564, 7, ink, { right: true, spacing: 1.3, width: 170 });
  }
  if (d.n === 25) {
    const ink = '#514b40',
      g = '#a69a87';
    a =
      r(0, 0, 420, 594, '#ded6c8') +
      logo(100, 31, 220) +
      p('M37 564V280A173 155 0 0 1 383 280V564Z', 'none', 0, '#fbf8f0') +
      p('M46 555V280A164 146 0 0 1 374 280V555Z', g, 0.5) +
      ct(s.type, 172, 8, ink, { spacing: 2, width: 220 }) +
      ct('Make yourself', 202, 31, ink, { serif: true }) +
      ct('at home.', 236, 31, ink, { serif: true }) +
      q(114, 294, 192) +
      ct('Scan to explore the menu', 501, 10, ink) +
      ct(s.name, 524, 21, ink, { serif: true, width: 316 }) +
      ct(footer, 578, 7, ink, { spacing: 1.7 });
  }

  if (!qrBounds) throw new Error('A print design must contain exactly one QR code');
  const size = getQrArtworkSize(design);
  return {
    ...size,
    texts,
    qr: qrBounds,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}" role="img"><title>${xml(brand.name)} — ${xml(card.outletName)} — ${xml(card.label)}</title>${a}</svg>`,
  };
}
