import { z } from 'zod';
import { ReceiptPaperSchema } from './receipt-printing.js';
export const PRINT_CATALOGUE = {
  sales: 'Sales receipt',
  check: 'Guest check',
  combined: 'Combined table bill',
  digital: 'Detailed digital receipt',
  vat: 'VAT invoice',
  refund: 'Refund receipt',
  folio: 'Hotel guest folio',
  kot: 'Kitchen order ticket',
  bot: 'Bar order ticket',
  dispatch: 'Delivery dispatch',
  room: 'Room service delivery',
  summary: 'Daily summary',
  reconciliation: 'Payment reconciliation',
  receive: 'Goods received',
  transfer: 'Stock transfer',
  count: 'Stock count',
  waste: 'Wastage record',
} as const;
export type PrintKind = keyof typeof PRINT_CATALOGUE;
export const PrintKindSchema = z.enum(Object.keys(PRINT_CATALOGUE) as [PrintKind, ...PrintKind[]]);
export const fixedSheet = (kind: PrintKind) =>
  ['digital', 'folio', 'reconciliation'].includes(kind);
export const PrintStyleSchema = z
  .object({
    paper: ReceiptPaperSchema.nullable(),
    logo: z.boolean(),
    contact: z.boolean(),
    staff: z.boolean(),
    font: z.enum(['standard', 'large']),
    spacing: z.enum(['tight', 'normal', 'relaxed']),
    footer: z
      .string()
      .trim()
      .max(120)
      .regex(/^[\x20-\x7e\u0080-\uffff]*$/),
    copies: z.number().int().min(1).max(3),
  })
  .strict();
export type PrintStyle = z.infer<typeof PrintStyleSchema>;
export const standardStyle = (kind: PrintKind): PrintStyle => ({
  paper: fixedSheet(kind) ? 'a4' : null,
  logo: !['kot', 'bot'].includes(kind),
  contact: ![
    'kot',
    'bot',
    'summary',
    'reconciliation',
    'count',
    'transfer',
    'receive',
    'waste',
  ].includes(kind),
  staff: true,
  font: 'standard',
  spacing: 'normal',
  copies: 1,
  footer: ['sales', 'check', 'refund', 'combined', 'folio', 'digital', 'vat'].includes(kind)
    ? 'Thank you for choosing us.'
    : '',
});
export const AutomaticPrintSchema = z
  .object({ sales: z.boolean(), kitchen: z.boolean(), bar: z.boolean() })
  .strict();
export const autoDefaults = { sales: true, kitchen: true, bar: true };
export const DocumentDraftSchema = z
  .object({ kind: PrintKindSchema, style: PrintStyleSchema })
  .strict()
  .refine(
    ({ kind, style }) => !fixedSheet(kind) || style.paper === 'a4',
    'This document requires A4',
  );
export const PrintUpdateSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    draft: z.union([
      DocumentDraftSchema,
      z.object({ kind: z.literal('automatic'), style: AutomaticPrintSchema }).strict(),
    ]),
  })
  .strict();
