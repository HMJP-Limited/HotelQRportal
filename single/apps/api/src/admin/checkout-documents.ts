import { z } from 'zod';
import { standardStyle } from '@hotelqr/contracts';
import { letterhead, sheet, type SheetRow } from '../printer/sheet.js';
import { receiptMoney } from '../order/receipt-pdf.js';
import { requireThat, type Ctx } from '../foundation/model.js';
import { rule } from '../foundation/registration-gate.js';
import { ForbiddenException } from '@nestjs/common';
const kinds = ['Folio', 'Receipt', 'Invoice'] as const;
export const checkoutInput = z.union([
  z.strictObject({ booking: z.uuid(), op: z.literal('list') }),
  z.strictObject({
    booking: z.uuid(),
    op: z.literal('issue'),
    kind: z.enum(kinds),
    paper: z.enum(['a4', '80mm', '58mm']),
    serial: z.number().int().positive(),
  }),
]);
type Snapshot = {
  reference: string;
  number: string;
  arrival: string;
  base: { currency: string; accommodation: number; other: number };
  charges: { number: string; value: number }[];
  total: number;
  company: number;
  payments: { kind: string; day: string; amount: number }[];
};
export async function checkoutDocuments(
  c: Ctx,
  x: z.infer<typeof checkoutInput>,
  can: (right: string) => boolean,
) {
  const { p, tx, who } = c;
  const policy = rule(c, 'documents');
  if (!can('view') || !can('documents') || !policy.enabled) throw new ForbiddenException();
  const [event] = await tx.$queryRaw<
    { snapshot: Snapshot; departed: Date }[]
  >`select snapshot,departed from checkout_events where property_id=${p} and booking=${x.booking} and snapshot ? 'reference'`;
  requireThat(event, 'No final reception statement available.');
  const s = event.snapshot;
  const issued = await tx.$queryRaw<
    { kind: string; n: number }[]
  >`select kind,max(serial) n from checkout_documents where property_id=${p} and booking=${x.booking} group by kind`;
  const options = kinds
    .map((kind) => ({ kind, serial: 1 + (issued.find((i) => i.kind === kind)?.n ?? 0) }))
    .filter(
      (o) =>
        (o.serial === 1 || (policy.copies && can('copy'))) &&
        (o.kind !== 'Invoice' || (policy.invoice && can('invoice') && !s.company)) &&
        (o.kind !== 'Receipt' || s.total > s.company),
    );
  if (x.op === 'list') return { options };
  if (!options.some((o) => o.kind === x.kind && x.serial === o.serial))
    throw new ForbiddenException('Refresh available documents.');
  const { kind, serial, paper } = x;
  const title = (serial > 1 ? 'COPY ' + (serial - 1) + ' · ' : '') + 'Guest ' + kind;
  const money = (n: number) => receiptMoney(String(n), s.base.currency);
  const rows: SheetRow[] = [
    ['Room ' + s.number, s.arrival],
    ['Departed', event.departed.toLocaleDateString('en-GB', { timeZone: c.zone })],
    ['Accommodation', money(s.base.accommodation)],
    ['Extras', money(s.base.other)],
  ];
  for (const charge of s.charges)
    if (charge.value) rows.push(['Order ' + charge.number, money(charge.value)]);
  rows.push(['Total', money(s.total), 'total']);
  for (const payment of s.payments)
    rows.push([payment.day + ' ' + payment.kind, money(payment.amount)]);
  if (s.company) rows.push(['Company billing', money(s.company)]);
  rows.push(
    ['Net received', money(s.total - s.company), 'total'],
    ['Guest balance', money(0), 'total'],
  );
  if (kind === 'Invoice')
    rows.push(['Guest account only. See separate fiscal records.', undefined, 'note']);
  const pdf = await sheet(
    await letterhead(tx, p),
    'folio',
    { ...standardStyle('folio'), paper },
    s.reference,
    rows,
    false,
    title,
  );
  await tx.$executeRaw`insert into checkout_documents(property_id,booking,kind,serial,actor,paper) values(${p},${x.booking},${kind},${serial},${who},${paper})`;
  await tx.auditLog.create({
    data: {
      actorType: 'staff',
      actorId: who,
      propertyId: p,
      action: 'checkout.issue',
      targetType: 'booking',
      targetId: x.booking,
      after: { kind, serial, paper },
    },
  });
  return { title, pdf: Buffer.from(pdf).toString('base64') };
}
