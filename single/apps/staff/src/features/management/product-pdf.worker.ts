import { PDFDocument, PageSizes, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { ProductDocument } from './product-document.js';

async function render(report: ProductDocument) {
  const doc = await PDFDocument.create();
  const response = await fetch(
    new URL('../../../../api/assets/reports/inter-400.ttf', import.meta.url),
  );
  if (!response.ok) throw new Error('The print font could not be loaded.');
  doc.registerFontkit(fontkit);
  // Firefox can extract the text but drops glyphs when rendering the fontkit subset of Inter.
  const font = await doc.embedFont(await response.arrayBuffer());
  const title = report.detailed ? 'Product details' : 'Product list';
  doc.setTitle(report.property + ' · ' + title);
  const [width, height] = PageSizes.A4,
    margin = 38,
    bodyWidth = width - 2 * margin,
    bottom = 48;
  const green = rgb(0.07, 0.24, 0.19),
    grey = rgb(0.28, 0.33, 0.31),
    rule = rgb(0.82, 0.86, 0.84);
  let page: PDFPage,
    y = height - margin;
  const wrap = (value: string, size: number, max: number) => {
    const lines: string[] = [];
    for (const paragraph of value.replace(/\r/g, '').split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const joined = line ? line + ' ' + word : word;
        if (font.widthOfTextAtSize(joined, size) <= max) {
          line = joined;
          continue;
        }
        if (line) lines.push(line);
        line = '';
        for (const c of word) {
          if (line && font.widthOfTextAtSize(line + c, size) > max) {
            lines.push(line);
            line = '';
          }
          line += c;
        }
      }
      lines.push(line);
    }
    return lines;
  };
  function text(value: string, x: number, baseline: number, size: number, color = green) {
    page.drawText(value, { x, y: baseline, size, color });
  }
  function newPage() {
    page = doc.addPage(PageSizes.A4);
    page.setFont(font);
    y = height - margin;
    for (const line of wrap(report.property, 15, bodyWidth)) {
      text(line, margin, y, 15);
      y -= 20;
    }
    for (const line of wrap(
      report.scope + ' · ' + report.count + ' ' + (report.count === 1 ? 'product' : 'products'),
      10,
      bodyWidth,
    )) {
      text(line, margin, y, 10, grey);
      y -= 14;
    }
    text(report.date, margin, y, 9, grey);
    y -= 25;
  }
  newPage();
  for (const section of report.sections) {
    const widths = section.widths.map((f) => f * bodyWidth);
    function header(continued = false) {
      const lines = wrap(section.title + (continued ? ' (continued)' : ''), 13, bodyWidth);
      if (y - bottom < lines.length * 17 + 58) newPage();
      for (const line of lines) {
        text(line, margin, y, 13);
        y -= 17;
      }
      page.drawRectangle({ x: margin, y: y - 12, width: bodyWidth, height: 20, color: green });
      let x = margin;
      section.columns.forEach((column, i) => {
        text(column, x + 5, y - 6, 9, rgb(1, 1, 1));
        x += widths[i];
      });
      y -= 27;
    }
    header();
    for (const row of section.rows) {
      const cells = row.map((v, i) => wrap(v, 9, widths[i] - 10));
      const total = Math.max(...cells.map((c) => c.length));
      // Keep ordinary rows together. Long descriptions may continue onto further pages.
      if (y - bottom < 12 * (total - 1) + 6 && total < 35) {
        newPage();
        header(true);
      }
      for (let line = 0; line < total; line++) {
        if (y < bottom) {
          newPage();
          header(true);
        }
        let x = margin;
        cells.forEach((c, i) => {
          if (c[line]) text(c[line], x + 5, y, 9, grey);
          x += widths[i];
        });
        y -= 12;
      }
      page!.drawLine({
        start: { x: margin, y: y + 5 },
        end: { x: width - margin, y: y + 5 },
        thickness: 0.45,
        color: rule,
      });
      y -= 5;
    }
    y -= 17;
  }
  const pages = doc.getPages();
  pages.forEach((p, i) =>
    p.drawText(title + '   ·   ' + (i + 1) + ' / ' + pages.length, {
      x: margin,
      y: 24,
      size: 8,
      color: grey,
    }),
  );
  return doc.save();
}
self.onmessage = async (e: MessageEvent<ProductDocument>) => {
  try {
    const bytes = await render(e.data);
    self.postMessage({ pdf: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }) });
  } catch {
    self.postMessage({ error: 'Could not prepare the PDF. Please retry.' });
  }
};
