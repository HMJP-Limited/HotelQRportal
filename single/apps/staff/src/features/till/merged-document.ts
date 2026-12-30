import { api } from '../../lib/api.js';
import { printRule, type CurrencyCode } from '@hotelqr/contracts';
import type { Templates } from '../../desktop/print-template.js';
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
    placedAt?: string;
    priorMinor?: number;
    totalMinor?: number;
    taxMinor?: number;
  }[];
};

export async function mergedPdf(
  r: MergedDocument,
  copy: boolean,
  t: Templates,
  staff: string,
  quantity?: number,
) {
  const { renderLocal, templateFor } = await import('../../desktop/print-template.js');
  const outlet = {
    id: r.outletId,
    propertyId: t.propertyId,
    nameI18n: { en: [...new Set(r.lines.map((l) => l.outlet))].join(' / ') },
  };
  const style = templateFor(t, outlet, 'combined');
  const paid = !!r.collectedAt;
  const amount = (n: number) => r.currency + ' ' + (n / 100).toFixed(2);
  if (!r.lines.length || r.lines.reduce((sum, l) => sum + l.amountMinor, 0) !== r.totalMinor)
    throw Error('Check the merged total before printing.');
  const method =
    r.method === 'manual_pos'
      ? 'POS terminal'
      : r.method === 'manual_transfer'
        ? 'Bank transfer'
        : r.method === 'cash_on_delivery'
          ? 'Cash'
          : r.method;
  const total = String(r.totalMinor);
  const document = await renderLocal(
    {
      ...t,
      documents: t.documents.map((d) =>
        d.kind === 'combined' ? { ...d, copies: quantity ?? d.copies } : d,
      ),
    },
    outlet,
    staff,
    {
      kind: paid ? 'sales' : 'check',
      template: 'combined',
      number: r.batchId,
      at: r.lines.length === 1 ? r.lines[0]?.placedAt : undefined,
      paidAt: r.collectedAt,
      paymentStatus: 'Not paid',
      copy,
      title: paid ? 'Merged payment receipt' : 'Merged guest check',
      badge: paid ? 'Paid' : 'Unpaid',
      currency: r.currency as CurrencyCode,
      notices: [
        paid ? 'Payment received' : 'Unpaid · not proof of payment',
        r.lines.length + ' orders · one payer',
      ],
      items: r.lines.map((l) => ({
        qty: 1,
        name: '#' + l.number + ' · ' + l.outlet,
        price: l.amountMinor,
        options: [],
        notes: [
          l.placedAt
            ? 'Order time · ' + new Date(l.placedAt).toLocaleString('en-GB', { timeZone: t.zone })
            : '',
          l.priorMinor ? 'Previously paid ' + amount(l.priorMinor) : '',
          l.taxMinor !== undefined ? 'VAT included in order ' + amount(l.taxMinor) : '',
        ]
          .filter(Boolean)
          .join(' · '),
      })),
      totals: { itemsSubtotal: total, ofWhichVat: '0', serviceCharge: '0', gratuity: null, total },
      lines: [
        (paid ? 'Paid by ' : 'Payment method · ') + method,
        ...(r.reference ? ['Reference ' + r.reference] : []),
      ],
    },
  );
  return { document, copies: copy ? 1 : (quantity ?? style.copies) };
}
export async function printMerged(r: MergedDocument, copy: boolean, automatic = false) {
  const user = currentUser();
  if (!user) throw Error();
  const t = await api<Templates>('/api/v1/staff/mobile/printing/' + r.outletId + '/templates');
  const paid = !!r.collectedAt,
    kind = paid ? 'merged' : 'mergedCheck';
  const rule = printRule(
    t.rules ?? [],
    kind,
    automatic ? 'automatic' : copy ? 'reprint' : 'manual',
  );
  if (automatic && (!pos || pos.practice || !rule?.copies)) return '';
  if (!pos && rule?.copies === 0) throw Error('Printing disabled at this outlet.');
  const { document, copies } = await mergedPdf(
    r,
    copy,
    t,
    user.name,
    !pos ? rule?.copies : undefined,
  );
  const blob = new Blob([new Uint8Array(document)], { type: 'application/pdf' });
  if (currentUser()?.id !== user.id) throw Error();
  const name = (paid ? 'receipt-' : 'check-') + r.batchId + '.pdf';
  return pos
    ? submitDocument(
        blob,
        name,
        r.outletId,
        user.id,
        r.batchId,
        paid ? 'receipt' : 'check',
        automatic ? 'merged:' + r.batchId : undefined,
        copy,
        t.zone,
        copies,
        kind,
      )
    : browserDocument(blob, name, true);
}
