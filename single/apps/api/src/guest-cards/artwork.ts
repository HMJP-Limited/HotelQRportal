import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { GUEST_CARD_DESIGNS, type GuestCard } from '@hotelqr/contracts';

const width = 420,
  height = 594;
const fontFiles = {
  heading: 'cormorant-garamond-500.ttf',
  body: 'inter-400.ttf',
  strong: 'inter-500.ttf',
} as const;
type Face = keyof typeof fontFiles;
const fonts = new Map<Face, fontkit.Font>();
function font(face: Face) {
  let selected = fonts.get(face);
  if (!selected) {
    selected = fontkit.create(
      readFileSync(new URL('../../assets/guest-information/' + fontFiles[face], import.meta.url)),
    ) as fontkit.Font;
    fonts.set(face, selected);
  }
  return selected;
}
function advance(text: string, size: number, face: Face) {
  const f = font(face);
  return (f.layout(text).positions.reduce((n, p) => n + p.xAdvance, 0) * size) / f.unitsPerEm;
}
function lines(value: string, max: number, size: number, face: Face) {
  const rows: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/u).filter(Boolean)) {
    const candidate = line ? line + ' ' + word : word;
    if (advance(candidate, size, face) <= max) {
      line = candidate;
      continue;
    }
    if (line) rows.push(line);
    line = '';
    for (const c of word) {
      if (line && advance(line + c, size, face) > max) {
        rows.push(line);
        line = '';
      }
      line += c;
    }
  }
  if (line) rows.push(line);
  return rows;
}
// Embed glyph outlines so that the preview and exports use the same typefaces on every device.
function ink(
  value: string,
  x: number,
  y: number,
  size: number,
  face: Face,
  fill: string,
  right = false,
) {
  const f = font(face),
    run = f.layout(value),
    scale = size / f.unitsPerEm;
  let pen = 0;
  const paths = run.glyphs.map((g, i) => {
    const pos = run.positions[i]!;
    const path =
      '<path transform="translate(' +
      (pen + pos.xOffset) +
      ' ' +
      pos.yOffset +
      ')" d="' +
      g.path.toSVG() +
      '"/>';
    pen += pos.xAdvance;
    return path;
  });
  return (
    '<g fill="' +
    fill +
    '" transform="translate(' +
    (right ? x - pen * scale : x) +
    ' ' +
    y +
    ') scale(' +
    scale +
    ' ' +
    -scale +
    ')">' +
    paths.join('') +
    '</g>'
  );
}
function ornaments(style: string, colour: string) {
  const motifs: Record<string, string> = {
    double: '<path d="M5 89V6H115M11 83V12H110"/>',
    ledger: '<path d="M5 15H115M5 22H90M5 29H74M5 87H115"/>',
    arch: '<path d="M10 90V57a50 50 0 0 1 100 0v33M18 90V57a42 42 0 0 1 84 0v33"/>',
    leaves:
      '<path d="M8 92Q64 69 102 3M43 69Q18 63 23 43Q47 44 43 69ZM62 50Q47 32 52 22Q71 29 62 50ZM76 32Q97 37 108 20Q89 15 76 32Z"/>',
    waves: '<path d="M0 25Q30 5 60 25T120 25M0 40Q30 20 60 40T120 40M0 55Q30 35 60 55T120 55"/>',
    steps: '<path d="M5 86V20H28V10H101M15 86V30H38V20H105M25 86V40H48V30H110"/>',
    corners: '<path stroke-width="4" d="M7 56V10H66M58 84H108V40"/>',
    diamonds:
      '<path d="m60 5 50 40-50 40L10 45ZM60 17l35 28-35 28-35-28ZM60 29l20 16-20 16-20-16Z"/>',
    petals:
      '<g transform="translate(60 45)"><ellipse rx="47" ry="15"/><ellipse rx="47" ry="15" transform="rotate(60)"/><ellipse rx="47" ry="15" transform="rotate(120)"/></g>',
    crest:
      '<path d="M21 15Q42 18 60 5Q79 18 99 15V43Q94 68 60 86Q28 68 21 43ZM31 26Q47 27 60 18Q77 28 89 26V43Q82 62 60 74Q37 60 31 43Z"/>',
    ribbon: '<path stroke-width="6" d="M17 0V83l18-14 18 14V0"/><path d="M62 7H114M62 14H100"/>',
    rays: '<path d="M60 89L5 24M60 89L23 10M60 89L43 4M60 89V0M60 89L77 4M60 89L97 10M60 89L115 24"/>',
    columns:
      '<path d="M5 14H114M8 21H111M8 80H111M5 87H114M17 23V78M23 23V78M53 23V78M59 23V78M90 23V78M96 23V78"/>',
  };
  return (
    '<g transform="translate(296 7)" fill="none" stroke="' +
    colour +
    '" stroke-width="1.45" opacity=".48">' +
    motifs[style] +
    '</g>'
  );
}

function frame(style: string, colour: string) {
  const edges: Record<string, string> = {
    double:
      '<rect x="7" y="7" width="406" height="580"/><rect x="11" y="11" width="398" height="572"/>',
    arch: '<path d="M10 82V559Q10 581 32 581H388Q410 581 410 559V82"/>',
    ledger: '<path d="M13 68V583M17 68V583"/>',
    leaves: '<path d="M9 85V575q24 0 25 10M411 85V575q-24 0-25 10"/>',
    waves: '<path d="M0 584Q48 575 96 584T192 584T288 584T384 584T480 584"/>',
    steps: '<path d="M7 72V572H15V581H24V587H396V581H405V572H413V72"/>',
    corners: '<path stroke-width="2" d="M10 520V582H75M345 582H410V520"/>',
    diamonds: '<path d="M9 85V579H411V85"/><path fill="currentColor" d="m210 575 6 4-6 4-6-4Z"/>',
    petals: '<path d="M10 73V555Q10 581 36 581H384Q410 581 410 555V73"/>',
    crest:
      '<rect x="7" y="7" width="406" height="580"/><rect x="12" y="12" width="396" height="570"/>',
    ribbon: '<path stroke-width="4" d="M9 65V581"/><path d="M15 65V581H408"/>',
    rays: '<path d="M8 80V570L25 586H395L412 570V80M13 80V567L28 581H392L407 567V80"/>',
    columns: '<path d="M8 75V581M14 75V581M20 75V581M400 75V581M406 75V581M412 75V581"/>',
  };
  return (
    '<g fill="none" stroke="' +
    colour +
    '" color="' +
    colour +
    '" opacity=".65">' +
    edges[style] +
    '</g>'
  );
}
export function guestCardPages(card: GuestCard, hotel: string, logo?: string) {
  const [, dark, accent, style] = GUEST_CARD_DESIGNS[card.design];
  const l = 30,
    r = 390,
    inkColor = '#202b29';
  const face: Face = [
    'gallery_minimal',
    'cobalt_atelier',
    'monochrome_studio',
    'onyx_atelier',
  ].includes(card.design)
    ? 'strong'
    : 'heading';
  const titleSize = face === 'heading' ? 31 : 25;
  const title = lines(card.title, 350, titleSize, face);
  const brand = lines(hotel, 350, 10, 'strong');
  const startTitle = 22 + brand.length * 13 + 17;
  const headHeight = startTitle + (title.length - 1) * (titleSize + 2) + 16;
  const header =
    '<rect width="420" height="594" fill="#fffdf8"/>' +
    frame(style, accent) +
    '<rect width="420" height="' +
    headHeight +
    '" fill="' +
    dark +
    '"/>' +
    '<defs><clipPath id="masthead"><rect width="420" height="' +
    headHeight +
    '"/></clipPath></defs><g clip-path="url(#masthead)">' +
    ornaments(style, accent) +
    '</g>' +
    brand.map((s, i) => ink(s, l, 23 + i * 13, 10, 'strong', '#fffdf8')).join('') +
    title
      .map((s, i) => ink(s, l, startTitle + i * (titleSize + 2), titleSize, face, '#ffffff'))
      .join('') +
    '<path d="M0 ' +
    headHeight +
    'H420" stroke="' +
    accent +
    '" stroke-width="3"/>';
  const content: string[] = [''];
  let y = headHeight + 24;
  function put(value: string) {
    content[content.length - 1] += value;
  }
  function page() {
    content.push('');
    y = headHeight + 24;
  }
  function section(heading: string) {
    for (const s of lines(heading, r - l, 15, 'strong')) {
      put(ink(s, l, y + 13, 15, 'strong', dark));
      y += 19;
    }
    y += 5;
  }
  function rows(heading: string, entries: { left: string; right: string }[], notice: boolean) {
    let needsHeading = true;
    const headingHeight = lines(heading, r - l, 15, 'strong').length * 19 + 5;
    for (const entry of entries) {
      const size = notice ? 13 : 14;
      const left = lines(entry.left, entry.right ? 201 : r - l - 6, size, 'body');
      const right = lines(entry.right, 143, size, 'strong');
      const lineCount = Math.max(left.length, right.length);
      const leading = 19,
        padding = 16;
      const block = lineCount * leading + padding;
      if (content[content.length - 1] && y + block + (needsHeading ? headingHeight : 0) > 552) {
        page();
        needsHeading = true;
      }
      if (needsHeading) {
        section(heading);
        needsHeading = false;
      }
      for (let i = 0; i < lineCount; i++) {
        if (y + leading + padding > 552) {
          page();
          section(heading);
        }
        if (left[i]) put(ink(left[i]!, l, y + 15, size, 'body', inkColor));
        if (right[i]) put(ink(right[i]!, r, y + 15, size, 'strong', dark, true));
        y += leading;
      }
      y += padding;
      put('<path d="M30 ' + (y - 5) + 'H390" stroke="#d7d8d0" stroke-width=".7"/>');
    }
    if (entries.length) y += 14;
  }
  rows(
    card.directoryHeading,
    card.contacts.map((c) => ({ left: c.label, right: c.number })),
    false,
  );
  rows(
    card.noticeHeading,
    card.notices.map((n) => ({
      left: n.text,
      right: n.fee
        ? new Intl.NumberFormat('en-NG', {
            style: 'currency',
            currency: n.fee.currency,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }).format(Number(n.fee.amount))
        : '',
    })),
    true,
  );
  return content.map(
    (body, i) =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="594" viewBox="0 0 420 594">' +
      header +
      body +
      '<path d="M30 556H390" stroke="' +
      accent +
      '"/>' +
      (logo
        ? '<image xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="' +
          logo +
          '" x="30" y="560" width="108" height="24" preserveAspectRatio="xMinYMid meet"/>'
        : '') +
      (content.length > 1
        ? ink(i + 1 + ' / ' + content.length, r, 578, 9, 'body', dark, true)
        : '') +
      '</svg>',
  );
}
const papers = { a5: [148, 210], a4: [210, 297], letter: [215.9, 279.4] } as const;
export function paperPreview(svg: string, paper: keyof typeof papers) {
  const [w, h] = papers[paper];
  const hUnits = (width * h) / w;
  const scale = Math.min(1, hUnits / height);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="' +
    hUnits +
    '" viewBox="0 0 420 ' +
    hUnits +
    '"><rect width="100%" height="100%" fill="#fffdf8"/><g transform="translate(' +
    (width - width * scale) / 2 +
    ' ' +
    (hUnits - height * scale) / 2 +
    ') scale(' +
    scale +
    ')">' +
    svg +
    '</g></svg>'
  );
}
export async function exportGuestCard(
  pages: string[],
  format: 'pdf' | 'png' | 'jpeg',
  paper: keyof typeof papers,
  index: number,
) {
  const [mmW, mmH] = papers[paper];
  const pixelW = Math.round((mmW * 300) / 25.4),
    pixelH = Math.round((mmH * 300) / 25.4);
  async function raster(svg: string) {
    const rendered = new Resvg(paperPreview(svg, paper), {
      fitTo: { mode: 'width', value: pixelW },
      font: { loadSystemFonts: false },
    })
      .render()
      .asPng();
    return sharp(rendered).resize(pixelW, pixelH, { fit: 'fill' }).withMetadata({ density: 300 });
  }
  if (format !== 'pdf') {
    const image = await raster(pages[index]!);
    return format === 'png' ? image.png().toBuffer() : image.jpeg({ quality: 95 }).toBuffer();
  }
  const doc = await PDFDocument.create();
  doc.setTitle('Guest information card');
  for (const svg of pages) {
    const image = await doc.embedPng(await (await raster(svg)).png().toBuffer());
    const page = doc.addPage([(mmW * 72) / 25.4, (mmH * 72) / 25.4]);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return Buffer.from(await doc.save());
}
