import { z } from 'zod';

/** Language tags we render. See `14-nigeria-market-fit.md` §4. */
export const LanguageTagSchema = z.enum([
  'en',
  'en-NG',
  'pcm',
  'yo',
  'ha',
  'ig',
  'fr',
  'de',
  'es',
  'pt-BR',
  'zh-CN',
  'ja',
  'ar',
]);
export type LanguageTag = z.infer<typeof LanguageTagSchema>;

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
  outletId: z.string().uuid(),
  roomId: z.string().uuid().nullable(),
  tableId: z.string().uuid().nullable(),
  outletName: z.string().min(1),
  outletType: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa']),
  languages: z.array(LanguageTagSchema),
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const NotifyConsentSchema = z.object({
  smsOptIn: z.boolean(),
  phone: z
    .string()
    .regex(/^\+\d{6,15}$/)
    .nullable(),
  consentVersion: z.string().min(1),
});
export type NotifyConsent = z.infer<typeof NotifyConsentSchema>;
