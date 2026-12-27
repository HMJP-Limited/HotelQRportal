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
// Wide thermal queues such as the XP-80 can clip at 72 mm from the print
// origin even when the spooler accepts a page as wide as the physical roll.
export function receiptPrintWidthMm(paper: ReceiptPaper): number {
  const { thermal, widthMm } = RECEIPT_PAPERS[paper];
  return thermal ? Math.min(widthMm, 72) : widthMm;
}

export const ReceiptPrintValuesSchema = z
  .object({
    registration: z
      .string()
      .trim()
      .max(64)
      .regex(/^[A-Za-z0-9 ./-]*$/)
      .optional(),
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

export const DigitalReceiptDetailsSchema = z.object({
  staffName: z.string().optional(),
  receiptPhone: z.boolean().optional(),
  receiptEmail: z.boolean().optional(),
  receiptWebsite: z.boolean().optional(),
  subtotal: z.string(),
  status: z.string(),
  vat: z.string(),
  outlet: z.string(),
  destination: z.string(),
  date: z.string().nullable(),
  customer: z.string().nullable().optional(),
  items: z.array(z.object({ unit: z.string(), modifiers: z.array(z.string()).optional() })),
  payments: z.array(
    z.object({
      method: z.string(),
      amount: z.string(),
      currency: z.string(),
      time: z.string().nullable(),
      reference: z.string().optional(),
      sender: z.string().optional(),
      transferReference: z.string().optional(),
      tendered: z.string().nullable(),
      change: z.string().nullable(),
    }),
  ),
  posted: z.string(),
  refunded: z.string(),
  outstanding: z.string(),
  promotion: z.string(),
  promotionName: z.string().optional(),
  discount: z.string(),
  adjustment: z.string(),
  total: z.string(),
});

// Allowlist the fields that can leave the hotel on the customer receipt endpoint.
export const CustomerReceiptSchema = z.object({
  printing: ReceiptPrintValuesSchema,
  document: DigitalReceiptDetailsSchema,
  vatAvailable: z.boolean(),
  order: z.object({
    number: z.string(),
    dailyNumber: z
      .string()
      .regex(/^[0-9]{4,12}$/)
      .optional(),
    currency: z.string().length(3),
    items: z.array(
      z.object({
        name: z.string(),
        quantity: z.number(),
        lineMinor: z.string(),
        notes: z.string().nullish(),
      }),
    ),
    totalsMinor: z.object({
      serviceCharge: z.string(),
      gratuity: z.string().nullish(),
      ofWhichVat: z.string(),
      total: z.string(),
    }),
  }),
});
