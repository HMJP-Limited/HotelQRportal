import { PDFDocument, PageSizes, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedHotelLogo, embedProductPhotos } from './product-pdf-images.js';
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
  const isMenu = report.accent !== 'hotel';
  const { images, unavailable } = await embedProductPhotos(
    doc,
    report.portraits,
    isMenu ? 540 : 256,
  );
  const logo = report.logoUrl
    ? await embedHotelLogo(doc, report.logoUrl).catch(() => undefined)
    : undefined;
  const logoUnavailable = Boolean(report.logoUrl && !logo);
  const title = report.detailed ? 'Product details' : 'Product list';
  doc.setTitle(report.property + ' · ' + title);
  const [width, height] = PageSizes.A4,
    margin = 30,
    bodyWidth = width - 2 * margin,
    bottom = 48;
  const green = rgb(0.07, 0.24, 0.19),
    grey = rgb(0.28, 0.33, 0.31),
    rule = rgb(0.82, 0.86, 0.84);
  let page!: PDFPage,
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
    const headerWidth = bodyWidth - (logo ? 154 : 0);
    const property = wrap(report.property, 11, headerWidth),
      scope = wrap(report.scope, 23, headerWidth);
    const band = 54 + property.length * 15 + scope.length * 27;
    page.drawRectangle({ x: 0, y: height - band, width, height: band, color: accent });
    if (logo) {
      const w = 140,
        h = 52,
        left = width - margin - w,
        base = height - band / 2 - h / 2;
      page.drawRectangle({ x: left, y: base, width: w, height: h, color: white });
      const size = logo.scaleToFit(w - 12, h - 8);
      page.drawImage(logo, {
        x: left + (w - size.width) / 2,
        y: base + (h - size.height) / 2,
        ...size,
      });
    }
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
  newPage();
  const freshTop = y;
  let showHeading = true;
  function fitRow(category: string, rowHeight: number) {
    const lines = wrap(category, 11.5, bodyWidth - 16);
    const headingHeight = 12 + lines.length * 14;
    if (y < freshTop && y - rowHeight - (showHeading ? headingHeight : 0) < bottom) {
      newPage();
      showHeading = true;
    }
    if (showHeading) {
      page.drawRectangle({
        x: margin,
        y: y - headingHeight + 4,
        width: bodyWidth,
        height: headingHeight - 4,
        color: rgb(0.94, 0.94, 0.92),
      });
      lines.forEach((line, n) => text(line, margin + 8, y - 14 - n * 14, 11.5, accent));
      y -= headingHeight;
      showHeading = false;
    }
  }
  function listCards(group: ProductDocument['categories'][number]) {
    const section = report.sections[0];
    const columns = report.accent === 'blue' ? 2 : 3;
    const stacked = report.accent === 'red';
    const gap = 10,
      cardWidth = (bodyWidth - gap * (columns - 1)) / columns,
      side = isMenu ? 43 * 3 : 43,
      pad = 7;
    const textWidth = stacked ? cardWidth - pad * 2 : cardWidth - side - pad * 3;
    for (let i = group.start; i < group.end; i += columns) {
      const cards = section.rows.slice(i, Math.min(i + columns, group.end)).map((row, offset) => {
        const item = report.portraits[i + offset];
        const sku = wrap(item.sku, 8, textWidth),
          name = wrap(item.name, 10.5, textWidth),
          category = wrap(row[1], 9, textWidth);
        const textHeight = sku.length * 10 + name.length * 13 + category.length * 12 + 4;
        return {
          item,
          sku,
          name,
          category,
          status: row[2],
          price: row[3],
          textHeight,
          topHeight: stacked ? side + pad + textHeight : Math.max(side, textHeight),
        };
      });
      const topHeight = Math.max(...cards.map((c) => c.topHeight)),
        h = topHeight + 38;
      fitRow(group.name, h);
      cards.forEach((card, col) => {
        const x = margin + col * (cardWidth + gap),
          tx = stacked ? x + pad : x + side + pad * 2,
          foot = y - h + 24;
        page.drawRectangle({
          x,
          y: y - h,
          width: cardWidth,
          height: h,
          color: paper,
          borderColor: rule,
          borderWidth: 0.6,
        });
        portrait(card.item, x + (stacked ? (cardWidth - side) / 2 : pad), y - pad, side);
        const textOffset = stacked ? side + pad : (topHeight - card.textHeight) / 2;
        let baseline = y - pad - textOffset - 7;
        for (const line of card.sku) {
          text(line, tx, baseline, 8, grey);
          baseline -= 10;
        }
        baseline -= 3;
        for (const line of card.name) {
          text(line, tx, baseline, 10.5, accent);
          baseline -= 13;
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
        text(card.status, x + pad, foot - 15, 9, grey);
        text(
          card.price,
          x + cardWidth - pad - font.widthOfTextAtSize(card.price, 12),
          foot - 16,
          12,
          accent,
        );
      });
      // Three rows of single-line drink cards fit below the A4 category heading.
      y -= h + (stacked ? 6 : gap);
    }
  }
  function detailCards(group: ProductDocument['categories'][number]) {
    const gap = 10,
      cardWidth = (bodyWidth - gap) / 2,
      pad = 10,
      side = isMenu ? 41 * 3 : 41;
    const labelWidth = (cardWidth - 2 * pad) * 0.36;
    for (let i = group.start; i < group.end; i += 2) {
      const pair = report.sections.slice(i, Math.min(i + 2, group.end)).map((section, col) => {
        const item = report.portraits[i + col];
        const headingWidth = cardWidth - 3 * pad - side;
        const heading = wrap(section.title, 12, headingWidth);
        const sku = wrap(item.sku, 8, headingWidth);
        const header = 2 * pad + Math.max(side, heading.length * 15 + sku.length * 10);
        const lines = section.rows
          .filter(([label]) => label !== 'SKU')
          .flatMap(([label, value]) => {
            const left = wrap(label, 8.5, labelWidth - 5);
            const right = wrap(value, 9, cardWidth - 2 * pad - labelWidth);
            return Array.from({ length: Math.max(left.length, right.length) }, (_, n) => ({
              left: left[n] || '',
              right: right[n] || '',
              first: n === 0,
              price: label === 'Base selling price',
            }));
          });
        return { item, heading, sku, header, lines, next: 0, col };
      });
      const lineHeight = 12;
      const height = Math.max(...pair.map((c) => c.header + lineHeight * c.lines.length + pad));
      // Keep pairs together whenever they fit a page. Resume oversized records in their own column.
      fitRow(group.name, height);
      while (pair.some((c) => c.next < c.lines.length)) {
        let used = 0;
        for (const c of pair) {
          if (c.next >= c.lines.length) continue;
          const header = c.header;
          const count = Math.min(
            c.lines.length - c.next,
            Math.floor((y - bottom - header - pad) / lineHeight),
          );
          if (count < 1) throw new Error('Insufficient detail card space');
          const h = header + count * lineHeight + pad;
          used = Math.max(used, h);
          const x = margin + c.col * (cardWidth + gap);
          page.drawRectangle({
            x,
            y: y - h,
            width: cardWidth,
            height: h,
            color: paper,
            borderColor: rule,
            borderWidth: 0.6,
          });
          portrait(c.item, x + pad, y - pad, side);
          const textHeight = c.heading.length * 15 + c.sku.length * 10;
          let baseline = y - (header - textHeight) / 2 - 8;
          for (const line of c.sku) {
            text(line, x + 2 * pad + side, baseline, 8, grey);
            baseline -= 10;
          }
          for (const line of c.heading) {
            text(line, x + 2 * pad + side, baseline - 2, 12, accent);
            baseline -= 15;
          }
          for (let k = 0; k < count; k++) {
            const line = c.lines[c.next + k],
              top = y - header - k * lineHeight;
            if (line.first)
              page.drawLine({
                start: { x: x + pad, y: top },
                end: { x: x + cardWidth - pad, y: top },
                color: rule,
                thickness: 0.35,
              });
            text(line.left, x + pad, top - 9, 8.5, grey);
            text(line.right, x + pad + labelWidth, top - 9, 9, line.price ? accent : green);
          }
          c.next += count;
        }
        y -= used + gap;
        if (pair.some((c) => c.next < c.lines.length)) {
          newPage();
          showHeading = true;
          fitRow(group.name, 0);
        }
      }
    }
  }
  for (const group of report.categories) {
    showHeading = true;
    if (report.detailed) detailCards(group);
    else listCards(group);
  }
  const pages = doc.getPages();
  const dates = report.dates.map(([label, value]) => label + ': ' + value).join('   |   ');
  for (const p of pages) p.drawText(dates, { x: margin, y: 23, size: 8, color: grey });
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
  return { bytes: await doc.save(), unavailable, logoUnavailable };
}
self.onmessage = async (e: MessageEvent<ProductDocument>) => {
  try {
    const { bytes, unavailable, logoUnavailable } = await render(e.data);
    self.postMessage({
      unavailable,
      logoUnavailable,
      pdf: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    });
  } catch {
    self.postMessage({ error: 'Could not prepare the PDF. Please retry.' });
  }
};
