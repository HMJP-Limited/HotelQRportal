import { PDFDocument, StandardFonts } from 'pdf-lib';
export async function roll31(lines: string[], millimetres = 58) {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.HelveticaBold),
    rows: string[] = [];
  const width = millimetres >= 76 ? Math.round(((millimetres === 76 ? 68 : 72) * 72) / 25.4) : 144;
  for (const text of lines) {
    let line = '';
    for (const ch of String(text)
      .replace(/₦/g, 'NGN ')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^ -~]/g, ' ')) {
      if (font.widthOfTextAtSize(line + ch, 10) > width - 20) {
        const split = line.lastIndexOf(' '),
          n = split > 6 ? split : line.length;
        rows.push(line.slice(0, n));
        line = line.slice(n).trimStart();
      }
      line += ch;
    }
    if (line.trim()) rows.push(line);
  }
  if (!rows.length) throw Error('No printable lines');
  for (let i = 0; i < rows.length; i += 50) {
    const part = rows.slice(i, i + 50),
      height = part.length * 13 + 28,
      page = doc.addPage([width, height]);
    part.forEach((text, n) =>
      page.drawText(text, { x: 9, y: height - 17 - n * 13, font, size: 10 }),
    );
  }
  return doc.saveAsBase64({ dataUri: true });
}
