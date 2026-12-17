import { getDocument, GlobalWorkerOptions } from './pdf.mjs';
GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.mjs', location.href).href;

// Keep PDF parsing in the isolated print window. Embed the page content into
// a clean document for export, without actions, attachments or links.
window.renderReceipt = async (base64, reprint, save) => {
  const bytes = Uint8Array.fromBase64(base64);
  const pdf = await getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  if (pdf.numPages > 30) throw Error('Receipt too long');
  let pixels = 0,
    width = 0,
    height = 0;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    width = Math.max(width, viewport.width);
    height = Math.max(height, viewport.height);
    pixels += viewport.width * viewport.height * 9;
    if (
      pixels > 40000000 ||
      viewport.width < 72 ||
      viewport.width > 700 ||
      viewport.height > 1500 ||
      page.rotate
    )
      throw Error('Unsupported receipt dimensions');
  }
  // Thermal PDFs can start at the very first dot. Keep 3 mm above the
  // content (including copy labels), without changing fixed sheet formats.
  const roll = width < 250;
  const header = roll ? 9 + (reprint ? 15 : 0) : 0;
  height += header;
  let output = bytes;
  if (save || reprint || roll) {
    const { PDFDocument } = window.PDFLib;
    const clean = await PDFDocument.create();
    for (const sheet of await clean.embedPdf(
      bytes,
      Array.from({ length: pdf.numPages }, (_, i) => i),
    )) {
      const page = clean.addPage([sheet.width, sheet.height + header]);
      page.drawPage(sheet);
      if (reprint)
        page.drawText(
          'REPRINT  ' +
            new Date().toLocaleString('en-GB', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
          { x: 10, y: sheet.height + (roll ? 4 : -14), size: 8 },
        );
    }
    output = await clean.save();
    if (save) return output.toBase64();
  }
  const doc =
    reprint || roll ? await getDocument({ data: output, isEvalSupported: false }).promise : pdf;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 3 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // Allow one CSS pixel for print layout rounding, especially on full-length rolls.
    canvas.style.width = viewport.width / 3 - 1 + 'pt';
    document.body.append(canvas);
    await page.render({ canvas, viewport }).promise;
  }
  return { width: Math.round((width * 25400) / 72), height: Math.ceil((height * 25400) / 72) };
};
