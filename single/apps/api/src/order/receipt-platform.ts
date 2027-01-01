import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import sharp from 'sharp';

// Cache only immutable artwork and font bytes. Never cache a rendered bill.
const assets = new Map<string, Promise<Buffer>>();
function staticAsset(key: string, load: () => Promise<Buffer>) {
  const found = assets.get(key);
  if (found) return found;
  if (assets.size >= 20) assets.delete(assets.keys().next().value!);
  const task = load();
  assets.set(key, task);
  const discard = () => {
    if (assets.get(key) === task) assets.delete(key);
  };
  void task.then((bytes) => {
    if (bytes.byteLength > 2_000_000) discard();
  }, discard);
  return task;
}
export function receiptFont(name: string) {
  return staticAsset('font:' + name, () =>
    readFile(new URL(`../../assets/receipt/${name}.ttf`, import.meta.url)),
  );
}
export function receiptLogo(data: Uint8Array) {
  return staticAsset('logo:' + createHash('sha256').update(data).digest('hex'), () =>
    sharp(data, { limitInputPixels: 16_000_000 })
      .resize({ width: 1200, withoutEnlargement: true })
      .png()
      .toBuffer(),
  );
}
export function thermalLogo(data: Uint8Array) {
  return staticAsset('thermal:' + createHash('sha256').update(data).digest('hex'), () =>
    sharp(data, { limitInputPixels: 16_000_000 }).grayscale().png().toBuffer(),
  );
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
