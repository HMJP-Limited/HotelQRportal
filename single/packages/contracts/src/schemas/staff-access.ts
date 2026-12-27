import { z } from 'zod';

// Independently versioned staff ID catalogue. Existing IDs remain compatible.
export const STAFF_ID_DESIGNS = [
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
export const StaffIdDesignSchema = z.enum([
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
export const StaffIdOrientationSchema = z.enum(['portrait', 'landscape']);
export const StaffIdFormatSchema = z.enum(['pdf', 'a4', 'png', 'jpeg', 'svg', 'zip']);
export const StaffIdIssueSchema = z.object({
  label: z.string().trim().min(1).max(80),
  pin: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  expiresAt: z.string().datetime(),
  design: StaffIdDesignSchema.default('signature_evergreen'),
  orientation: StaffIdOrientationSchema.default('portrait'),
  replaceBadgeId: z.string().uuid().optional(),
});
export type StaffIdIssue = z.infer<typeof StaffIdIssueSchema>;
export const StaffIdExportSchema = z.object({
  badgeIds: z.array(z.string().uuid()).min(1).max(30),
  format: StaffIdFormatSchema.default('pdf'),
  side: z.enum(['front', 'back', 'both']).default('both'),
});
export type StaffIdExport = z.infer<typeof StaffIdExportSchema>;
export const StaffBadgePinSchema = z.object({
  pin: z.string().regex(/^\d{6}$/),
  reason: z.string().trim().min(8).max(500),
});
const domains = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/),
  )
  .max(30);
export const CorporateSsoProviderSchema = z.enum(['entra', 'google', 'okta', 'oidc']);
export const CorporateSsoConfigSchema = z.object({
  enabled: z.boolean(),
  provider: CorporateSsoProviderSchema,
  label: z.string().trim().min(1).max(80),
  issuer: z.string().trim().url().max(500),
  clientId: z.string().trim().min(1).max(500),
  clientSecret: z.string().min(8).max(4096).optional(),
  allowedEmailDomains: domains.min(1),
  autoProvision: z.boolean().default(false),
  defaultRole: z.enum(['front_desk', 'waiter', 'kitchen', 'bar', 'runner']).default('front_desk'),
});
export type CorporateSsoConfig = z.infer<typeof CorporateSsoConfigSchema>;
export const StaffBadgePolicySchema = z.object({ enabled: z.boolean() });
export const ChangeOwnBadgePinSchema = z.object({
  currentPin: z.string().regex(/^\d{6}$/),
  newPin: z.string().regex(/^\d{6}$/),
});
