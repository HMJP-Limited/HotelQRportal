import { z } from 'zod';

export const AuthLogoWidthSchema = z.number().int().min(64).max(400).default(156);

export const BrandFontSchema = z.enum(['inter', 'cormorant_garamond']);
export const BRAND_FONTS = {
  inter: 'Inter',
  cormorant_garamond: 'Cormorant Garamond',
} as const;
const optionalHttps = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Use a public HTTPS website address without credentials')
  .nullable();
export const BrandIdentitySchema = z
  .object({
    displayName: z.string().trim().min(1).max(160),
    authLogoWidth: AuthLogoWidthSchema,
    tagline: z.string().trim().max(160).default(''),
    websiteUrl: optionalHttps.default(null),
    email: z.string().trim().email().max(254).nullable().default(null),
    phone: z.string().trim().max(80).default(''),
    address: z.string().trim().max(500).default(''),
    headingFont: BrandFontSchema.default('cormorant_garamond'),
    bodyFont: BrandFontSchema.default('inter'),
  })
  .strict();
export type BrandIdentity = z.infer<typeof BrandIdentitySchema>;
