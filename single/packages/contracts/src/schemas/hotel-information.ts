import { z } from 'zod';
import { BrandIdentitySchema } from './brand-identity.js';
import { ReceiptPrintValuesSchema } from './receipt-printing.js';

export const RecordIdInterval = z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);

export const recordIdDigits = [4, 5, 6, 7, 8, 9, 10, 12] as const;
export const RecordIdDigits = z.literal(recordIdDigits);

export const HotelInformationSchema = z
  .object({
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    name: z.string().trim().min(1).max(160),
    displayName: BrandIdentitySchema.shape.displayName,
    tagline: BrandIdentitySchema.shape.tagline,
    websiteUrl: BrandIdentitySchema.shape.websiteUrl,
    phone: BrandIdentitySchema.shape.phone,
    address: BrandIdentitySchema.shape.address,
    email: BrandIdentitySchema.shape.email,
    recordIdReset: RecordIdInterval.optional(),
    dailyNumberDigits: RecordIdDigits.optional(),
    receiptEmail: z.boolean().default(true),
    receiptPhone: z.boolean().default(true),
    receiptWebsite: z.boolean().default(true),
    registration: ReceiptPrintValuesSchema.shape.registration.default(''),
    invoiceName: z.string().trim().max(160),
    merchantTin: z.string().trim().min(8).max(32).nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    for (const [field, value] of Object.entries(data)) {
      if (typeof value === 'string' && /\p{Cc}/u.test(value))
        ctx.addIssue({ code: 'custom', path: [field], message: 'Use a single line of text.' });
    }
  });
export type HotelInformation = z.infer<typeof HotelInformationSchema>;
