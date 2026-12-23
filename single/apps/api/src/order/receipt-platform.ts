import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import sharp from 'sharp';

export function receiptFont(name: string) {
  return readFile(new URL(`../../assets/receipt/${name}.ttf`, import.meta.url));
}
export function thermalLogo(data: Uint8Array) {
  return sharp(data, { limitInputPixels: 16_000_000 }).grayscale().png().toBuffer();
}
export function receiptCode(value: string, width: number) {
  return QRCode.toBuffer(value, { width, margin: 4, errorCorrectionLevel: 'M' });
}
export function invoiceImage(encoded: string) {
  return sharp(Buffer.from(encoded, 'base64'), { limitInputPixels: 16_000_000 })
    .resize({ width: 500, withoutEnlargement: true })
    .png()
    .toBuffer();
}
