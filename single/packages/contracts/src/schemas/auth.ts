import { StaffPhoneNumberSchema } from './admin.js';
import { z } from '../zod.js';
import { StaffAuthThemeSchema } from './staff-auth-theme.js';

const EmailSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());
const PasswordSchema = z.string().min(1).max(256);
const SuperAdminPasswordSchema = z
  .string()
  .min(10, 'Password must contain at least 10 characters')
  .max(256)
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[0-9]/, 'Password must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a symbol');
const TotpCodeSchema = z.string().regex(/^\d{6}$/);
export const MfaVerificationCodeSchema = z
  .string()
  .trim()
  .regex(/^(?:\d{6}|[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})$/i)
  .transform((value) => value.toUpperCase());

// Retain the wire field for older desktop clients and the MFA challenge.
const StaffIdentifierSchema = z.union([EmailSchema, StaffPhoneNumberSchema]);
export const StaffLoginSchema = z.object({
  email: StaffIdentifierSchema,
  password: PasswordSchema,
  mfaCode: MfaVerificationCodeSchema.optional(),
});
export type StaffLogin = z.infer<typeof StaffLoginSchema>;

export const StaffSuperAdminSetupSchema = z.object({
  setupToken: z.string().min(32).max(512),
  email: EmailSchema,
  name: z.string().trim().min(2).max(160),
  password: SuperAdminPasswordSchema,
});
export type StaffSuperAdminSetup = z.infer<typeof StaffSuperAdminSetupSchema>;

export const StaffSuperAdminSetupStatusSchema = z.object({
  setupAvailable: z.boolean(),
  setupConfigured: z.boolean(),
  hotelName: z.string().min(1).max(160),
  superAdminOrigin: z.string().url(),
});
export type StaffSuperAdminSetupStatus = z.infer<typeof StaffSuperAdminSetupStatusSchema>;

export const OperationalAppRoleSchema = z.enum(['waiter', 'kitchen', 'bar']);
export type OperationalAppRole = z.infer<typeof OperationalAppRoleSchema>;

export const MobileStaffLoginSchema = StaffLoginSchema.extend({
  appRole: OperationalAppRoleSchema,
});
export type MobileStaffLogin = z.infer<typeof MobileStaffLoginSchema>;

export const MfaEnrollmentSchema = z.object({
  email: StaffIdentifierSchema,
  password: PasswordSchema,
});
export type MfaEnrollment = z.infer<typeof MfaEnrollmentSchema>;

export const MfaConfirmationSchema = MfaEnrollmentSchema.extend({ code: TotpCodeSchema });
export type MfaConfirmation = z.infer<typeof MfaConfirmationSchema>;

export const MfaStepUpSchema = z.object({ code: MfaVerificationCodeSchema.optional() });
export type MfaStepUp = z.infer<typeof MfaStepUpSchema>;

export const RefreshSessionSchema = z.object({
  refreshToken: z
    .string()
    .regex(/^srt_[A-Za-z0-9_-]{43}$/)
    .optional(),
});
export type RefreshSession = z.infer<typeof RefreshSessionSchema>;

export const MobileStaffRefreshSchema = z.object({
  refreshToken: z.string().regex(/^srt_[A-Za-z0-9_-]{43}$/),
  appRole: OperationalAppRoleSchema,
});
export type MobileStaffRefresh = z.infer<typeof MobileStaffRefreshSchema>;

export const SsoStatusSchema = z.object({
  label: z.string().max(80).optional(),
  adminOrigin: z.string().url().nullable().optional(),
  enabled: z.boolean(),
  issuer: z.string().nullable(),
  theme: StaffAuthThemeSchema,
  hotelName: z.string().min(1).max(120),
  passkeyEnabled: z.boolean(),
  badgeEnabled: z.boolean(),
});
export type SsoStatus = z.infer<typeof SsoStatusSchema>;

export const PasskeyCeremonySchema = z.object({
  challengeId: z.string().uuid(),
  response: z.record(z.string(), z.unknown()),
});
export type PasskeyCeremony = z.infer<typeof PasskeyCeremonySchema>;

export const PasskeySignInSchema = z.union([
  PasskeyCeremonySchema,
  z.strictObject({
    authenticatorChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    mfaCode: MfaVerificationCodeSchema,
  }),
]);
export type PasskeySignIn = z.infer<typeof PasskeySignInSchema>;

export const PasskeyRegistrationSchema = PasskeyCeremonySchema.extend({
  name: z.string().trim().min(1).max(80),
});
export type PasskeyRegistration = z.infer<typeof PasskeyRegistrationSchema>;

export const BadgeLoginSchema = z.object({
  credential: z
    .string()
    .regex(
      /^(?:[0-9]{24}|hqr_badge_v1_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[A-Za-z0-9_-]{43})$/i,
    ),
  pin: z.string().regex(/^\d{6}$/),
  mfaCode: MfaVerificationCodeSchema.optional(),
});
export type BadgeLogin = z.infer<typeof BadgeLoginSchema>;

export const CreateStaffBadgeSchema = z.object({
  label: z.string().trim().min(1).max(80),
  pin: z.string().regex(/^\d{6}$/),
  expiresAt: z.string().datetime().optional(),
});
export type CreateStaffBadge = z.infer<typeof CreateStaffBadgeSchema>;

export const SsoExchangeSchema = z.object({
  code: z.string().min(32).max(512),
  mfaCode: z.string().trim().min(6).max(40).optional(),
});
export type SsoExchange = z.infer<typeof SsoExchangeSchema>;
