import JsBarcode from 'jsbarcode';
import { barcodeFor } from './badge-credentials.js';
import QRCode from 'qrcode';
import { PDFDocument } from 'pdf-lib';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { zipSync, strToU8 } from 'fflate';
import { STAFF_ID_DESIGNS, StaffIdDesignSchema, type StaffIdExport } from '@hotelqr/contracts';
import { staffIdText as text } from './staff-id-text.js';

export interface StaffIdArtwork {
  id: string;
  name: string;
  hotel: string;
  employeeNumber: string | null;
  department: string | null;
  jobTitle: string | null;
  photoDataUrl: string | null;
  expiresAt: Date | null;
  credential: string;
  design: string;
  orientation: string;
}
const palettes = [
  ['#0b342f', '#f6f1e7', '#cfb478'],
  ['#f3efe6', '#253832', '#856833'],
  ['#101f1d', '#f3efe6', '#d5b76f'],
  ['#e8eee2', '#294133', '#49643e'],
  ['#0a4854', '#f2fbfc', '#a4dce3'],
  ['#f1e6d0', '#392f20', '#8c6a28'],
  ['#87442f', '#fff2e1', '#f0c392'],
  ['#ffffff', '#18211d', '#42584d'],
  ['#492536', '#fff0e8', '#dbb280'],
  ['#0b342f', '#fff8e4', '#d2b977'],
  ['#294ce9', '#ffffff', '#d4ee85'],
  ['#101c35', '#eff7ff', '#91d2d2'],
  ['#842c43', '#fff2f4', '#f3b8be'],
  ['#151515', '#ffffff', '#c6c6c6'],
  ['#e9ecda', '#294332', '#556a3c'],
];
const clean = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const mm = (v: number) => (v * 72) / 25.4;
function code128(code: string, x: number, y: number, width: number) {
  const barcode: { encodings?: { data: string }[] } = {};
  JsBarcode(barcode, code, { format: 'CODE128C', displayValue: false });
  const data = barcode.encodings!.map((e) => e.data).join('');
  const bars = Array.from(data, (bit, i) => (bit === '1' ? `M${i + 12} 4h1v38h-1z` : '')).join('');
  const modules = data.length + 24;
  return `<g transform="translate(${x} ${y}) scale(${width / modules})"><rect width="${modules}" height="46" fill="#fff"/><path fill="#000" d="${bars}"/></g>`;
}

export async function staffIdSvg(card: StaffIdArtwork, side: 'front' | 'back', preview = false) {
  const design = StaffIdDesignSchema.parse(card.design),
    idx = STAFF_ID_DESIGNS.findIndex((d) => d.id === design),
    [bg, fg, accent] = palettes[idx]!;
  const landscape = card.orientation === 'landscape',
    w = landscape ? 856 : 540,
    h = landscape ? 540 : 856;
  const t = (value: string, x: number, y: number, size: number, width = w - 72, colour = fg) =>
    text(value, x, y, size, colour, { width, medium: true });
  let decor = `<rect x="18" y="18" width="${w - 36}" height="${h - 36}" rx="${idx % 3 === 0 ? 18 : 0}" fill="none" stroke="${accent}" stroke-width="2"/>`;
  if (idx % 5 === 0)
    decor += `<circle cx="${w}" cy="0" r="${w / 2}" fill="${accent}" opacity=".08"/>`;
  if (idx % 5 === 1)
    decor += `<path d="M0 140H${w}M34 148H${w - 34}" stroke="${accent}" stroke-width="2"/>`;
  if (idx % 5 === 2)
    decor += `<path d="M${w - 120} 18L${w - 18} 120M${w - 180} 18L${w - 18} 180" stroke="${accent}" stroke-width="3"/>`;
  if (idx % 5 === 3)
    decor += `<rect x="0" width="12" height="${h}" fill="${accent}"/><rect x="${w - 12}" width="12" height="${h}" fill="${accent}"/>`;
  if (idx % 5 === 4)
    decor += `<path d="M0 ${h - 80}Q${w / 2} ${h - 160} ${w} ${h - 80}V${h}H0Z" fill="${accent}" opacity=".12"/>`;
  let body =
    t(card.hotel, 36, 36, landscape ? 26 : 25, w - 72) +
    t(preview ? 'SAMPLE · NOT VALID' : 'STAFF IDENTIFICATION', 36, 82, 14, w - 72, accent);
  if (side === 'front') {
    const px = landscape ? 36 : 130,
      py = landscape ? 165 : 168,
      pw = landscape ? 180 : 280,
      ph = landscape ? 235 : 300;
    body += `<defs><clipPath id="portrait"><rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="12"/></clipPath></defs><rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="12" fill="${accent}" opacity=".18"/>`;
    body += card.photoDataUrl
      ? `<image x="${px}" y="${py}" width="${pw}" height="${ph}" href="${clean(card.photoDataUrl)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#portrait)"/>`
      : `<circle cx="${px + pw / 2}" cy="${py + ph * 0.35}" r="${pw * 0.2}" fill="${accent}"/><path d="M${px + pw * 0.15} ${py + ph * 0.88}V${py + ph * 0.75}a${pw * 0.35} ${pw * 0.35} 0 0 1 ${pw * 0.7} 0V${py + ph * 0.88}" fill="${accent}"/>`;
    const x = landscape ? 250 : 36,
      y = landscape ? 178 : 505,
      width = landscape ? w - 286 : w - 72;
    body +=
      t(card.name, x, y, landscape ? 33 : 35, width) +
      t(card.jobTitle ?? 'Hotel team', x, y + 53, 22, width) +
      t(card.department ?? 'Staff', x, y + 90, 18, width, accent) +
      t(
        `Staff ID: ${card.employeeNumber ?? card.id.slice(0, 8).toUpperCase()}`,
        x,
        y + 145,
        17,
        width,
      );
    body +=
      t(
        `Valid until ${card.expiresAt ? card.expiresAt.toISOString().slice(0, 10) : 'revoked'}`,
        36,
        h - 81,
        16,
        w - 72,
      ) + t(`CARD ${card.id.slice(0, 8).toUpperCase()}`, 36, h - 49, 13, w - 72, accent);
  } else {
    const size = landscape ? 268 : 338,
      x = landscape ? 36 : (w - size) / 2,
      y = landscape ? 140 : 160;
    const qr = await QRCode.toString(card.credential, {
      type: 'svg',
      margin: 4,
      errorCorrectionLevel: 'M',
    });
    body += `<svg x="${x}" y="${y}" width="${size}" height="${size}" ${qr.match(/viewBox="[^"]+"/)?.[0] ?? ''}>${qr.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</svg>`;
    body += code128(
      preview ? '000000000000000000000000' : barcodeFor(card.credential),
      landscape ? 326 : 26,
      landscape ? 218 : 520,
      landscape ? 496 : 488,
    );
    body += t(
      preview ? 'SAMPLE — NOT A LOGIN CREDENTIAL' : 'Scan your badge. Enter your private PIN.',
      36,
      landscape ? 440 : 658,
      landscape ? 17 : 20,
      w - 72,
    );
    if (!landscape)
      body +=
        t('Never share this card or your PIN.', 36, 707, 18, w - 72) +
        t('Report loss to your hotel administrator.', 36, 742, 18, w - 72);
    body += t(
      `CARD ${card.id.slice(0, 8).toUpperCase()} · ${preview ? 'PREVIEW' : 'STAFF ACCESS ONLY'}`,
      36,
      h - 48,
      13,
      w - 72,
      accent,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${landscape ? '85.6mm' : '54mm'}" height="${landscape ? '54mm' : '85.6mm'}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${clean(preview ? 'Sample staff ID card' : `${card.name} staff ID card ${side}`)}"><rect width="${w}" height="${h}" fill="${bg}"/>${decor}${body}</svg>`;
}
export async function staffIdPng(svg: string, orientation: string) {
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: orientation === 'landscape' ? 1011 : 638 },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
  return sharp(png)
    .flatten({ background: '#ffffff' })
    .withMetadata({ density: 300 })
    .png()
    .toBuffer();
}
export async function exportStaffIds(cards: StaffIdArtwork[], input: StaffIdExport) {
  const sides = input.side === 'both' ? (['front', 'back'] as const) : [input.side];
  const assets: Record<string, Uint8Array> = {};
  const doc = await PDFDocument.create();
  doc.setTitle('HotelQR staff identification cards');
  if (input.format === 'a4') {
    for (let batch = 0; batch < cards.length; batch += 6)
      for (const side of sides) {
        const page = doc.addPage([mm(210), mm(297)]);
        for (const [slot, card] of cards.slice(batch, batch + 6).entries()) {
          const width = mm(card.orientation === 'landscape' ? 85.6 : 54),
            height = mm(card.orientation === 'landscape' ? 54 : 85.6),
            frontX = mm(12 + (slot % 2) * 98),
            x = side === 'back' && input.side === 'both' ? mm(210) - frontX - width : frontX,
            y = mm(297 - 12 - Math.floor(slot / 2) * 94) - height;
          const png = await staffIdPng(await staffIdSvg(card, side), card.orientation),
            image = await doc.embedPng(png);
          page.drawImage(image, { x, y, width, height });
          for (const [dx, dy] of [
            [0, 0],
            [width, 0],
            [0, height],
            [width, height],
          ]) {
            page.drawLine({
              start: { x: x + dx - 3, y: y + dy },
              end: { x: x + dx + 3, y: y + dy },
              thickness: 0.3,
            });
            page.drawLine({
              start: { x: x + dx, y: y + dy - 3 },
              end: { x: x + dx, y: y + dy + 3 },
              thickness: 0.3,
            });
          }
        }
      }
    return { data: await doc.save(), mime: 'application/pdf', extension: 'pdf' };
  }
  for (const card of cards)
    for (const side of sides) {
      const svg = await staffIdSvg(card, side),
        name = `staff-id-${card.id}-${side}`;
      if (input.format === 'svg') {
        assets[`${name}.svg`] = strToU8(svg);
        continue;
      }
      const png = await staffIdPng(svg, card.orientation);
      if (input.format === 'png' || input.format === 'jpeg' || input.format === 'zip') {
        if (input.format !== 'jpeg') assets[`${name}.png`] = png;
        if (input.format === 'jpeg' || input.format === 'zip')
          assets[`${name}.jpg`] = await sharp(png)
            .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
            .withMetadata({ density: 300 })
            .toBuffer();
        if (input.format === 'zip') assets[`${name}.svg`] = strToU8(svg);
        continue;
      }
      const width = mm(card.orientation === 'landscape' ? 85.6 : 54),
        height = mm(card.orientation === 'landscape' ? 54 : 85.6),
        image = await doc.embedPng(png);
      if (input.format === 'pdf') {
        const page = doc.addPage([width, height]);
        page.setTrimBox(0, 0, width, height);
        page.drawImage(image, { x: 0, y: 0, width, height });
      }
    }
  if (input.format === 'pdf')
    return { data: await doc.save(), mime: 'application/pdf', extension: 'pdf' };
  if (input.format !== 'zip' && Object.keys(assets).length === 1)
    return {
      data: Object.values(assets)[0]!,
      mime:
        input.format === 'svg'
          ? 'image/svg+xml'
          : input.format === 'jpeg'
            ? 'image/jpeg'
            : 'image/png',
      extension: input.format === 'jpeg' ? 'jpg' : input.format,
    };
  assets['README.txt'] = strToU8(
    'Staff badge QR codes and barcodes are credentials. Keep exports private. Never print a PIN. PDF is exact CR80 size; print at 100%. A4 sheets contain crop marks; for duplex use long-edge binding and print at 100%. Revocation immediately prevents sign-in.',
  );
  return { data: zipSync(assets), mime: 'application/zip', extension: 'zip' };
}
