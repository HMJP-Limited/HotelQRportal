import { decodeFromBase64DataUri } from 'pdf-lib';
import compact400 from '../../../api/assets/receipt/compact-400.ttf?inline';
import compact500 from '../../../api/assets/receipt/compact-500.ttf?inline';
import inter400 from '../../../api/assets/receipt/inter-400.ttf?inline';
import inter500 from '../../../api/assets/receipt/inter-500.ttf?inline';
const fonts: Record<string, string> = {
  'compact-400': compact400,
  'compact-500': compact500,
  'inter-400': inter400,
  'inter-500': inter500,
};
const decoded = new Map<string, Uint8Array>();
export function receiptFont(name: string) {
  const bytes = decoded.get(name) ?? decodeFromBase64DataUri(fonts[name]);
  decoded.set(name, bytes);
  return bytes;
}
export function thermalLogo(data: Uint8Array) {
  return data;
}
export function receiptCode(): never {
  throw Error('Verification codes require a server-issued document');
}
export const invoiceImage = receiptCode;
