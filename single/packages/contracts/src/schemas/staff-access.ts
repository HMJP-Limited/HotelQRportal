import { z } from 'zod';
import { QrCardDesignSchema, QR_CARD_DESIGNS } from './qr-design.js';

export const STAFF_ID_DESIGNS = QR_CARD_DESIGNS;
export const StaffIdDesignSchema = QrCardDesignSchema;
export const StaffIdOrientationSchema = z.enum(['portrait', 'landscape']);
export const StaffIdFormatSchema = z.enum(['pdf', 'a4', 'png', 'jpeg', 'svg', 'zip']);
export const StaffIdIssueSchema = z.object({
  label: z.string().trim().min(1).max(80),
  pin: z.string().regex(/^\d{6}$/),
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
