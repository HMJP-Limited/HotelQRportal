import { AuthLogoWidthSchema } from './brand-identity.js';
import { z } from 'zod';
import { BrandingConfigSchema } from './property.js';
import { BrandIdentitySchema } from './brand-identity.js';
import type { BrandIdentity } from './brand-identity.js';

export const BrandAssetKindSchema = z.enum(['logo', 'logo_dark', 'icon', 'favicon', 'hero']);
export type BrandAssetKind = z.infer<typeof BrandAssetKindSchema>;
export const BRAND_ASSET_GUIDE = {
  logo: {
    title: 'Primary logo',
    size: '3000 × 1000 px',
    advice:
      'Use a transparent PNG with dark lettering for light backgrounds. Keep the logo tightly framed without excessive empty space.',
  },
  logo_dark: {
    title: 'Light logo',
    size: '3000 × 1000 px',
    advice:
      'Use a transparent PNG with light or white lettering for dark backgrounds. If omitted, the primary logo appears on a white backing on dark QR designs.',
  },
  icon: {
    title: 'Brand icon',
    size: '1024 × 1024 px',
    advice: 'Use a square symbol without small text. Leave a little clear space around the mark.',
  },
  favicon: {
    title: 'Favicon',
    size: '512 × 512 px',
    advice:
      'Use a square, simple symbol that stays clear in a browser tab. If omitted, the brand icon is used.',
  },
  hero: {
    title: 'Cover image',
    size: '2400 × 1600 px',
    advice:
      'Use a landscape hotel photograph. Keep important subjects near the centre and avoid text baked into the image.',
  },
} as const;
export const BRAND_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

export const BrandPaletteSchema = z
  .object({
    primaryColor: z.string(),
    primaryForegroundColor: z.string(),
    accentColor: z.string(),
    surfaceColor: z.string(),
  })
  .strict()
  .superRefine((value, context) => {
    const result = BrandingConfigSchema.safeParse(value);
    if (!result.success)
      for (const issue of result.error.issues)
        context.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message });
  });
export const UpdateBrandSettingsSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    identity: BrandIdentitySchema,
    palette: BrandPaletteSchema,
  })
  .strict();
export type UpdateBrandSettings = z.infer<typeof UpdateBrandSettingsSchema>;
export const BrandAssetUploadSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    fileName: z.string().trim().min(1).max(200),
    data: z
      .string()
      .min(4)
      .max(Math.ceil(BRAND_UPLOAD_MAX_BYTES / 3) * 4),
  })
  .strict();
export type BrandAssetUpload = z.infer<typeof BrandAssetUploadSchema>;
export const BrandRevisionSchema = z
  .object({ expectedRevision: z.number().int().nonnegative() })
  .strict();
export interface BrandSettings {
  propertyId: string;
  revision: number;
  identity: BrandIdentity;
  palette: z.infer<typeof BrandPaletteSchema>;
  assets: Array<{
    kind: BrandAssetKind;
    url: string;
    width: number;
    height: number;
    sizeBytes: number;
    fileName: string;
  }>;
  legacyLogoUrl: string | null;
}

export const PublicAuthBrandingSchema = z.object({
  authLogoWidth: AuthLogoWidthSchema,
  hotelName: z.string().min(1),
  revision: z.number().int().nonnegative(),
  logoUrl: z.string().nullable(),
  logoDarkUrl: z.string().nullable(),
  iconUrl: z.string().nullable(),
  faviconUrl: z.string().nullable(),
});
export type PublicAuthBranding = z.infer<typeof PublicAuthBrandingSchema>;
