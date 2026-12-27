import fonts from '../.expo/receipt-fonts.js';
import { toByteArray } from 'base64-js';
export function receiptFont(name: string) {
  return toByteArray(fonts[name]!);
}
// Thermal artwork was converted by the same API that prepared the colour logo.
export function thermalLogo(data: Uint8Array) {
  return data;
}
export function receiptCode(): never {
  throw Error('Verification codes require a server-issued document');
}
export const invoiceImage = receiptCode;
