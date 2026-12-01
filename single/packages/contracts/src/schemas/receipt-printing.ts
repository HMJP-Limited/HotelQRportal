import { z } from 'zod';

/** Receipt-only catalogue and dimensions. Never reuse QR, badge or report settings. */
export const ReceiptDesignSchema = z.enum([
  'classic',
  'signature',
  'minimal',
  'ledger',
  'compact',
  'heritage',
]);
export type ReceiptDesign = z.infer<typeof ReceiptDesignSchema>;
export const RECEIPT_DESIGNS = [
  {
    id: 'classic',
    name: 'Grand Classic',
    description: 'Centred hotel identity and a balanced order summary.',
  },
  {
    id: 'signature',
    name: 'Signature Hotel',
    description: 'A refined masthead with a prominent receipt reference.',
  },
  {
    id: 'minimal',
    name: 'Pure Minimal',
    description: 'Clean typography, generous spacing and discreet rules.',
  },
  {
    id: 'ledger',
    name: 'Business Ledger',
    description: 'Structured information panels for clear reconciliation.',
  },
  {
    id: 'compact',
    name: 'Compact POS',
    description: 'A shorter header for fast, everyday counter printing.',
  },
  {
    id: 'heritage',
    name: 'Heritage Frame',
    description: 'Fine double rules and a formal hotel heading.',
  },
] as const;

export const ReceiptPaperSchema = z.enum(['58mm', '76mm', '80mm', 'a5', 'a4', 'letter']);
export type ReceiptPaper = z.infer<typeof ReceiptPaperSchema>;
export const RECEIPT_PAPERS = {
  '58mm': { label: '58 mm thermal roll', widthMm: 58, heightMm: null, thermal: true },
  '76mm': { label: '76 mm POS roll', widthMm: 76, heightMm: null, thermal: true },
  '80mm': { label: '80 mm thermal roll', widthMm: 80, heightMm: null, thermal: true },
  a5: { label: 'A5 · 148 × 210 mm', widthMm: 148, heightMm: 210, thermal: false },
  a4: { label: 'A4 · 210 × 297 mm', widthMm: 210, heightMm: 297, thermal: false },
  letter: { label: 'US Letter · 8.5 × 11 in', widthMm: 215.9, heightMm: 279.4, thermal: false },
} as const;
export const ReceiptPrintValuesSchema = z
  .object({
    design: ReceiptDesignSchema,
    paper: ReceiptPaperSchema,
    thermalMarginMm: z.number().int().min(2).max(6),
  })
  .strict();
export type ReceiptPrintValues = z.infer<typeof ReceiptPrintValuesSchema>;
export const DEFAULT_RECEIPT_PRINT: ReceiptPrintValues = {
  design: 'classic',
  paper: 'a4',
  thermalMarginMm: 3,
};
export const ReceiptPrintSettingsSchema = ReceiptPrintValuesSchema.extend({
  propertyId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
});
export type ReceiptPrintSettings = z.infer<typeof ReceiptPrintSettingsSchema>;
export const UpdateReceiptPrintSchema = ReceiptPrintValuesSchema.extend({
  expectedRevision: z.number().int().nonnegative(),
});
export type UpdateReceiptPrint = z.infer<typeof UpdateReceiptPrintSchema>;
export const ReceiptPreviewQuerySchema = ReceiptPrintValuesSchema.extend({
  thermalMarginMm: z.coerce.number().int().min(2).max(6).default(3),
});
export type ReceiptPreviewQuery = z.infer<typeof ReceiptPreviewQuerySchema>;
