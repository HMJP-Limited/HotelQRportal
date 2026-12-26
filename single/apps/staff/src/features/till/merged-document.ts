import { pos } from '../../desktop/bridge.js';
import { currentUser } from '../../lib/auth.js';
import { browserDocument, submitDocument } from '../assisted-orders/order-document.js';

export type MergedDocument = {
  batchId: string;
  hotel?: string;
  zone?: string;
  currency: string;
  method: string;
  reference?: string;
  totalMinor: number;
  collectedAt?: string;
  outletId: string;
  lines: {
    number: string;
    amountMinor: number;
    outlet: string;
    priorMinor?: number;
    totalMinor?: number;
    taxMinor?: number;
  }[];
};
export async function printMerged(r: MergedDocument, copy: boolean) {
  const operator = currentUser()?.id;
  if (!operator) throw Error();
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const amount = (value: number) => (value / 100).toFixed(2);
  const rows: { label: string; value: string; strong: boolean }[] = [];
  const add = (label: string, value = '', strong = false) => {
    const clean = label.normalize('NFKD').replace(/[^ -~]/g, '');
    const font = strong ? bold : regular;
    let part = '';
    for (const c of clean) {
      if (font.widthOfTextAtSize(part + c, 9) > 196) {
        rows.push({ label: part, value: '', strong });
        part = '';
      }
      part += c;
    }
    if (value && font.widthOfTextAtSize(part + '   ' + value, 9) > 196) {
      rows.push({ label: part, value: '', strong });
      part = '';
    }
    rows.push({ label: part, value, strong });
  };
  const paid = !!r.collectedAt;
  add(r.hotel || 'LadyLynx POS', '', true);
  add(
    paid ? (copy ? 'COPY / PAYMENT RECEIPT' : 'PAYMENT RECEIPT') : 'GUEST CHECK / UNPAID',
    '',
    true,
  );
  if (r.collectedAt) add(new Date(r.collectedAt).toLocaleString('en-GB', { timeZone: r.zone }));
  add('Check ' + r.batchId);
  add(
    r.method === 'manual_pos' ? 'POS' : r.method === 'manual_transfer' ? 'Bank transfer' : 'Cash',
    r.currency,
  );
  if (r.reference) add('Ref ' + r.reference);
  for (const line of r.lines) {
    add('');
    add(line.outlet);
    add('#' + line.number, amount(line.amountMinor), true);
    if (line.priorMinor) add('Previously paid', amount(line.priorMinor));
    if (line.taxMinor !== undefined) add('VAT included in order', amount(line.taxMinor));
  }
  add('');
  add(paid ? 'TOTAL PAID' : 'TOTAL DUE', r.currency + ' ' + amount(r.totalMinor), true);
  add(r.lines.length + ' orders / one payer');
  add(paid ? 'Keep for your records.' : 'Confirm the final balance before payment.');
  // 80 mm thermal paper, with a bounded page height for the desktop driver.
  for (let i = 0; i < rows.length; i += 64) {
    const lines = rows.slice(i, i + 64),
      height = lines.length * 13 + 34;
    const page = pdf.addPage([226, height]);
    lines.forEach(({ label, value, strong }, k) => {
      const font = strong ? bold : regular,
        y = height - 22 - 13 * k;
      page.drawText(label, { font, size: 9, x: 14, y });
      if (value)
        page.drawText(value, { font, size: 9, x: 212 - font.widthOfTextAtSize(value, 9), y });
    });
  }
  const blob = new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
  if (currentUser()?.id !== operator) throw Error();
  const name = (paid ? 'receipt-' : 'check-') + r.batchId + '.pdf';
  return pos
    ? submitDocument(
        blob,
        name,
        r.outletId,
        operator,
        r.batchId,
        paid ? 'receipt' : 'check',
        undefined,
        copy,
        r.zone,
      )
    : browserDocument(blob, name, true);
}
