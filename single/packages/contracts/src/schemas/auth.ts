import { z } from 'zod';

const EmailSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());
const PasswordSchema = z.string().min(1).max(256);
const TotpCodeSchema = z.string().regex(/^\d{6}$/);

export const StaffLoginSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  mfaCode: TotpCodeSchema.optional(),
});
export type StaffLogin = z.infer<typeof StaffLoginSchema>;

export const MfaEnrollmentSchema = z.object({ email: EmailSchema, password: PasswordSchema });
export type MfaEnrollment = z.infer<typeof MfaEnrollmentSchema>;

export const MfaConfirmationSchema = MfaEnrollmentSchema.extend({ code: TotpCodeSchema });
export type MfaConfirmation = z.infer<typeof MfaConfirmationSchema>;

export const MfaStepUpSchema = z.object({ code: TotpCodeSchema.optional() });
export type MfaStepUp = z.infer<typeof MfaStepUpSchema>;

export const RefreshSessionSchema = z.object({
  refreshToken: z.string().regex(/^srt_[A-Za-z0-9_-]{43}$/),
});
export type RefreshSession = z.infer<typeof RefreshSessionSchema>;

export const SsoStatusSchema = z.object({
  enabled: z.boolean(),
  issuer: z.string().nullable(),
});
export type SsoStatus = z.infer<typeof SsoStatusSchema>;

export const SsoExchangeSchema = z.object({
  code: z.string().min(32).max(512),
});
export type SsoExchange = z.infer<typeof SsoExchangeSchema>;
