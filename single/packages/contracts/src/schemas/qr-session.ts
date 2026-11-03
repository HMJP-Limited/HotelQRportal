import { z } from '../zod.js';
import { LanguageTagSchema } from './language.js';
import { AllergenTagSchema, DietaryTagSchema } from './menu.js';
import { CurrencyCodeSchema } from './money.js';
import { GuestPropertyContextSchema } from './property.js';

/**
 * The `qrToken` body exchanged for a guest session at `POST /session`
 * (FR-GS-001). Server resolves to {propertyId, outletId, roomId?, tableId?} —
 * never embeds guest identity.
 */
export const QrTokenSchema = z.object({
  qrToken: z.string().min(1).max(1024),
});
export type QrToken = z.infer<typeof QrTokenSchema>;

export const SessionResponseSchema = z.object({
  guestSessionId: z.string().uuid(),
  guestSessionToken: z.string().startsWith('sid.v1.'),
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  roomId: z.string().uuid().nullable(),
  tableId: z.string().uuid().nullable(),
  outletName: z.string().min(1),
  outletType: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa']),
  language: LanguageTagSchema,
  languages: z.array(LanguageTagSchema),
  context: GuestPropertyContextSchema,
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const UpdateSessionLanguageSchema = z.object({
  language: LanguageTagSchema,
});
export type UpdateSessionLanguage = z.infer<typeof UpdateSessionLanguageSchema>;

export const UpdateSessionCurrencySchema = z.object({
  currency: CurrencyCodeSchema,
});
export type UpdateSessionCurrency = z.infer<typeof UpdateSessionCurrencySchema>;

/** Server-persisted "safe for me" preferences used by the cart safety guard. */
export const GuestDietaryPreferencesSchema = z.object({
  allergenExclusions: z.array(AllergenTagSchema).max(AllergenTagSchema.options.length),
  dietaryRequirements: z.array(DietaryTagSchema).max(DietaryTagSchema.options.length),
});
export type GuestDietaryPreferences = z.infer<typeof GuestDietaryPreferencesSchema>;

export const UpdateSessionPreferencesSchema = GuestDietaryPreferencesSchema;
export type UpdateSessionPreferences = z.infer<typeof UpdateSessionPreferencesSchema>;

export const NotifyConsentSchema = z
  .object({
    smsOptIn: z.boolean(),
    phone: z
      .string()
      .regex(/^\+\d{6,15}$/)
      .nullable(),
    consentVersion: z.string().min(1),
  })
  .superRefine((value, context) => {
    if (value.smsOptIn && !value.phone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone is required when SMS opt-in is granted',
      });
    }
    if (!value.smsOptIn && value.phone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone must be omitted when SMS opt-in is not granted',
      });
    }
  });
export type NotifyConsent = z.infer<typeof NotifyConsentSchema>;

export const ConsentScopeSchema = z.enum(['analytics', 'marketing', 'sms']);
export type ConsentScope = z.infer<typeof ConsentScopeSchema>;

export const UpdateConsentSchema = z
  .object({
    scope: ConsentScopeSchema,
    granted: z.boolean(),
    version: z.string().trim().min(1).max(64),
    phone: z
      .string()
      .regex(/^\+\d{6,15}$/)
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.scope === 'sms' && value.granted && !value.phone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone is required for SMS consent',
      });
    }
    if ((value.scope !== 'sms' || !value.granted) && value.phone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone is accepted only with granted SMS consent',
      });
    }
  });
export type UpdateConsent = z.infer<typeof UpdateConsentSchema>;
