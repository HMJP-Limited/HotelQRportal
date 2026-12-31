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

// Physical printing is distinct from previews, downloads and payment state.
export const OUTLET_DOCUMENTS = {
  ...PRINT_CATALOGUE,
  merged: 'Merged payment receipt',
  mergedCheck: 'Merged guest check',
  breakfast: 'Breakfast daily summary I + II',
  breakfastPeriod: 'Breakfast period and exceptions',
  stockWorksheet: 'Stock taking worksheet',
  worksheet: 'Breakfast worksheet',
  items: 'Items sold report',
  pending: 'Unpaid report',
  payments: 'Payment report',
  orders: 'Order report',
};
export type OutletDocument = keyof typeof OUTLET_DOCUMENTS;
export const printEvents = ['manual', 'automatic', 'reprint'] as const;
export type PrintEvent = (typeof printEvents)[number];
export function supportsAutomatic(kind: OutletDocument) {
  return ['sales', 'merged', 'kot', 'bot'].includes(kind);
}
const Queue = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^\\/\p{Cc}]+$/u)
  .refine(
    (v) => !/(?:^fax$|onenote|print to pdf|xps document|portprompt|file:)/i.test(v),
    'Choose a physical printer',
  );
export const OutletRuleSchema = z
  .object({
    kind: z.enum(Object.keys(OUTLET_DOCUMENTS) as [OutletDocument, ...OutletDocument[]]),
    event: z.enum(printEvents),
    copies: z.number().int().min(0).max(3),
    printer: Queue.nullable(),
    gateway: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,64}$/)
      .nullable(),
  })
  .strict()
  .refine(
    (r) => r.event !== 'automatic' || supportsAutomatic(r.kind),
    'Unsupported automatic event',
  )
  .refine(
    (r) => !r.gateway || (r.event === 'automatic' && ['kot', 'bot'].includes(r.kind)),
    'Gateway requires a preparation ticket',
  )
  .refine(
    (r) => r.copies > 0 || (!r.printer && !r.gateway),
    'Disabled documents have no destination',
  );
export type OutletRule = z.infer<typeof OutletRuleSchema>;
export const OutletRulesSchema = z
  .array(OutletRuleSchema)
  .max(100)
  .refine(
    (rows) => new Set(rows.map((r) => r.kind + ':' + r.event)).size === rows.length,
    'Duplicate document and event',
  );
export function printRule(rows: OutletRule[], kind: string, event: PrintEvent) {
  return rows.find((r) => r.kind === kind && r.event === event);
}
