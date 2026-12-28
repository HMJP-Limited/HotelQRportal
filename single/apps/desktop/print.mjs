import { PDFWorker, getDocument, GlobalWorkerOptions } from './pdf.mjs';
GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.mjs', location.href).href;

// Start the parser while the blank window is idle. The window is discarded after one job.
const parser = new PDFWorker();
const warmed = parser.promise.then(() => parser, () => undefined);

// Keep PDF parsing in the isolated print window. Embed the page content into
// a clean document for export, without actions, attachments or links.
window.renderReceipt = async (base64, reprint, save, rule={}) => {
  let bytes = Uint8Array.fromBase64(base64);
  if(rule.copies && rule.copies!==rule.embedded){
    const {PDFDocument}=window.PDFLib;
    const master=await PDFDocument.load(bytes);
    const pages=master.getPageCount()/rule.embedded;
    if(!Number.isInteger(pages)||pages<1||pages*rule.copies>30)throw Error('Invalid print page count');
    const collated=await PDFDocument.create();
    const ids=Array.from({length:pages},(_,i)=>i);
    for(let n=0;n<rule.copies;n++)for(const p of await collated.copyPages(master,ids))collated.addPage(p);
    bytes=await collated.save();
  }
  const pdf = await getDocument({ worker: await warmed, data: bytes.slice(), isEvalSupported: false }).promise;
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
  if (save || reprint) {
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
          'REPRINT  ' + reprint,
          { x: 10, y: sheet.height + (roll ? 4 : -14), size: 8 },
        );
    }
    output = await clean.save();
    if (save) return output.toBase64();
  }
  const doc =
    reprint ? await getDocument({ worker: await warmed, data: output, isEvalSupported: false }).promise : pdf;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    // Original roll prints need only the top clearance, not another PDF and parser.
    const inset = reprint ? 0 : header * 3;
    const viewport = page.getViewport({ scale: 3, offsetY: inset });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height + inset);
    // Allow one CSS pixel for print layout rounding, especially on full-length rolls.
    canvas.style.width = viewport.width / 3 - 1 + 'pt';
    document.body.append(canvas);
    await page.render({ canvas, viewport, intent: 'print' }).promise;
  }
  return { width: Math.round((width * 25400) / 72), height: Math.ceil((height * 25400) / 72) };
};
