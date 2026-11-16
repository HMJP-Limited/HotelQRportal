import { readFileSync } from 'node:fs';
import { BadRequestException } from '@nestjs/common';
import { outlineText, normalisePrintText } from './qr-text.js';
import { buildClassicQrArtwork, isClassicQrDesign } from './qr-classic-artwork.js';
import type { TextBounds } from './qr-text.js';
import { setImmediate } from 'node:timers/promises';
import * as fontkit from 'fontkit';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { QrCardDesignSchema, QR_IMAGE_EXPORT } from '@hotelqr/contracts';
import type { QrCardDesign, QrPlacement } from '@hotelqr/contracts';

export interface QrArtworkCard {
  label: string;
  outletName: string;
  placement: QrPlacement;
  url: string;
  type?: 'room' | 'table' | 'outlet';
}
export interface QrArtworkBrand {
  name: string;
  ternopilIdentity?: boolean;
  websiteLabel?: string;
  logoDataUri?: string;
  logoDarkDataUri?: string;
  headingFont?: 'inter' | 'cormorant_garamond';
  bodyFont?: 'inter' | 'cormorant_garamond';
}

export interface QrPrintText {
  value: string;
  role: string;
  fontSize: number;
  fontName: string;
  colour: string;
  bounds: TextBounds;
  svg: string;
}
export interface QrArtwork {
  width: number;
  height: number;
  svg: string;
  texts: QrPrintText[];
  qr: { x: number; y: number; size: number };
}
// Bundled fonts and validated raster data only; no remote fetches or uploaded SVG.
const assets = new URL('../../assets/qr/', import.meta.url);
const fonts = new Map<string, fontkit.Font>();
function localFont(name: string): fontkit.Font {
  let font = fonts.get(name);
  if (!font) {
    font = fontkit.create(readFileSync(new URL(name, assets))) as fontkit.Font;
    fonts.set(name, font);
  }
  return font;
}
const xml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const innerSvg = (value: string) => value.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const n = (value: number) => Number(value.toFixed(5));

/** Outlined text keeps SVG/PNG/PDF typography identical without external font loading. */
function templateText(
  value: string,
  x: number,
  y: number,
  size: number,
  colour: string,
  options: {
    serif?: boolean;
    centre?: boolean;
    right?: boolean;
    width?: number;
    medium?: boolean;
    spacing?: number;
    font?: 'inter' | 'cormorant_garamond';
  } = {},
) {
  const font =
    options.font === 'cormorant_garamond' || (!options.font && options.serif)
      ? localFont('cormorant-garamond-400.ttf')
      : options.medium
        ? localFont('inter-500.ttf')
        : localFont('inter-400.ttf');
  const safe = Array.from(value)
    .map((character) =>
      character.codePointAt(0)! < 32 || character.codePointAt(0) === 127 ? ' ' : character,
    )
    .slice(0, 100)
    .join('');
  const run = font.layout(safe);
  const spacing = ((options.spacing ?? 0) * font.unitsPerEm) / size;
  const units =
    run.positions.reduce((sum, position) => sum + position.xAdvance, 0) +
    spacing * Math.max(0, run.glyphs.length - 1);
  const scale = Math.min(size / font.unitsPerEm, (options.width ?? 360) / Math.max(1, units));
  const start = options.centre ? x - (units * scale) / 2 : options.right ? x - units * scale : x;
  let pen = 0;
  const paths = run.glyphs.map((glyph, i) => {
    const position = run.positions[i]!;
    const path = `<path transform="translate(${n(pen + position.xOffset)} ${n(position.yOffset)})" d="${glyph.path.toSVG()}"/>`;
    pen += position.xAdvance;
    if (spacing) pen += spacing;
    return path;
  });
  return `<g fill="${colour}" transform="translate(${n(start)} ${n(y + size * 0.83)}) scale(${n(scale)} ${n(-scale)})">${paths.join('')}</g>`;
}

function logo(brand: QrArtworkBrand, dark: boolean, x = 94, y = 27, width = 232, height = 80) {
  const image = dark ? (brand.logoDarkDataUri ?? brand.logoDataUri) : brand.logoDataUri;
  if (image && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    const backing =
      dark && !brand.logoDarkDataUri
        ? `<rect x="${x - 5}" y="${y - 5}" width="${width + 10}" height="${height + 10}" rx="6" fill="#ffffff"/>`
        : '';
    return `${backing}<image data-brand-logo="${dark && brand.logoDarkDataUri ? 'light' : 'primary'}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" href="${image}"/>`;
  }
  return templateText(brand.name, x + width / 2, y + 15, 24, dark ? '#f3efe6' : '#0b342f', {
    centre: true,
    serif: true,
    width,
    font: brand.headingFont,
  });
}

const outlinedText = templateText;

export async function buildQrArtwork(
  card: QrArtworkCard,
  brand: QrArtworkBrand,
  design: QrCardDesign = 'signature_evergreen',
  preview = false,
): Promise<QrArtwork> {
  QrCardDesignSchema.parse(design);
  if (isClassicQrDesign(design)) return buildClassicQrArtwork(card, brand, design, logo);
  const texts: QrPrintText[] = [];
  let qrBounds: QrArtwork['qr'] | undefined;
  const text: typeof outlinedText = (value, x, y, size, colour, options = {}) => {
    const resolved = { ...options, font: options.serif ? brand.headingFont : brand.bodyFont };
    const measured = outlineText(value, x, y, size, colour, resolved);
    if (measured.missingGlyphs || measured.fontSize < Math.min(size, 8) * 0.5)
      throw new BadRequestException(
        'A QR label cannot be printed clearly. Shorten it or use supported characters.',
      );
    const svg = outlinedText(value, x, y, size, colour, resolved);
    texts.push({
      value: normalisePrintText(value),
      role:
        value === action
          ? 'instruction'
          : value === footer
            ? 'footer'
            : value === eyebrow
              ? 'outlet'
              : value === card.label.toUpperCase()
                ? 'location'
                : 'text',
      fontSize: measured.fontSize,
      fontName: measured.fontName,
      colour,
      bounds: measured.bounds,
      svg,
    });
    return svg;
  };
  const room = card.type === 'room' || (!card.type && card.label.startsWith('Room '));
  const eyebrow =
    card.type === 'outlet'
      ? card.outletName
      : room
        ? 'IN-ROOM DINING'
        : card.outletName.toUpperCase();
  const qr = await QRCode.toString(card.url, {
    type: 'svg',
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#102c29', light: '#ffffff' },
  });
  const qrViewBox = qr.match(/viewBox="([\d .]+)"/)?.[1];
  if (!qrViewBox) throw new Error('QR artwork has no viewBox');
  const qrAt = (x: number, y: number, size: number) => {
    if (qrBounds) throw new Error('A print design must contain exactly one QR code');
    qrBounds = { x, y, size };
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${qrViewBox}">${innerSvg(qr)}</svg>`;
  };
  const centre = (value: string, y: number, size: number, colour: string, serif = false) =>
    text(value, 210, y, size, colour, { centre: true, serif, width: 354 });
  const footer = preview ? 'DESIGN PREVIEW — SAMPLE LOCATION' : (brand.websiteLabel ?? brand.name);
  const context = room
    ? 'Delivered to your room'
    : card.type === 'outlet'
      ? 'Explore the menu at your leisure'
      : 'Enjoy dining at your table';
  const action = 'Scan to view the menu & order';
  let content: string;
  if (design === 'signature_evergreen') {
    content = `<rect width="420" height="592" fill="#0b342f"/><rect x="15" y="15" width="390" height="562" fill="none" stroke="#b99255"/>${logo(brand, true)}
      ${centre(eyebrow, 122, 10, '#dbbb84')}${centre(room ? 'A little indulgence,' : 'Good company.', 148, 40, '#f3efe6', true)}${centre(room ? 'just a scan away.' : 'Something delicious.', 189, 40, '#f3efe6', true)}
      ${centre(action, 231, 10, '#f3efe6')}${qrAt(103, 263, 214)}${centre(card.label.toUpperCase(), 492, 12, '#dbbb84')}${centre(context, 517, 9, '#f3efe6')}
      <path d="M126 546H294" stroke="#b99255" opacity=".4"/>${centre(footer, 555, 9, '#c5d0c5')}`;
  } else if (design === 'ivory_editorial') {
    content = `<rect width="420" height="592" fill="#f3efe6"/>${logo(brand, false, 27, 26, 219)}<path d="M33 114H387" stroke="#b99255" opacity=".7"/>
      ${text(eyebrow, 33, 130, 10, '#52605c', { width: 350 })}${text(room ? 'Make yourself' : 'Take your time.', 31, 161, 49, '#0b342f', { serif: true, width: 360 })}${text(room ? 'at home.' : 'Find your favourite.', 31, 210, 49, '#0b342f', { serif: true, width: 360 })}
      ${text(action, 33, 275, 10, '#0b342f')}${qrAt(24, 311, 222)}<path d="M252 319V519" stroke="#c5c8bc"/>
      ${text(card.label.toUpperCase(), 263, 338, 12, '#0b342f', { width: 130 })}${text(room ? 'Delivered to' : 'Dining at', 263, 385, 10, '#0b342f', { width: 130 })}${text(room ? 'your room' : 'your table', 263, 403, 10, '#0b342f', { width: 130 })}${text(footer, 33, 558, 9, '#52605c', { width: 354 })}`;
  } else if (design === 'midnight_brass') {
    content = `<rect width="420" height="592" fill="#101f1d"/><path d="M43 534V283A167 167 0 0 1 377 283V534Z" fill="none" stroke="#8f774c"/><path d="M50 527V283A160 160 0 0 1 370 283V527Z" fill="none" stroke="#8f774c" opacity=".38"/>
      ${logo(brand, true, 94, 24)}${centre(eyebrow, 128, 10, '#d9b778')}${centre('Your stay.', 156, 37, '#f4eee1', true)}${centre('Beautifully served.', 194, 37, '#f4eee1', true)}${centre(action, 239, 10, '#f4eee1')}${qrAt(109, 279, 202)}
      <rect x="80" y="495" width="260" height="42" fill="#101f1d"/>${centre(card.label.toUpperCase(), 500, 12, '#e0c593')}${centre(context, 524, 9, '#cbd1c8')}${centre(footer, 559, 9, '#cbd1c8')}`;
  } else if (design === 'sage_retreat') {
    content = `<rect width="420" height="592" fill="#e8eee2"/><ellipse cx="210" cy="637" rx="270" ry="125" fill="#d9e3d0"/><g transform="translate(286 102)" fill="none" stroke="#7f9b79" stroke-width="1.2" opacity=".45"><path d="M145 218C60 148 90 69 42 3M112 177C67 171 46 145 48 111C77 117 104 138 112 177ZM99 139C136 120 144 92 133 67C104 82 94 108 99 139ZM82 96C46 95 22 78 18 45C48 48 75 65 82 96ZM66 55C88 41 94 18 82 2C64 14 59 34 66 55Z"/></g>
      ${logo(brand, false, 28, 25, 222)}${text(eyebrow, 32, 133, 10, '#4e6d58', { width: 350 })}${text(room ? 'Slow down.' : 'Sit back.', 31, 164, 47, '#163d32', { serif: true, width: 360 })}${text(room ? "We'll bring it to you." : 'Find something lovely.', 31, 211, 47, '#163d32', { serif: true, width: 360 })}
      ${text(action, 33, 271, 10, '#163d32')}${qrAt(109, 309, 202)}${centre(card.label.toUpperCase(), 527, 11, '#163d32')}${centre(footer, 560, 9, '#163d32')}`;
  } else if (design === 'poolside_azure') {
    content = `<rect width="420" height="592" fill="#f4f2e9"/><path d="M0 0H420V221C315 269 148 188 0 237Z" fill="#0a4854"/>${logo(brand, true, 94, 22)}${centre(eyebrow, 114, 10, '#c0dbdc')}${centre('A taste of', 140, 39, '#fff9e9', true)}${centre('the good life.', 179, 39, '#fff9e9', true)}
      ${centre(action, 250, 10, '#0a4854')}${qrAt(106, 280, 208)}${centre(card.label.toUpperCase(), 507, 12, '#0a4854')}${centre(context, 532, 9, '#0a4854')}${centre(footer, 563, 9, '#385f65')}`;
  } else if (design === 'champagne_deco') {
    content = `<rect width="420" height="592" fill="#f1e6d0"/><rect x="18" y="18" width="384" height="556" fill="none" stroke="#b48b45"/><path d="M18 81H30V42H42V30H81V18M339 18V30H378V42H390V81H402M18 511H30V550H42V562H81V574M339 574V562H378V550H390V511H402M46 116H163M257 116H374M196 116L210 108L224 116L210 124Z" fill="none" stroke="#b48b45"/>
      ${logo(brand, false, 94, 25)}${centre(eyebrow, 129, 10, '#6c5835')}${centre(room ? 'A stay to savour.' : 'A moment to savour.', 160, 44, '#193b30', true)}${centre('Just a scan away.', 205, 44, '#193b30', true)}
      ${centre(action, 259, 10, '#193b30')}${qrAt(104, 289, 212)}${centre(card.label.toUpperCase(), 519, 12, '#193b30')}${centre(context, 541, 9, '#193b30')}${centre(footer, 559, 9, '#675b45')}`;
  } else if (design === 'terracotta_courtyard') {
    content = `<rect width="420" height="592" fill="#f4e7d8"/><rect y="118" width="420" height="145" fill="#87442f"/><circle cx="412.5" cy="250.5" r="72.5" fill="none" stroke="#e6bd95" opacity=".4"/>
      ${logo(brand, false, 94, 22)}${centre(eyebrow, 135, 10, '#f4e7d8')}${centre(room ? 'Settle in.' : 'Good food.', 159, 40, '#fff7e9', true)}${centre(room ? 'Savour the moment.' : 'Great moments.', 199, 40, '#fff7e9', true)}
      ${centre(action, 279, 10, '#5a2e20')}<rect x="102" y="301" width="216" height="216" fill="#fffaf2"/>${qrAt(110, 309, 200)}${centre(card.label.toUpperCase(), 528, 12, '#5a2e20')}${centre(context, 550, 9, '#5a2e20')}${centre(footer, 568, 9, '#694f40')}`;
  } else if (design === 'gallery_minimal') {
    const kind = room ? 'ROOM' : card.type === 'outlet' ? 'OUTLET' : 'TABLE';
    const number = card.label.replace(/^(Room|Table)\s+/i, '');
    content = `<rect width="420" height="592" fill="#faf9f4"/>${logo(brand, false, 29, 22, 224)}<path d="M30 119H390" stroke="#18211d" stroke-width="2"/>
      ${text(eyebrow, 31, 139, 9, '#18211d', { width: 354 })}${text(room ? 'A better stay.' : 'Find your favourite.', 29, 169, 33, '#18211d', { medium: true, width: 369 })}${text('One simple scan.', 29, 205, 33, '#18211d', { medium: true, width: 369 })}
      ${text(action, 31, 257, 10, '#18211d')}${qrAt(21, 289, 241)}<path d="M287 315V520" stroke="#909991"/>${text(kind, 301, 315, 10, '#18211d', { width: 94 })}${text(number, 301, 335, card.type === 'outlet' ? 24 : 43, '#18211d', { medium: true, width: 94 })}
      ${text(room ? 'Delivered to' : card.type === 'outlet' ? 'Explore the' : 'Dining at', 301, 403, 10, '#18211d', { width: 94 })}${text(room ? 'your room' : card.type === 'outlet' ? 'menu' : 'your table', 301, 420, 10, '#18211d', { width: 94 })}<path d="M31 544H389" stroke="#bec5be"/>${text(footer, 31, 559, 9, '#4e5d55', { width: 354 })}`;
  } else if (design === 'burgundy_reserve') {
    content = `<rect width="420" height="592" fill="#492536"/><circle cx="-75" cy="225" r="170" fill="#67364b" opacity=".45"/><circle cx="495" cy="367" r="160" fill="#67364b" opacity=".4"/><path d="M28 28H100M28 28V100M320 28H392V100M28 492V564H100M320 564H392V492M210 114L215 120L210 126L205 120ZM82 313V278H117M303 278H338V313M82 481V516H117M303 516H338V481" fill="none" stroke="#bb995f"/>
      ${logo(brand, true)}${centre(eyebrow, 126, 10, '#d9bd88')}${centre('Good taste.', 155, 44, '#f5eadc', true)}${centre('At your leisure.', 200, 44, '#f5eadc', true)}${centre(action, 258, 10, '#f5eadc')}${qrAt(106, 290, 208)}
      ${centre(card.label.toUpperCase(), 524, 12, '#e4c796')}${centre(context, 548, 9, '#efe1d2')}${centre(footer, 568, 9, '#dcc8bd')}`;
  } else if (design === 'asaba_mosaic') {
    content = `<rect width="420" height="592" fill="#f4efe1"/><svg x="354" width="66" height="592" viewBox="0 0 66 592"><defs><pattern id="asaba-weave" width="66" height="66" patternUnits="userSpaceOnUse"><rect width="66" height="66" fill="#0b342f"/><path d="M33 2L64 33L33 64L2 33Z" fill="none" stroke="#b99255" stroke-width="5"/><path d="M33 16L50 33L33 50L16 33Z" fill="#f4efe1"/><path d="M33 25L41 33L33 41L25 33Z" fill="#965a3e"/><path d="M0 0L12 0L0 12ZM66 0V12L54 0ZM0 66V54L12 66ZM66 66H54L66 54Z" fill="#b99255"/></pattern></defs><rect width="66" height="592" fill="url(#asaba-weave)"/></svg>
      ${logo(brand, false, 25, 24, 245)}${text(eyebrow, 30, 139, 9, '#0b342f', { width: 300 })}${text('Here for', 28, 167, 45, '#0b342f', { serif: true, width: 307 })}${text('your moments.', 28, 213, 45, '#0b342f', { serif: true, width: 307 })}${text(action, 31, 270, 10, '#0b342f', { width: 300 })}${qrAt(58, 300, 214)}
      ${text(card.label.toUpperCase(), 31, 526, 12, '#0b342f', { width: 295 })}${text(context, 31, 548, 9, '#0b342f', { width: 295 })}${text(footer, 31, 568, 9, '#52604d', { width: 295 })}`;
  } else if (design === 'cobalt_atelier') {
    const kind = room ? 'ROOM' : card.type === 'outlet' ? 'OUTLET' : 'TABLE';
    const number = card.label.replace(/^(Room|Table)\s+/i, '');
    content = `<rect width="420" height="592" fill="#294ce9"/><g fill="none" stroke="#d7e581" opacity=".65"><circle cx="402.5" cy="214.5" r="122.5"/><circle cx="402.5" cy="214.5" r="100.5"/></g>${logo(brand, true, 30, 25, 248, 82)}
      ${text(eyebrow, 32, 127, 9, '#e0e8ff', { medium: true, spacing: 1.9, width: 356 })}${text(room ? 'Your stay.' : 'Your table.', 30, 159, 52, '#fffdf4', { medium: true, spacing: -2.9, width: 362 })}${text(room ? 'Your way.' : 'Your taste.', 30, 212.04, 52, '#fffdf4', { medium: true, spacing: -2.9, width: 362 })}
      ${text(action, 32, 277, 10, '#fffdf4')}${qrAt(164, 322, 224)}${text(kind, 32, 329, 10, '#e8efb1', { spacing: 1.6, width: 103 })}${text(number, 32, 351, card.type === 'outlet' ? 23 : 42, '#e8efb1', { medium: true, spacing: -2.3, width: 103 })}
      ${text(room ? 'Delivered to' : card.type === 'outlet' ? 'Explore the' : 'Dining at', 32, 418, 10, '#fffdf4', { width: 103 })}${text(room ? 'your room' : card.type === 'outlet' ? 'menu' : 'your table', 32, 434, 10, '#fffdf4', { width: 103 })}<rect x="32" y="508" width="86" height="5" fill="#dfed8b"/>${text(footer, 32, 559, 9, '#e0e8ff', { width: 356 })}`;
  } else if (design === 'dew_afterglow') {
    content = `<defs><linearGradient id="afterglow-base" x1="0" y1="0" x2="1" y2="1"><stop offset=".25" stop-color="#101b34"/><stop offset=".75" stop-color="#152b3b"/></linearGradient><radialGradient id="afterglow-teal" cx="0" cy="1" r="1.15"><stop stop-color="#12756c" stop-opacity=".67"/><stop offset=".56" stop-color="#12756c" stop-opacity="0"/></radialGradient><radialGradient id="afterglow-lavender" cx="1" cy="0" r="1.15"><stop stop-color="#58688c" stop-opacity=".6"/><stop offset=".52" stop-color="#58688c" stop-opacity="0"/></radialGradient></defs><rect width="420" height="592" fill="url(#afterglow-base)"/><rect width="420" height="592" fill="url(#afterglow-teal)"/><rect width="420" height="592" fill="url(#afterglow-lavender)"/><g fill="none" stroke="#cbd7f4"><circle cx="445" cy="274" r="165" opacity=".24"/><circle cx="445" cy="274" r="143" opacity=".19"/></g>
      ${logo(brand, true, 91, 24, 238, 82)}${text(eyebrow, 210, 125, 9, '#c9def1', { centre: true, medium: true, spacing: 2, width: 356 })}<rect x="184" y="140" width="52" height="2" fill="#9cdad5"/>
      ${text('Service,', 210, 163, 36, '#f3f4ff', { centre: true, medium: true, spacing: -1.5, width: 370 })}${text('beautifully simple.', 210, 203.68, 36, '#f3f4ff', { centre: true, medium: true, spacing: -1.5, width: 370 })}${centre(action, 260, 10, '#e6edf9')}<rect x="83" y="292" width="254" height="254" rx="22" fill="#d7e8f5" opacity=".1"/>${qrAt(93, 302, 234)}
      ${text(card.label.toUpperCase(), 210, 549, 12, '#e1f2ee', { centre: true, medium: true, spacing: 1.7, width: 356 })}${centre(footer, 571, 9, '#cfdfec')}`;
  } else if (design === 'rose_quartz') {
    content = `<rect width="420" height="592" fill="#f6e8e3"/><rect width="420" height="121" fill="#842c43"/><g fill="none" stroke="#b36273" opacity=".32"><circle cx="405" cy="201" r="55"/><circle cx="405" cy="201" r="41"/></g>${logo(brand, true, 94, 21, 232, 82)}
      ${text(eyebrow, 31, 141, 9, '#842c43', { medium: true, spacing: 1.9, width: 356 })}${text(room ? 'Stay in.' : 'Good food.', 30, 169, 38, '#842c43', { medium: true, spacing: -1.9, width: 362 })}${text(room ? 'Dine beautifully.' : 'Lovely moments.', 30, 210.04, 38, '#842c43', { medium: true, spacing: -1.9, width: 362 })}${text(action, 31, 265, 10, '#842c43')}
      <path d="M130 293H290Q330 293 330 333V515Q330 531 314 531H106Q90 531 90 515V333Q90 293 130 293Z" fill="#fff8f2"/>${qrAt(106, 311, 208)}${text(card.label.toUpperCase(), 210, 543, 12, '#842c43', { centre: true, medium: true, spacing: 1.7, width: 356 })}${centre(footer, 565, 9, '#704c54')}`;
  } else if (design === 'monochrome_studio') {
    const kind = room ? 'ROOM' : card.type === 'outlet' ? 'OUTLET' : 'TABLE';
    const number = card.label.replace(/^(Room|Table)\s+/i, '');
    content = `<rect width="420" height="592" fill="#181c1a"/><rect width="420" height="112" fill="#f7f6f0"/><rect x="351" y="32" width="42" height="42" fill="#dae984"/>${logo(brand, false, 25, 19, 242, 82)}
      ${text(eyebrow, 31, 131, 9, '#dce987', { medium: true, spacing: 1.9, width: 356 })}${text('SCAN.', 29, 155, 45, '#f7f6f0', { medium: true, spacing: -1.8 })}${text('ORDER.', 29, 200.45, 45, '#f7f6f0', { medium: true, spacing: -1.8 })}${text('ENJOY.', 29, 245.9, 45, '#f7f6f0', { medium: true, spacing: -1.8 })}${text(action, 396, 286, 9, '#e3ead8', { right: true, width: 167 })}
      <rect y="313" width="420" height="279" fill="#f7f6f0"/>${qrAt(21, 328, 231)}<path d="M279 356V536" stroke="#a9b1a9"/>${text(kind, 292, 356, 10, '#181c1a', { spacing: 1.6, width: 106 })}${text(number, 292, 377, card.type === 'outlet' ? 23 : 43, '#181c1a', { medium: true, spacing: -2.5, width: 106 })}
      ${text(room ? 'Delivered to' : card.type === 'outlet' ? 'Explore the' : 'Dining at', 292, 449, 9, '#181c1a', { width: 106 })}${text(room ? 'your room' : card.type === 'outlet' ? 'menu' : 'your table', 292, 463.4, 9, '#181c1a', { width: 106 })}${text(footer, 31, 567, 9, '#35443a', { width: 358 })}`;
  } else if (design === 'palm_pavilion') {
    content = `<rect width="420" height="592" fill="#dfefe5"/><rect y="407" width="420" height="185" fill="#163e35"/><circle cx="381" cy="32" r="79" fill="#edb28a"/><svg x="299" y="119" width="131" height="160" viewBox="0 0 131 160" fill="none" stroke="#55957d" stroke-width="1.4" opacity=".5"><path d="M110 159C87 105 74 55 47 20M47 20C24 2 5 5 2 25C21 22 36 21 47 20ZM47 20C24 29 15 42 17 65C33 50 43 36 47 20ZM47 20C39 47 44 67 59 83C62 59 58 37 47 20ZM47 20C64 27 85 29 108 21C89 9 67 9 47 20ZM47 20C64 40 85 49 110 44C93 26 70 19 47 20ZM47 20C51 49 67 67 91 76C84 48 69 29 47 20Z"/></svg>${logo(brand, false, 28, 24, 239, 82)}
      ${text(eyebrow, 32, 137, 9, '#365d50', { medium: true, spacing: 1.9, width: 356 })}${text('Slow moments.', 30, 166, 45, '#163e35', { serif: true, spacing: -1, width: 362 })}${text('Lovely flavours.', 30, 211.9, 45, '#163e35', { serif: true, spacing: -1, width: 362 })}${text(action, 32, 269, 10, '#163e35')}
      <rect x="85" y="300" width="250" height="250" fill="#fffdf6"/>${qrAt(94, 309, 232)}${text(card.label.toUpperCase(), 210, 561, 11, '#f2f3e4', { centre: true, medium: true, spacing: 1.7, width: 356 })}${text(footer, 32, 572, 8, '#f2f3e4', { width: 240 })}<rect x="300" y="573" width="86" height="3" fill="#edb28a"/>`;
  } else {
    const unsupported: never = design;
    throw new Error(`Unsupported QR design: ${unsupported}`);
  }
  if (!qrBounds) throw new Error('A print design must contain exactly one QR code');
  return {
    width: 420,
    height: 592,
    texts,
    qr: qrBounds,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592" viewBox="0 0 420 592" role="img"><title>${xml(brand.name)} — ${xml(card.outletName)} — ${xml(card.label)}</title>${content}</svg>`,
  };
}

/** Preview, PNG/JPEG and PDF exports share the approved design composition. */
export async function buildQrSvg(
  card: QrArtworkCard,
  brand: QrArtworkBrand,
  design: QrCardDesign = 'signature_evergreen',
  preview = false,
) {
  return (await buildQrArtwork(card, brand, design, preview)).svg;
}

export async function rasterizeQrSvg(svg: string, width = 1680): Promise<Buffer> {
  await setImmediate();
  return Buffer.from(
    new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false } })
      .render()
      .asPng(),
  );
}

/** Render the vector source directly at export resolution, without enlarging a small PNG. */
export async function renderQrImage(svg: string, format: 'png' | 'jpeg'): Promise<Buffer> {
  const metadata = await sharp(Buffer.from(svg)).metadata();
  if (!metadata.width || !metadata.height) throw new Error('QR artwork has no dimensions');
  const exportHeight = Math.round((QR_IMAGE_EXPORT.width * metadata.height) / metadata.width);
  const image = sharp(Buffer.from(svg), {
    density: Math.ceil((QR_IMAGE_EXPORT.width / 420) * 72),
    limitInputPixels: 40_000_000,
  })
    .resize(QR_IMAGE_EXPORT.width, exportHeight, { fit: 'fill' })
    .flatten({ background: '#ffffff' })
    .withMetadata({ density: QR_IMAGE_EXPORT.dpi });
  return format === 'jpeg'
    ? image.jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).toBuffer()
    : image.png({ compressionLevel: 6 }).toBuffer();
}

export function artworkBrand(property: { name: string; branding: unknown }): QrArtworkBrand {
  const metadata = (
    property.branding as { hotelProfile?: { shortName?: string; websiteUrl?: string } } | null
  )?.hotelProfile;
  const ternopilIdentity =
    metadata?.shortName === 'Ternopil Dew' && metadata.websiteUrl === 'https://www.ternopildew.com';
  return {
    name: property.name,
    ternopilIdentity,
    websiteLabel: ternopilIdentity ? 'ternopildew.com · Asaba' : property.name,
  };
}
