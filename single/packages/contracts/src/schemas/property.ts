import { PaymentMethodSchema, TransferAccountSchema } from './checkout-methods.js';
import { z } from '../zod.js';
import { CurrencyCodeSchema } from './money.js';
import { BrandIdentitySchema } from './brand-identity.js';
import { GuestExperienceConfigSchema, GuestPresentationSchema } from './guest-presentation.js';

const HexColourSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const AssetUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => {
      const protocol = new URL(value).protocol;
      return protocol === 'https:' || protocol === 'http:';
    },
    { message: 'Asset URLs must use HTTP or HTTPS' },
  );

function relativeLuminance(hex: string) {
  const weights = [0.2126, 0.7152, 0.0722] as const;
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  return channels
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * (weights[index] ?? 0), 0);
}

function contrast(left: string, right: string) {
  const values = [relativeLuminance(left), relativeLuminance(right)].sort((a, b) => b - a);
  return ((values[0] ?? 0) + 0.05) / ((values[1] ?? 0) + 0.05);
}

export const BrandingConfigSchema = z
  .object({
    logoUrl: AssetUrlSchema.nullable().default(null),
    heroImageUrl: AssetUrlSchema.nullable().default(null),
    logoDarkUrl: AssetUrlSchema.nullable().optional(),
    iconUrl: AssetUrlSchema.nullable().optional(),
    faviconUrl: AssetUrlSchema.nullable().optional(),
    brandKit: BrandIdentitySchema.optional(),
    guestExperience: GuestExperienceConfigSchema.optional(),
    primaryColor: HexColourSchema.default('#155e45'),
    primaryForegroundColor: HexColourSchema.default('#ffffff'),
    accentColor: HexColourSchema.default('#b8832f'),
    surfaceColor: HexColourSchema.default('#f3f1e9'),
  })
  .superRefine((value, context) => {
    if (contrast(value.primaryColor, value.primaryForegroundColor) < 4.5) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['primaryForegroundColor'],
        message: 'Primary foreground contrast must be at least 4.5:1',
      });
    }
    if (contrast(value.surfaceColor, '#17211b') < 4.5) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['surfaceColor'],
        message: 'Surface contrast with body text must be at least 4.5:1',
      });
    }
  });
export type BrandingConfig = z.infer<typeof BrandingConfigSchema>;

export const CurrencyDisplayInputSchema = z.object({
  rates: z
    .partialRecord(CurrencyCodeSchema, z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/))
    .refine((rates) => Object.values(rates).every((rate) => Number(rate) > 0), {
      message: 'Every display rate must be positive',
    }),
});
export type CurrencyDisplayInput = z.infer<typeof CurrencyDisplayInputSchema>;

export const CurrencyDisplayConfigSchema = CurrencyDisplayInputSchema.extend({
  updatedAt: z.string().datetime(),
});
export type CurrencyDisplayConfig = z.infer<typeof CurrencyDisplayConfigSchema>;

export const GuestPropertyContextSchema = z.object({
  propertyId: z.string().uuid(),
  propertyName: z.string().min(1),
  checkoutMethods: PaymentMethodSchema.array().optional(),
  posCollection: z.enum(['at_delivery', 'at_cashier']).nullable().optional(),
  transferAccount: TransferAccountSchema.nullable().optional(),
  outletName: z.string().optional(),
  allergensEnabled: z.boolean().default(true),
  locale: z.string().min(2),
  baseCurrency: CurrencyCodeSchema,
  displayCurrency: CurrencyCodeSchema,
  displayRate: z.string(),
  displayRateUpdatedAt: z.string().datetime().nullable(),
  displayCurrencies: z.array(CurrencyCodeSchema),
  reservationHandoffAvailable: z.boolean(),
  branding: BrandingConfigSchema,
  presentation: GuestPresentationSchema.optional(),
  location: z
    .object({ type: z.enum(['room', 'table', 'outlet']), label: z.string().min(1) })
    .optional(),
});
export type GuestPropertyContext = z.infer<typeof GuestPropertyContextSchema>;
