import { PDFDocument } from 'pdf-lib';
import { QR_PAPER_SIZES, QrPaperSizeSchema } from '@hotelqr/contracts';
import type { QrCardDesign, QrPaperSize } from '@hotelqr/contracts';
import { buildQrArtwork, rasterizeQrSvg } from './qr-artwork.js';
import type { QrArtworkBrand, QrArtworkCard } from './qr-artwork.js';

export type QrPrintCard = QrArtworkCard;
const mm = (value: number) => (value * 72) / 25.4;

/** One upright design covers each sheet, for every placement, at 300 dpi. */
export async function buildQrPdf(
  cards: QrPrintCard[],
  brand: string | QrArtworkBrand,
  design: QrCardDesign = 'signature_evergreen',
  paperSize: QrPaperSize = 'a4',
): Promise<Uint8Array> {
  const identity = typeof brand === 'string' ? { name: brand } : brand;
  const document = await PDFDocument.create();
  const paper = QR_PAPER_SIZES[QrPaperSizeSchema.parse(paperSize)];
  const pageWidth = mm(paper.widthMm);
  const pageHeight = mm(paper.heightMm);
  document.setTitle(`${identity.name} QR cards — ${design} — ${paperSize.toUpperCase()}`);
  document.setAuthor(identity.name);
  document.setCreator('HotelQR Portal');
  for (const card of cards) {
    // Cover the sheet proportionally. The sub-millimetre edge trim matches the artwork
    // to ISO paper without stretching the design or adding a white border.
    const artwork = await buildQrArtwork(card, identity, design);
    const faceWidth = Math.max(pageWidth, (pageHeight * artwork.width) / artwork.height);
    const faceHeight = (faceWidth * artwork.height) / artwork.width;
    const x = (pageWidth - faceWidth) / 2;
    const y = (pageHeight - faceHeight) / 2;
    const page = document.addPage([pageWidth, pageHeight]);
    page.setTrimBox(0, 0, pageWidth, pageHeight);
    const png = await rasterizeQrSvg(artwork.svg, Math.ceil((faceWidth / 72) * 300));
    const image = await document.embedPng(png);
    // Flush decoded pixels per card instead of retaining an entire batch until save().
    await image.embed();
    page.drawImage(image, { x, y, width: faceWidth, height: faceHeight });
  }
  return document.save({ useObjectStreams: true });
}
