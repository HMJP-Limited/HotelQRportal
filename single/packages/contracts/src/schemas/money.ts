import { z } from '../zod.js';

/**
 * Money is integer minor units (kobo for NGN), never float.
 * See `07-data-model.md` §9 and `NFR-DESIGN-003`.
 * `text`-typed strings keep the value lossless over JSON; the client formats.
 */
export const CurrencyCodeSchema = z.enum(['NGN', 'USD', 'EUR', 'GBP', 'GHS', 'KES', 'ZAR']);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const MoneyMinorSchema = z
  .string()
  .regex(/^\d+$/, 'money must be a non-negative integer minor unit string')
  .max(18);
export type MoneyMinor = z.infer<typeof MoneyMinorSchema>;

export const MoneyMinorNullableSchema = MoneyMinorSchema.nullable();

/** VAT disclosure — `of which VAT` per `FR-CO-003`. Never added to total. */
export const VatRateSchema = z.number().min(0).max(1);
export const ServiceChargeRateSchema = z.number().min(0).max(1);

export const TotalsMinorSchema = z.object({
  itemsSubtotal: MoneyMinorSchema,
  ofWhichVat: MoneyMinorSchema,
  serviceCharge: MoneyMinorSchema,
  gratuity: MoneyMinorSchema.nullable(),
  total: MoneyMinorSchema,
}) satisfies z.ZodType<unknown>;
export type TotalsMinor = z.infer<typeof TotalsMinorSchema>;

export const CurrencyAmountSchema = z.object({
  amountMinor: MoneyMinorSchema,
  currency: CurrencyCodeSchema,
});
export type CurrencyAmount = z.infer<typeof CurrencyAmountSchema>;
