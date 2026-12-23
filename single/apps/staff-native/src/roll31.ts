import { PDFDocument, StandardFonts } from 'pdf-lib';
export async function roll31(lines: string[], millimetres = 58) {
  if (lines.some((t) => /[^ -~₦×•·–—éèàç]/.test(String(t)))) {
    const { printToFileAsync } = await import('expo-print');
    const { File } = await import('expo-file-system');
    const { htmlSlip } = await import('./pilot32');
    const width = millimetres === 80 ? 204 : millimetres === 76 ? 193 : 144;
    const result = await printToFileAsync({
      html: htmlSlip(lines, width),
      width,
      height: 640,
      base64: true,
    });
    try {
      if (!result.base64 || !result.numberOfPages) throw Error('Check printable document');
      return 'data:application/pdf;base64,' + result.base64;
    } finally {
      new File(result.uri).delete();
    }
  }
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.HelveticaBold),
    rows: string[] = [];
  const width = millimetres >= 76 ? Math.round(((millimetres === 76 ? 68 : 72) * 72) / 25.4) : 144;
  for (const text of lines) {
    let line = '';
    for (const ch of String(text).replace(/₦/g, 'NGN ')) {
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
