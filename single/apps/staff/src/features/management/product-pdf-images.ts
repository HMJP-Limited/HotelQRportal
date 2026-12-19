import type { PDFDocument, PDFImage } from 'pdf-lib';
import type { ProductPortrait } from './product-document.js';

async function photoBlob(url: string) {
  const inline = /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(url);
  if (inline) {
    const raw = atob(url.slice(inline[0].length));
    return new Blob([Uint8Array.from(raw, (byte) => byte.charCodeAt(0))], { type: inline[1] });
  }
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    credentials: 'same-origin',
  });
  if (!response.ok) throw new Error('Photo unavailable');
  return response.blob();
}

export async function embedHotelLogo(doc: PDFDocument, url: string) {
  const blob = await photoBlob(url);
  if (blob.type === 'image/png') return doc.embedPng(await blob.arrayBuffer());
  if (blob.type === 'image/jpeg') return doc.embedJpg(await blob.arrayBuffer());
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 600 / bitmap.width, 240 / bitmap.height);
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Logo decoder unavailable');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return doc.embedPng(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  } finally {
    bitmap.close();
  }
}

// Rasterize only a print-sized thumbnail. Original photographs can be several megapixels.
async function thumbnail(url: string, fit: ProductPortrait['fit'], size: number) {
  const bitmap = await createImageBitmap(await photoBlob(url));
  try {
    const canvas = new OffscreenCanvas(size, size),
      ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image decoder unavailable');
    ctx.fillStyle = '#faf9f6';
    ctx.fillRect(0, 0, size, size);
    const scale =
      fit === 'cover'
        ? Math.max(size / bitmap.width, size / bitmap.height)
        : Math.min(size / bitmap.width, size / bitmap.height);
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
    return (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.87 })).arrayBuffer();
  } finally {
    bitmap.close();
  }
}
export async function embedProductPhotos(
  doc: PDFDocument,
  portraits: ProductPortrait[],
  size: number,
) {
  const images: Map<string, PDFImage> = new Map();
  let next = 0,
    unavailable = 0;
  async function load() {
    while (next < portraits.length) {
      const p = portraits[next++];
      if (!p.url) continue;
      try {
        images.set(p.sku, await doc.embedJpg(await thumbnail(p.url, p.fit, size)));
      } catch {
        unavailable++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, portraits.length) }, load));
  return { images, unavailable };
}
