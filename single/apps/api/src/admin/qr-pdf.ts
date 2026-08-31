import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import type { QrPlacement } from '@hotelqr/contracts';

export interface QrPrintCard {
  label: string;
  outletName: string;
  placement: QrPlacement;
  url: string;
}

const pageSizes: Record<QrPlacement, readonly [number, number]> = {
  nightstand: [360, 504],
  desk: [420, 595],
  bathroom: [298, 420],
  table_tent: [595, 420],
};

/** Build a self-contained, print-ready PDF with one high-resolution QR per page. */
export async function buildQrPdf(cards: QrPrintCard[], brandName: string): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);

  document.setTitle(`${brandName} QR cards`);
  document.setAuthor(brandName);
  document.setCreator('HotelQR Portal');
  document.setProducer('HotelQR Portal');

  for (const card of cards) {
    const [width, height] = pageSizes[card.placement];
    const page = document.addPage([width, height]);
    page.setTrimBox(0, 0, width, height);
    page.setBleedBox(9, 9, width - 18, height - 18);

    page.drawRectangle({
      x: 18,
      y: 18,
      width: width - 36,
      height: height - 36,
      color: rgb(1, 1, 1),
    });
    page.drawRectangle({
      x: 18,
      y: 18,
      width: width - 36,
      height: height - 36,
      borderColor: rgb(0.12, 0.16, 0.23),
      borderWidth: 1.5,
    });

    const qrPng = await QRCode.toBuffer(card.url, {
      type: 'png',
      width: 720,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#FFFFFF' },
    });
    const qr = await document.embedPng(qrPng);
    const qrSize = Math.min(width - 92, height - 196);
    const qrX = (width - qrSize) / 2;
    const qrY = Math.max(82, (height - qrSize) / 2 - 8);
    page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });

    drawCentred(page, brandName, bold, 13, width, height - 55, rgb(0.12, 0.16, 0.23));
    drawCentred(page, card.outletName, regular, 10, width, height - 74, rgb(0.35, 0.4, 0.48));
    drawCentred(
      page,
      'Scan to view the menu and order',
      bold,
      12,
      width,
      54,
      rgb(0.12, 0.16, 0.23),
    );
    drawCentred(page, card.label, regular, 9, width, 38, rgb(0.35, 0.4, 0.48));

    // Small crop marks outside the trim-safe content area.
    const mark = 8;
    for (const [x, y, dx, dy] of [
      [0, 18, mark, 0],
      [18, 0, 0, mark],
      [width, 18, -mark, 0],
      [width - 18, 0, 0, mark],
      [0, height - 18, mark, 0],
      [18, height, 0, -mark],
      [width, height - 18, -mark, 0],
      [width - 18, height, 0, -mark],
    ] as const) {
      page.drawLine({
        start: { x, y },
        end: { x: x + dx, y: y + dy },
        thickness: 0.5,
        color: rgb(0.6, 0.6, 0.6),
      });
    }
  }

  return document.save({ useObjectStreams: true });
}

function drawCentred(
  page: ReturnType<PDFDocument['addPage']>,
  text: string,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  size: number,
  pageWidth: number,
  y: number,
  color: ReturnType<typeof rgb>,
) {
  const safeText = text.slice(0, 80);
  const textWidth = font.widthOfTextAtSize(safeText, size);
  page.drawText(safeText, {
    x: Math.max(28, (pageWidth - textWidth) / 2),
    y,
    size,
    font,
    color,
  });
}
