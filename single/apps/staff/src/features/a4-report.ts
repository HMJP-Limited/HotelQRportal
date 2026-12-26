import { PDFDocument, PageSizes, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { pos } from '../desktop/bridge.js';
import { currentUser } from '../lib/auth.js';
export type Section = {
  title: string;
  headers: string[];
  widths: number[];
  rows: (string | number | null | undefined)[][];
};
export type Report = {
  hotel: string;
  title: string;
  description: string;
  zone: string;
  sections: Section[];
  name: string;
};
export async function renderA4(report: Report, fonts: ArrayBuffer[], author: string) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fonts[0]!),
    bold = await doc.embedFont(fonts[1]!);
  doc.setTitle(report.hotel + ' • ' + report.title);
  doc.setAuthor(author);
  const [width, height] = PageSizes.A4,
    margin = 32,
    body = width - margin * 2;
  const ink = rgb(0.07, 0.15, 0.25),
    green = rgb(0.02, 0.38, 0.33),
    white = rgb(1, 1, 1),
    tint = rgb(0.92, 0.96, 0.95),
    dim = rgb(0.29, 0.36, 0.43);
  const date = new Date().toLocaleString('en-GB', {
    timeZone: report.zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  let page: PDFPage,
    y = 0;
  const plain = (val: unknown) =>
    String(val == null || val === '' ? '—' : val)
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .trim();
  function wrap(val: unknown, w: number, size = 9, face = font) {
    const lines: string[] = [];
    let line = '';
    for (const word of plain(val).split(/\s+/)) {
      if (face.widthOfTextAtSize(line + ' ' + word, size) > w && line) {
        lines.push(line);
        line = '';
      }
      if (line) line += ' ';
      for (const ch of word) {
        if (face.widthOfTextAtSize(line + ch, size) > w && line) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
    }
    return [...lines, line || '—'];
  }
  const text = (s: string, x: number, top: number, size = 9, color = ink, face = font) =>
    page.drawText(s, { x, y: height - top - size, size, font: face, color });
  const bar = (top: number, h: number, color = green) =>
    page.drawRectangle({ x: margin, y: height - top - h, width: body, height: h, color });
  function newPage() {
    page = doc.addPage(PageSizes.A4);
    bar(28, 3);
    text(wrap(report.hotel, 380, 10, bold)[0]!, margin, 42, 10, green, bold);
    text('LADYLYNX  /  POS', width - 127, 42, 9, green, bold);
    text(report.title, margin, 62, 20, ink, bold);
    y = 93;
    for (const line of wrap(report.description, body, 10)) {
      text(line, margin, y, 10, dim);
      y += 14;
    }
    y += 7;
  }
  newPage();
  for (const s of report.sections) {
    const columns = s.widths.map((w) => (body * w) / s.widths.reduce((a, b) => a + b, 0));
    function heading(continued = false) {
      text(s.title + (continued ? '   ·   continued' : ''), margin, y, 12, green, bold);
      y += 22;
      bar(y, 23, ink);
      let x = margin;
      s.headers.forEach((h, i) => {
        text(h, x + 6, y + 6, 8.5, white, bold);
        x += columns[i]!;
      });
      y += 23;
    }
    if (y > height - 135) newPage();
    heading();
    const rows = s.rows.length ? s.rows : [['No records']];
    for (const [index, row] of rows.entries()) {
      const cells = row.map((v, i) => wrap(v, columns[i]! - 13));
      let n = Math.max(...cells.map((c) => c.length));
      while (n > 0) {
        if (y + 24 > height - 65) {
          newPage();
          heading(true);
        }
        const count = Math.min(n, Math.floor((height - 65 - y - 11) / 13));
        const h = count * 13 + 11;
        if (index % 2 === 0) bar(y, h, tint);
        let x = margin;
        cells.forEach((lines, i) => {
          lines.splice(0, count).forEach((line, j) => text(line, x + 6, y + 5 + 13 * j));
          x += columns[i]!;
        });
        y += h;
        n -= count;
      }
    }
    y += 10;
  }
  const pages = doc.getPages();
  for (const [index, p] of pages.entries()) {
    page = p;
    bar(height - 53, 1, tint);
    text(wrap('Confidential   /   ' + author, body - 100, 8)[0]!, margin, height - 45, 8, dim);
    text(date + '   ·   ' + report.zone, margin, height - 32, 8, dim);
    text(index + 1 + ' / ' + pages.length, width - 78, height - 40, 9, ink, bold);
  }
  return new Uint8Array(await doc.save());
}
export async function saveA4(report: Report) {
  const actor = currentUser();
  if (!actor) throw Error('Please sign in again.');
  const fonts = await Promise.all(
    [
      new URL('../../../api/assets/reports/inter-400.ttf', import.meta.url),
      new URL('../../../api/assets/reports/inter-500.ttf', import.meta.url),
    ].map(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw Error('Unable to load report fonts.');
      return response.arrayBuffer();
    }),
  );
  const bytes = await renderA4(report, fonts, actor.name);
  if (currentUser()?.id !== actor.id) throw Error('The signed-in user changed. Please try again.');
  if (pos) return pos.saveSummary(bytes.buffer, 'pdf', actor.id, report.name);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = report.name + '.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'PDF download started.';
}
