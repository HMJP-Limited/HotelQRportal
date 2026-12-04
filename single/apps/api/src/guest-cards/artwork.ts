import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';
import { Resvg } from '@resvg/resvg-js';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import {
  GUEST_CARD_DESIGNS,
  defaultGuestHeading,
  type GuestHeadingStyle,
  guestContactKind,
  guestWhatsAppUrl,
  guestContactEmphasis,
  type GuestCard,
} from '@hotelqr/contracts';

const width = 420,
  height = 594;
const fontFiles = {
  body: 'inter-400.ttf',
  strong: 'inter-500.ttf',
} as const;
type HeadingFace = `${GuestHeadingStyle['family']}-${GuestHeadingStyle['weight']}`;
type Face = keyof typeof fontFiles | HeadingFace;
function headingFace(style: GuestHeadingStyle): HeadingFace {
  return `${style.family}-${style.weight}`;
}
const fonts = new Map<Face, fontkit.Font>();
function font(face: Face) {
  let selected = fonts.get(face);
  if (!selected) {
    const file = face === 'body' || face === 'strong' ? fontFiles[face] : face + '.ttf';
    selected = fontkit.create(
      readFileSync(new URL('../../assets/guest-information/' + file, import.meta.url)),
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
// Keep room for at least one content row when a long heading repeats on every page.
function fitHeading(
  text: string,
  width: number,
  style: GuestHeadingStyle,
  gap: number,
  maxHeight: number,
) {
  const face = headingFace(style);
  const upper = text.toUpperCase();
  let size = style.size;
  let rows = lines(upper, width, size, face);
  while (rows.length * (size + gap) > maxHeight && size > 1) {
    size--;
    rows = lines(upper, width, size, face);
  }
  return { rows, size, face };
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
// Crop the padding on uploaded wordmarks before fitting them to the top of the printed card.
export async function guestCardLogo(data: Uint8Array) {
  const logo = await sharp(Buffer.from(data))
    .trim({ threshold: 8 })
    .resize({ width: 1000, height: 280, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
  return 'data:image/png;base64,' + logo.toString('base64');
}

function chatQr(url: string, side: number) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const extent = modules.size + 8;
  const path: string[] = [];
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col)) path.push(`M${col + 4} ${row + 4}h1v1h-1z`);
    }
  }
  return `<svg width="${side}" height="${side}" viewBox="0 0 ${extent} ${extent}" shape-rendering="crispEdges"><rect width="${extent}" height="${extent}" fill="white"/><path d="${path.join('')}" fill="black"/></svg>`;
}

function whatsappNotice(
  label: string,
  number: string,
  emphasized: boolean,
  settings: GuestCard['whatsappNotice'],
  dark: string,
  accent: string,
) {
  const design = settings?.design ?? 'stripe';
  const url = settings?.showQr ? guestWhatsAppUrl(number) : undefined;
  const side = 60;
  const end = url ? 294 : design === 'ticket' ? 316 : 360;
  const hasIcon = ['stripe', 'banner', 'bubble'].includes(design);
  const x = hasIcon ? 39 : 14;
  const split = design === 'split';
  const labelFace = emphasized ? 'strong' : 'body';
  const labels = lines(label, split ? 98 : end - x, 11.5, labelFace);
  const formatted = number.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, '+234 $1 $2 $3');
  const numbers = lines(formatted, split ? end - 132 : end - x, 17, 'strong');
  const labelHeight = labels.length * 14,
    numberHeight = numbers.length * 20;
  const contentHeight = split ? Math.max(labelHeight, numberHeight) : labelHeight + numberHeight;
  const h = Math.max(contentHeight + 12, url ? side + 10 : 42);
  const mid = h / 2;
  let frame: string;
  switch (design) {
    case 'stripe':
      frame = `<rect width="374" height="${h}" rx="5" fill="${dark}" opacity=".08"/><path d="M2 5v${h - 10}" stroke="${dark}" stroke-width="3"/>`;
      break;
    case 'banner':
      frame = `<rect width="374" height="${h}" rx="5" fill="${dark}"/><path d="M9 3H365" stroke="${accent}" stroke-width="1.4"/>`;
      break;
    case 'frame':
      frame = `<g fill="none"><rect x="1" y="1" width="372" height="${h - 2}" stroke="${dark}"/><rect x="4" y="4" width="366" height="${h - 8}" stroke="${accent}"/></g>`;
      break;
    case 'ticket': {
      const stub = url ? 304 : 328;
      frame = `<rect width="374" height="${h}" rx="7" fill="${accent}" opacity=".28"/><path d="M${stub} 3v${h - 6}" stroke="${dark}" opacity=".55" stroke-dasharray="3 3"/><g fill="#fffdf8"><circle cx="${stub}" cy="0" r="4"/><circle cx="${stub}" cy="${h}" r="4"/></g>`;
      break;
    }
    case 'bubble':
      frame = `<path d="M14 1h346q13 0 13 13v${h - 33}q0 12-13 12H25l-16 6 3-9Q1 ${h - 12} 1 ${h - 21}V14Q1 1 14 1Z" fill="${dark}" opacity=".12"/>`;
      break;
    case 'rule':
      frame = `<path d="M0 1H374" stroke="${dark}" stroke-width="2"/><path d="M0 ${h - 1}h374" stroke="${accent}"/>`;
      break;
    case 'split':
      frame = `<rect width="374" height="${h}" rx="4" fill="${dark}" opacity=".06"/><rect width="119" height="${h}" rx="4" fill="${dark}"/>`;
      break;
  }
  const labelColour = split || design === 'banner' ? '#fff' : dark;
  const numberColour = design === 'banner' ? '#fff' : dark;
  const blockTop = (h - contentHeight) / 2;
  const numberFirst = design === 'rule';
  const labelY = split ? mid - labelHeight / 2 : blockTop + (numberFirst ? numberHeight : 0);
  const numberY = split ? mid - numberHeight / 2 : blockTop + (numberFirst ? 0 : labelHeight);
  const textX = (v: string, size: number, face: Face) =>
    design === 'frame' ? (end + x - advance(v, size, face)) / 2 : x;
  const text =
    labels
      .map((v, i) =>
        ink(v, textX(v, 11.5, labelFace), labelY + 11 + i * 14, 11.5, labelFace, labelColour),
      )
      .join('') +
    numbers
      .map((v, i) =>
        ink(
          v,
          split ? 132 : textX(v, 17, 'strong'),
          numberY + 16 + i * 20,
          17,
          'strong',
          numberColour,
        ),
      )
      .join('');
  const iconX = design === 'ticket' ? 350 : 20;
  const symbol =
    hasIcon || (design === 'ticket' && !url)
      ? `<g transform="translate(${iconX} ${mid})"><circle r="11" fill="${design === 'banner' ? '#fff' : dark}"/><g transform="translate(-8 -8) scale(.8)" fill="none" stroke="${design === 'banner' ? dark : '#fff'}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M2 19l1.5-4A8 8 0 1 1 7 19z"/><path d="M7 7c-.8 4 2.5 7 6 7l1-2-2-1-1 1c-1.6-.6-2.6-1.6-3-3l1-1-1-2z"/></g></g>`
      : '';
  const qr = url ? `<g transform="translate(308 ${(h - side) / 2})">${chatQr(url, side)}</g>` : '';
  return {
    height: h + 2,
    svg: `<g data-whatsapp-design="${design}">${frame}${symbol}${text}${qr}</g>`,
  };
}

export function guestCardPages(card: GuestCard, hotel: string, logo?: string) {
  const [, dark, accent, style] = GUEST_CARD_DESIGNS[card.design];
  const centered = (value: string, y: number, size: number, font: Face, color: string) =>
    ink(value, (width - advance(value, size, font)) / 2, y, size, font, color);
  const titleStyle = card.typography?.title ?? defaultGuestHeading('title');
  const {
    rows: title,
    size: titleSize,
    face: titleFace,
  } = fitHeading(card.title, 350, titleStyle, 2, 190);
  const brand = lines(hotel, 350, 16, 'strong');
  const brandLineHeight = Math.min(20, 82 / Math.max(1, brand.length));
  const brandHeight = logo ? 85 : 32 + brand.length * brandLineHeight;
  const motifStart =
    (width + Math.max(...title.map((s) => advance(s, titleSize, titleFace)))) / 2 + 12;
  const bandHeight = 19 + title.length * (titleSize + 2);
  const bodyTop = brandHeight + bandHeight + 14;
  const bottom = 566;
  const header =
    '<rect width="420" height="594" fill="#fffdf8"/>' +
    frame(style, accent) +
    (logo
      ? '<image xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="' +
        logo +
        '" x="92" y="15" width="236" height="59" preserveAspectRatio="xMidYMid meet"/>'
      : brand
          .map((s, i) =>
            centered(s, 18 + (i + 0.8) * brandLineHeight, brandLineHeight * 0.8, 'strong', dark),
          )
          .join('')) +
    '<g transform="translate(0 ' +
    brandHeight +
    ')"><rect width="420" height="' +
    bandHeight +
    '" fill="' +
    dark +
    '"/>' +
    '<defs><clipPath id="title-band"><rect x="' +
    motifStart +
    '" width="420" height="' +
    bandHeight +
    '"/></clipPath></defs><g clip-path="url(#title-band)">' +
    ornaments(style, accent) +
    '</g>' +
    title
      .map((s, i) =>
        centered(s, 10 + titleSize + i * (titleSize + 2), titleSize, titleFace, '#ffffff'),
      )
      .join('') +
    '<path d="M0 ' +
    bandHeight +
    'H420" stroke="' +
    accent +
    '" stroke-width="2"/></g>';

  const hasChatQr =
    card.whatsappNotice?.showQr &&
    card.contacts.some((contact) => guestContactKind(contact) === 'whatsapp');
  const pages: string[] = [''];
  let top = bodyTop;
  function nextPage() {
    pages.push('');
    top = bodyTop;
  }
  type Row = {
    label: string;
    value: string;
    emphasized?: boolean;
    kind?: 'extension' | 'phone' | 'whatsapp';
  };
  function renderSection(
    kind: 'directory' | 'direct' | 'notices',
    heading: string,
    entries: Row[],
  ) {
    if (!entries.length) return;
    const notice = kind === 'notices';
    const direct = kind === 'direct',
      directory = kind === 'directory';
    const column = directory ? lines(card.extensionHeading ?? 'Extension', 110, 10, 'strong') : [];
    const key = notice ? 'notices' : 'directory';
    const style = card.typography?.[key] ?? defaultGuestHeading(key);
    const {
      rows: headings,
      size: sectionSize,
      face: sectionFace,
    } = fitHeading(
      heading,
      directory ? 235 : 318,
      style,
      4,
      bottom - bodyTop - (direct ? 160 : 64),
    );
    const sectionLeading = sectionSize + 4;
    const headingHeight = heading
      ? 19 + Math.max(headings.length * sectionLeading, column.length * 13)
      : 0;
    const left = notice ? 48 : direct ? 60 : 32,
      right = notice || direct ? 378 : 388;
    const size = notice ? 12.5 : 13.5;
    const leading = 17.5,
      rowPadding = hasChatQr ? (directory ? 5 : 8) : directory ? 8 : 11,
      endPadding = notice ? 8 : 3;
    const rows = entries.map(({ label, value, emphasized, kind: contactKind }) => {
      const labelFace: Face = emphasized ? 'strong' : 'body';
      const valueFace: Face = emphasized || !directory ? 'strong' : 'body';
      const chat =
        direct && contactKind === 'whatsapp'
          ? whatsappNotice(label, value, !!emphasized, card.whatsappNotice, dark, accent)
          : undefined;
      const valueWidth = Math.min(145, advance(value, size, valueFace));
      const labelWidth = right - left - (value ? valueWidth + 19 : 0);
      return {
        labels: lines(label, labelWidth, size, labelFace),
        values: lines(value, 145, size, valueFace),
        labelFace,
        valueFace,
        chat,
      };
    });
    const sectionHeight =
      headingHeight +
      endPadding +
      rows.reduce(
        (total, row) =>
          total +
          (row.chat?.height ??
            Math.max(row.labels.length, row.values.length) * leading + rowPadding),
        0,
      );
    if (notice && top + sectionHeight > bottom && bodyTop + sectionHeight <= bottom) nextPage();
    let rowIndex = 0,
      lineOffset = 0;
    while (rowIndex < rows.length) {
      const first = rows[rowIndex]!;
      const firstHeight =
        first.chat?.height ??
        (Math.max(first.labels.length, first.values.length) - lineOffset) * leading + rowPadding;
      if (top > bodyTop && top + headingHeight + firstHeight + endPadding > bottom) nextPage();
      const sectionTop = top;
      let y = top + headingHeight,
        body = '',
        drewRow = false;
      while (rowIndex < rows.length) {
        const { labels, values, labelFace, valueFace, chat } = rows[rowIndex]!;
        if (chat) {
          if (drewRow && y + chat.height + endPadding > bottom) break;
          body += `<g transform="translate(23 ${y})">${chat.svg}</g>`;
          y += chat.height;
          drewRow = true;
          rowIndex++;
          continue;
        }
        const count = Math.max(labels.length, values.length);
        const available = Math.floor((bottom - y - endPadding - rowPadding) / leading);
        if (available <= 0 || (drewRow && count - lineOffset > available)) break;
        const take = Math.min(count - lineOffset, available);
        if (direct) {
          const h = take * leading + rowPadding;
          body +=
            '<rect x="23" y="' +
            y +
            '" width="374" height="' +
            (h - 2) +
            '" rx="5" fill="' +
            dark +
            '" opacity=".08"/>';
          if (lineOffset === 0) {
            const icon =
              '<path d="M5 3l3 1 1 4-2 2c1 3 3 5 6 6l2-2 4 1 1 3c-1 3-4 3-6 2C8 18 2 12 2 6z"/>';
            body +=
              '<g transform="translate(34 ' +
              (y + 3) +
              ') scale(.82)" fill="none" color="' +
              dark +
              '" stroke="' +
              dark +
              '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
              icon +
              '</g>';
          }
        }
        if (notice && values.length) {
          body +=
            '<rect x="34" y="' +
            (y + 1) +
            '" width="352" height="' +
            (take * leading + rowPadding - 2) +
            '" rx="4" fill="#ffffff" opacity=".11"/>';
        } else if (notice && lineOffset === 0) {
          body += '<circle cx="38" cy="' + (y + 11) + '" r="2" fill="' + accent + '"/>';
        }
        for (let i = lineOffset; i < lineOffset + take; i++) {
          const baseline = y + 14 + (i - lineOffset) * leading;
          if (labels[i])
            body += ink(
              labels[i]!,
              left,
              baseline,
              size,
              labelFace,
              notice ? '#ffffff' : '#202b29',
            );
          if (values[i])
            body += ink(
              values[i]!,
              right,
              baseline,
              size,
              valueFace,
              notice ? '#ffffff' : dark,
              true,
            );
          if (directory && i === count - 1 && labels[i] && values[i]) {
            const from = left + advance(labels[i]!, size, labelFace) + 8;
            const to = right - advance(values[i]!, size, valueFace) - 8;
            if (to > from)
              body +=
                '<path d="M' +
                from +
                ' ' +
                (baseline - 2) +
                'H' +
                to +
                '" stroke="#b3bab3" stroke-linecap="round" stroke-dasharray=".4 3.2"/>';
          }
        }
        y += take * leading + rowPadding;
        drewRow = true;
        lineOffset += take;
        if (lineOffset === count) {
          rowIndex++;
          lineOffset = 0;
        }
      }
      const panelHeight = y - sectionTop + endPadding;
      let panel = notice
        ? '<rect x="23" y="' +
          sectionTop +
          '" width="374" height="' +
          panelHeight +
          '" rx="8" fill="' +
          dark +
          '"/>'
        : '';
      const textLeft = notice ? 40 : 32;
      panel += headings
        .map((s, i) =>
          ink(
            s,
            textLeft,
            sectionTop + sectionSize + 5 + i * sectionLeading,
            sectionSize,
            sectionFace,
            notice ? '#ffffff' : dark,
          ),
        )
        .join('');
      panel += column
        .map((line, i) => ink(line, right, sectionTop + 22 + i * 13, 10, 'strong', dark, true))
        .join('');
      if (heading)
        panel +=
          '<path d="M' +
          textLeft +
          ' ' +
          (sectionTop + headingHeight - 7) +
          'H' +
          right +
          '" stroke="' +
          accent +
          '" stroke-width="1"/>';
      pages[pages.length - 1] += '<g data-section="' + kind + '">' + panel + body + '</g>';
      top = y + endPadding + (hasChatQr ? 9 : 12);
      if (rowIndex < rows.length) nextPage();
    }
  }
  const contacts = card.contacts.map((c) => ({
    label: c.label,
    value: c.number,
    kind: guestContactKind(c),
    emphasized: guestContactEmphasis(c),
  }));
  const extensions = contacts.filter((c) => c.kind === 'extension');
  renderSection('directory', card.directoryHeading, extensions);
  renderSection(
    'direct',
    extensions.length ? '' : card.directoryHeading,
    contacts.filter((c) => c.kind !== 'extension'),
  );
  renderSection(
    'notices',
    card.noticeHeading,
    card.notices.map((n) => ({
      label: n.text,
      value: n.fee
        ? new Intl.NumberFormat('en-NG', {
            style: 'currency',
            currency: n.fee.currency,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }).format(Number(n.fee.amount))
        : '',
    })),
  );
  return pages.map(
    (body, i) =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="594" viewBox="0 0 420 594">' +
      header +
      body +
      (pages.length > 1 ? ink(i + 1 + ' / ' + pages.length, 388, 580, 9, 'body', dark, true) : '') +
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
