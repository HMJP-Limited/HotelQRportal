import { pos } from './bridge.js';
export async function saveOwnerStatement(lines: string[], operator: string) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage(),
    y = 790;
  for (const line of lines) {
    const plain = line.replaceAll('₦', 'NGN ').replace(/[^\x20-\x7e\xa0-\xff]/g, ' ');
    for (let start = 0; start < plain.length; start += 88) {
      if (y < 48) {
        page = pdf.addPage();
        y = 790;
      }
      page.drawText(plain.slice(start, start + 88), { font, size: 10, x: 34, y, maxWidth: 520 });
      y -= 18;
    }
  }
  const bytes = new Uint8Array(await pdf.save());
  return pos!.saveSummary(bytes.buffer, 'pdf', operator, 'Executive-management-statement');
}
