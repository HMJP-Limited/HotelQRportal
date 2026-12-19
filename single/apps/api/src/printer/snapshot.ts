import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { FastifyReply } from 'fastify';
import { registerSnapshot } from './register.js';

export async function issuePdf(
  reply: FastifyReply,
  bytes: Uint8Array,
  ...args: Parameters<typeof registerSnapshot>
) {
  const repeat = await registerSnapshot(...args);
  reply.header('X-HotelQR-Issue', repeat ? 'copy' : 'original');
  if (!repeat) return bytes;
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const p of doc.getPages()) {
    const { width, height } = p.getSize();
    // Keep the original media box, including on thermal rolls.
    const scale = (height - 15) / height;
    p.scaleContent(scale, scale);
    p.translateContent((width * (1 - scale)) / 2, 0);
    const text = 'REPRINT  ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const size = Math.min(9, (width - 12) / font.widthOfTextAtSize(text, 1));
    p.drawText(text, { x: 6, y: height - 11, font, size });
  }
  return doc.save();
}
