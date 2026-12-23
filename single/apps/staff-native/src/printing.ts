import { fromByteArray } from 'base64-js';
import type { scope } from './policy';

export const documents = {
  auto: 'Automatic bill or receipt',
  check: 'Guest check',
  sales: 'Sales receipt',
  vat: 'VAT invoice',
  digital: 'Digital receipt',
  refund: 'Refund receipt',
  kot: 'Kitchen ticket',
  bot: 'Bar ticket',
  reconciliation: 'Reconciliation',
};
export type Kind = keyof typeof documents;
export type Route = 'receipt' | 'kitchen' | 'bar';
export type Output = 'print' | 'share' | 'preview' | 'system' | 'save';
export const additional = {
  dispatch: 'Delivery slip',
  room: 'Room delivery',
  receive: 'Goods received',
  transfer: 'Stock transfer',
  count: 'Stock count',
  waste: 'Wastage',
  combined: 'Combined bill',
  folio: 'Guest folio',
  summary: 'Daily summary',
};
export type Extra = keyof typeof additional;
export type Job = {
  id: string;
  at: number;
  ref: string;
  kind: Kind | Extra;
  orderId: string;
  reason?: string;
  route: string;
  state: string;
  event?: string;
  prepareMs?: number;
  elapsedMs?: number;
  incoming?: string;
  resolution?: string;
  tracked?: boolean;
  copies?: number;
};
export type FileData = {
  paper?: string;
  reserved?: boolean;
  marked?: boolean;
  copies?: number;
  uri: string;
  orderId?: string;
  kind?: Kind;
  at?: number;
};
export function kinds(access: ReturnType<typeof scope>) {
  const leader = access.has('manager', 'property_admin');
  const sale = access.pages.some((p) => p.to === '/assisted-orders');
  return (Object.keys(documents) as Kind[]).filter((k) =>
    k === 'kot'
      ? leader || access.has('kitchen')
      : k === 'bot'
        ? leader || access.has('bar')
        : k === 'reconciliation'
          ? leader || access.has('accountant')
          : sale,
  );
}
export function routeFor(kind: Kind): Route {
  return kind === 'kot' ? 'kitchen' : kind === 'bot' ? 'bar' : 'receipt';
}
export const sheets = ['a4', 'a5', 'letter'];
export const forcedA4 = (kind: Kind) => kind === 'digital' || kind === 'reconciliation';
export function printPath(
  outlet: string,
  ref: string,
  kind: Kind = 'auto',
  paper = '',
  copy = false,
  printing = false,
) {
  const name = ref.trim();
  if (!name || name.length > 100 || name.includes('..')) throw Error('Check the order number.');
  const size = forcedA4(kind) ? 'a4' : paper;
  const args = [
    kind !== 'auto' && 'document=' + kind,
    size && 'paper=' + size,
    copy && 'reprint=1',
    printing && 'print=1',
  ]
    .filter(Boolean)
    .join('&');
  return (
    '/staff/assisted-orders/outlets/' +
    outlet +
    '/print/' +
    encodeURIComponent(name) +
    (args ? '?' + args : '')
  );
}
export function dataUrl(bytes: ArrayBuffer, ext = 'pdf') {
  return (
    'data:application/' +
    (ext === 'pdf' ? 'pdf' : 'vnd.openxmlformats-officedocument.spreadsheetml.sheet') +
    ';base64,' +
    fromByteArray(new Uint8Array(bytes))
  );
}
export function splitCheckout(width: number, layout: string) {
  return layout !== 'mobile' && width >= (layout === 'auto' ? 760 : 680);
}
export function printKey(orderId: string, kind: Job['kind']) {
  return 'issued:' + JSON.stringify([kind, orderId]);
}
export function cacheSettings(input?: { hours?: number; limit?: number }) {
  return {
    hours: [1, 4, 8, 12, 24].includes(input?.hours ?? 0) ? input!.hours! : 8,
    limit: [0, 12, 25, 50, 100, 250].includes(input?.limit ?? -1) ? input!.limit! : 12,
  };
}
export function isCopy(jobs: Job[], orderId: string, kind: Job['kind']) {
  return jobs.some(
    (j) =>
      j.orderId === orderId &&
      j.kind === kind &&
      !['Cancelled', 'Width mismatch'].includes(j.state),
  );
}
export function reprintStamp(timeZone: string, at: number) {
  if (typeof timeZone !== 'string' || !timeZone)
    throw Error('Reconnect to confirm the hotel time zone before reprinting.');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
    .format(at)
    .replace(/[\u202f\u00a0]/g, ' ');
}
export async function savedCopy(file: FileData, timeZone: string, at: number, offline = true) {
  const stamp = reprintStamp(timeZone, at);
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(file.uri);
  // The server collates entire documents. Keep every page of just one set.
  const sets = file.copies ?? 1;
  if (!Number.isInteger(sets) || sets < 1 || sets > 3 || pdf.getPageCount() % sets !== 0)
    throw Error('Verify the print service before retrying');
  const pages = pdf.getPageCount() / sets;
  for (let i = pdf.getPageCount() - 1; i >= pages; i--) pdf.removePage(i);
  for (const p of pdf.getPages()) {
    const { height, width } = p.getSize();
    p.setSize(width, height + 18);
    p.drawText((offline ? 'REPRINT / OFFLINE  ' : 'REPRINT  ') + stamp, {
      x: 6,
      y: height + 5,
      size: 7,
    });
  }
  return dataUrl((await pdf.save()).slice().buffer);
}

// Match RC31. PDF coordinates start at the bottom, so extending the media box
// leaves all prices and barcodes at their original physical dimensions.
export async function rollClearance(uri: string) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(uri, { updateMetadata: false });
  let changed = false;
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    if (width >= 4.2 * 72) continue;
    page.setSize(width, height + (3 * 72) / 25.4);
    changed = true;
  }
  return changed ? pdf.saveAsBase64({ dataUri: true }) : uri;
}
