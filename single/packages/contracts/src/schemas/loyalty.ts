import { z } from 'zod';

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
export type LoyaltyRedemption = z.infer<typeof LoyaltyRedemptionSchema>;
export type CreateLoyaltyAccount = z.infer<typeof CreateLoyaltyAccountSchema>;
export type AdjustLoyaltyPoints = z.infer<typeof AdjustLoyaltyPointsSchema>;
