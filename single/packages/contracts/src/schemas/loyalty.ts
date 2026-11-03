import { z } from '../zod.js';

const LoyaltyRequestKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

export const LoyaltyCredentialsSchema = z.object({
  memberCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(4)
    .max(32)
    .regex(/^[A-Z0-9-]+$/),
  pin: z.string().min(6).max(64),
});

export const MobileLoyaltyLoginSchema = LoyaltyCredentialsSchema.extend({
  propertyCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(3)
    .max(24)
    .regex(/^[A-Z0-9-]+$/),
});

export const MobileLoyaltyProfileSchema = z.object({
  propertyName: z.string(),
  memberCode: z.string(),
  name: z.string(),
  pointsBalance: z.number().int().nonnegative(),
  pointValueMinor: z.number().int().positive(),
  currency: z.string().length(3),
  guestUrl: z.string().url(),
  reservationHandoffAvailable: z.boolean(),
});

export const MobileLoyaltySessionResponseSchema = z.object({
  accessToken: z.string().min(32),
  expiresAt: z.string().datetime(),
  profile: MobileLoyaltyProfileSchema,
});

export const MobileLoyaltyEntrySchema = z.object({
  id: z.string().uuid(),
  type: z.string(),
  points: z.number().int(),
  valueMinor: z.number().int().nonnegative(),
  reason: z.string().nullable(),
  createdAt: z.coerce.date(),
});

export const LoyaltyRedemptionSchema = LoyaltyCredentialsSchema.extend({
  redeemPoints: z.number().int().positive().max(10_000_000),
});

export const CreateLoyaltyAccountSchema = LoyaltyCredentialsSchema.extend({
  name: z.string().trim().min(1).max(120),
  openingPoints: z.number().int().nonnegative().max(10_000_000).default(0),
});

export const AdjustLoyaltyPointsSchema = z.object({
  points: z
    .number()
    .int()
    .min(-10_000_000)
    .max(10_000_000)
    .refine((value) => value !== 0),
  reason: z.string().trim().min(5).max(500),
  idempotencyKey: LoyaltyRequestKeySchema,
});

export type LoyaltyCredentials = z.infer<typeof LoyaltyCredentialsSchema>;
export type MobileLoyaltyLogin = z.infer<typeof MobileLoyaltyLoginSchema>;
export type MobileLoyaltyProfile = z.infer<typeof MobileLoyaltyProfileSchema>;
export type MobileLoyaltySessionResponse = z.infer<typeof MobileLoyaltySessionResponseSchema>;
export type MobileLoyaltyEntry = z.infer<typeof MobileLoyaltyEntrySchema>;
export type LoyaltyRedemption = z.infer<typeof LoyaltyRedemptionSchema>;
export type CreateLoyaltyAccount = z.infer<typeof CreateLoyaltyAccountSchema>;
export type AdjustLoyaltyPoints = z.infer<typeof AdjustLoyaltyPointsSchema>;
