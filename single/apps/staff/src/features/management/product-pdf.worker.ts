import { PDFDocument, PageSizes, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedProductPhotos } from './product-pdf-images.js';
import type { ProductPortrait, ProductDocument } from './product-document.js';

async function render(report: ProductDocument) {
  const doc = await PDFDocument.create();
  const response = await fetch(
    new URL('../../../../api/assets/reports/inter-400.ttf', import.meta.url),
  );
  if (!response.ok) throw new Error('The print font could not be loaded.');
  doc.registerFontkit(fontkit);
  // Firefox can extract the text but drops glyphs when rendering the fontkit subset of Inter.
  const font = await doc.embedFont(await response.arrayBuffer());
  const { images, unavailable } = await embedProductPhotos(doc, report.portraits);
  const title = report.detailed ? 'Product details' : 'Product list';
  doc.setTitle(report.property + ' · ' + title);
  const [width, height] = PageSizes.A4,
    margin = 30,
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
  const accent =
    report.accent === 'red'
      ? rgb(0.43, 0.11, 0.17)
      : report.accent === 'blue'
        ? rgb(0.1, 0.24, 0.4)
        : green;
  const gold = rgb(0.8, 0.66, 0.42),
    paper = rgb(0.99, 0.985, 0.97),
    white = rgb(1, 1, 1);
  function newPage() {
    page = doc.addPage(PageSizes.A4);
    page.setFont(font);
    const property = wrap(report.property, 11, bodyWidth),
      scope = wrap(report.scope, 23, bodyWidth);
    const band = 54 + property.length * 15 + scope.length * 27;
    page.drawRectangle({ x: 0, y: height - band, width, height: band, color: accent });
    y = height - 25;
    for (const line of property) {
      text(line, margin, y, 11, white);
      y -= 15;
    }
    y -= 9;
    for (const line of scope) {
      text(line, margin, y, 23, white);
      y -= 27;
    }
    const summary =
      report.count +
      ' ' +
      (report.count === 1 ? 'product' : 'products') +
      '   ·   ' +
      (report.detailed ? title : report.sections[0].columns.at(-1));
    text(summary, margin, y + 3, 9, white);
    page.drawRectangle({ x: 0, y: height - band, width, height: 2, color: gold });
    y = height - band - 18;
  }
  function portrait(item: ProductPortrait, x: number, top: number, side: number) {
    const photo = images.get(item.sku);
    if (photo) {
      page.drawImage(photo, { x, y: top - side, width: side, height: side });
      return;
    }
    page.drawRectangle({
      x,
      y: top - side,
      width: side,
      height: side,
      color: rgb(0.94, 0.94, 0.92),
    });
    const caption = item.url ? 'Unavailable' : 'No photo';
    text(caption, x + (side - font.widthOfTextAtSize(caption, 7)) / 2, top - side / 2 - 2, 7, grey);
  }
  function listCards(section: ProductDocument['sections'][number]) {
    const gap = 10,
      cardWidth = (bodyWidth - gap) / 2,
      side = 60,
      pad = 9;
    const textWidth = cardWidth - side - pad * 3;
    for (let i = 0; i < section.rows.length; i += 2) {
      const cards = section.rows.slice(i, i + 2).map((row, offset) => {
        const item = report.portraits[i + offset];
        const sku = wrap(item.sku, 8, textWidth),
          name = wrap(item.name, 12, textWidth),
          category = wrap(row[1], 9, textWidth);
        return {
          item,
          sku,
          name,
          category,
          status: row[2],
          price: row[3],
          topHeight: Math.max(side, sku.length * 10 + name.length * 15 + category.length * 12 + 4),
        };
      });
      const topHeight = Math.max(...cards.map((c) => c.topHeight)),
        h = topHeight + 44;
      if (y - h < bottom) newPage();
      cards.forEach((card, col) => {
        const x = margin + col * (cardWidth + gap),
          tx = x + side + pad * 2,
          foot = y - h + 28;
        page.drawRectangle({
          x,
          y: y - h,
          width: cardWidth,
          height: h,
          color: paper,
          borderColor: rule,
          borderWidth: 0.6,
        });
        portrait(card.item, x + pad, y - pad, side);
        let baseline = y - pad - 7;
        for (const line of card.sku) {
          text(line, tx, baseline, 8, grey);
          baseline -= 10;
        }
        baseline -= 3;
        for (const line of card.name) {
          text(line, tx, baseline, 12, accent);
          baseline -= 15;
        }
        for (const line of card.category) {
          text(line, tx, baseline, 9, grey);
          baseline -= 12;
        }
        page.drawLine({
          start: { x: x + pad, y: foot },
          end: { x: x + cardWidth - pad, y: foot },
          color: rule,
          thickness: 0.5,
        });
        text(card.status, x + pad, foot - 18, 9, grey);
        text(
          card.price,
          x + cardWidth - pad - font.widthOfTextAtSize(card.price, 14),
          foot - 19,
          14,
          accent,
        );
      });
      y -= h + gap;
    }
  }
  newPage();
  for (const [index, section] of report.sections.entries()) {
    if (!report.detailed) {
      listCards(section);
      continue;
    }
    const item = report.portraits[index];
    const widths = section.widths.map((f) => f * bodyWidth);
    function header(continued = false) {
      const side = 54;
      const lines = wrap(
        section.title + (continued ? ' (continued)' : ''),
        15,
        continued ? bodyWidth : bodyWidth - side - 14,
      );
      const headHeight = continued
        ? lines.length * 19 + 6
        : Math.max(side, lines.length * 19 + 12) + 10;
      if (y - bottom < headHeight + 58) newPage();
      if (!continued) portrait(item, margin, y, side);
      const tx = continued ? margin : margin + side + 14;
      let baseline = y - 14;
      for (const line of lines) {
        text(line, tx, baseline, 15, accent);
        baseline -= 19;
      }
      y -= headHeight + 8;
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
  for (const p of pages) p.drawText(report.date, { x: margin, y: 23, size: 8, color: grey });
  pages.forEach((p, i) =>
    p.drawText(title + '   ·   ' + (i + 1) + ' / ' + pages.length, {
      x:
        width -
        margin -
        font.widthOfTextAtSize(title + '   ·   ' + (i + 1) + ' / ' + pages.length, 8),
      y: 23,
      size: 8,
      color: grey,
    }),
  );
  return { bytes: await doc.save(), unavailable };
}
self.onmessage = async (e: MessageEvent<ProductDocument>) => {
  try {
    const { bytes, unavailable } = await render(e.data);
    self.postMessage({
      unavailable,
      pdf: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    });
  } catch {
    self.postMessage({ error: 'Could not prepare the PDF. Please retry.' });
  }
};
