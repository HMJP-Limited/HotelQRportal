import { z } from 'zod';

export const QrCardDesignSchema = z.enum([
  'signature_evergreen',
  'ivory_editorial',
  'midnight_brass',
  'sage_retreat',
  'poolside_azure',
  'champagne_deco',
  'terracotta_courtyard',
  'gallery_minimal',
  'burgundy_reserve',
  'asaba_mosaic',
  'cobalt_atelier',
  'dew_afterglow',
  'rose_quartz',
  'monochrome_studio',
  'palm_pavilion',
]);
export type QrCardDesign = z.infer<typeof QrCardDesignSchema>;
export const QR_CARD_DESIGNS = [
  {
    id: 'signature_evergreen',
    name: 'Signature Evergreen',
    description: 'Forest green, ivory and brass',
    colour: '#0b342f',
  },
  {
    id: 'ivory_editorial',
    name: 'Ivory Editorial',
    description: 'Warm ivory and expressive serif typography',
    colour: '#f3efe6',
  },
  {
    id: 'midnight_brass',
    name: 'Midnight Brass',
    description: 'Midnight green and a brass arch',
    colour: '#101f1d',
  },
  {
    id: 'sage_retreat',
    name: 'Sage Retreat',
    description: 'Soft sage and botanical linework',
    colour: '#e8eee2',
  },
  {
    id: 'poolside_azure',
    name: 'Poolside Azure',
    description: 'Deep teal and a flowing wave',
    colour: '#0a4854',
  },
  {
    id: 'champagne_deco',
    name: 'Champagne Deco',
    description: 'Champagne, brass and architectural geometry',
    colour: '#f1e6d0',
  },
  {
    id: 'terracotta_courtyard',
    name: 'Terracotta Courtyard',
    description: 'Burnt clay, warm cream and soft curves',
    colour: '#87442f',
  },
  {
    id: 'gallery_minimal',
    name: 'Gallery Minimal',
    description: 'Ink, white and graphic typography',
    colour: '#18211d',
  },
  {
    id: 'burgundy_reserve',
    name: 'Burgundy Reserve',
    description: 'Deep wine, ivory and fine brass details',
    colour: '#492536',
  },
  {
    id: 'asaba_mosaic',
    name: 'Asaba Mosaic',
    description: 'Forest green, cream and an original geometric border',
    colour: '#0b342f',
  },
  {
    id: 'cobalt_atelier',
    name: 'Cobalt Atelier',
    description: 'Cobalt blue, porcelain and citron with bold typography',
    colour: '#294ce9',
  },
  {
    id: 'dew_afterglow',
    name: 'Dew Afterglow',
    description: 'Midnight indigo, teal and a soft atmospheric glow',
    colour: '#101c35',
  },
  {
    id: 'rose_quartz',
    name: 'Rose Quartz',
    description: 'Cherry, soft blush and a sculpted QR window',
    colour: '#842c43',
  },
  {
    id: 'monochrome_studio',
    name: 'Monochrome Studio',
    description: 'Carbon, chalk and citron with graphic typography',
    colour: '#181c1a',
  },
  {
    id: 'palm_pavilion',
    name: 'Palm Pavilion',
    description: 'Mint, deep forest and apricot with palm linework',
    colour: '#dfefe5',
  },
] as const;

export const QrDesignSettingsSchema = z.object({
  propertyId: z.string().uuid(),
  activeDesign: QrCardDesignSchema,
  revision: z.number().int().nonnegative(),
});
export type QrDesignSettings = z.infer<typeof QrDesignSettingsSchema>;
export const UpdateQrDesignSchema = z
  .object({
    design: QrCardDesignSchema,
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type UpdateQrDesign = z.infer<typeof UpdateQrDesignSchema>;
export const QrDesignPreviewQuerySchema = z
  .object({
    design: QrCardDesignSchema,
    type: z.enum(['room', 'table']).default('room'),
  })
  .strict();
export type QrDesignPreviewQuery = z.infer<typeof QrDesignPreviewQuerySchema>;
export const QrDesignPreviewSchema = z.object({
  design: QrCardDesignSchema,
  svg: z.string().max(1_000_000),
});
export type QrDesignPreview = z.infer<typeof QrDesignPreviewSchema>;

export const QrPaperSizeSchema = z.enum(['a4', 'a5', 'a6']);
export type QrPaperSize = z.infer<typeof QrPaperSizeSchema>;
export const QR_PAPER_SIZES = {
  a4: { widthMm: 210, heightMm: 297, label: 'A4 (210 × 297 mm)' },
  a5: { widthMm: 148, heightMm: 210, label: 'A5 (148 × 210 mm)' },
  a6: { widthMm: 105, heightMm: 148, label: 'A6 (105 × 148 mm)' },
} as const;
export const QrExportFormatSchema = z.enum(['pdf', 'png', 'jpeg', 'svg']);
export type QrExportFormat = z.infer<typeof QrExportFormatSchema>;
// A4 width at 600 dpi. Preserve the artwork's portrait aspect ratio.
export const QR_IMAGE_EXPORT = { width: 4961, height: 6993, dpi: 600 } as const;

export const QrExportQuerySchema = z
  .object({
    outletId: z.string().uuid(),
    tokenIds: z
      .string()
      .max(18_500)
      .transform((value) => value.split(','))
      .pipe(
        z
          .array(z.string().uuid())
          .min(1)
          .max(500)
          .refine((ids) => new Set(ids).size === ids.length, 'Duplicate cards are not allowed'),
      ),
    format: QrExportFormatSchema.default('pdf'),
    paperSize: QrPaperSizeSchema.default('a4'),
  })
  .strict();
export type QrExportQuery = z.infer<typeof QrExportQuerySchema>;
export const QrPdfQuerySchema = QrExportQuerySchema.extend({
  format: z.literal('pdf').default('pdf'),
});
