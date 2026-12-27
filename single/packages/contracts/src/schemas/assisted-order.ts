import { PromoCodeSchema } from './promotions.js';
import { serviceUnitsSchema, waiverSchema } from './service-charges.js';
import { z } from '../zod.js';
import { SelectedModifierSchema } from './cart.js';

const destination = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pickup') }).strict(),
  z.object({ kind: z.literal('room'), id: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('table'), id: z.string().uuid() }).strict(),
]);
const cash = z.object({ method: z.literal('cash_on_delivery') }).strict();
const card = z.object({ method: z.literal('card') }).strict();
const room = z.object({ method: z.literal('room_charge') });
const reviewPayment = z.discriminatedUnion('method', [
  z.object({ method: z.literal('manual_transfer') }).strict(),
  z.object({ method: z.literal('manual_pos') }).strict(),
  cash,
  card,
  room
    .extend({ guestName: z.string().trim().min(2).max(200), checkoutId: z.string().uuid() })
    .strict(),
]);
const placementPayment = z.discriminatedUnion('method', [
  z.object({ method: z.literal('manual_transfer') }).strict(),
  z.object({ method: z.literal('manual_pos') }).strict(),
  cash,
  card,
  room.extend({ verification: z.string().regex(/^\d{13}\.[a-zA-Z0-9_-]{43}$/) }).strict(),
]);
export const AssistedCardInputSchema = z
  .object({ email: z.string().trim().email().max(254) })
  .strict();
export const AssistedDraftSchema = z
  .object({
    promoCode: PromoCodeSchema.optional(),
    serviceUnits: serviceUnitsSchema.optional(),
    waiverReason: waiverSchema.optional(),
    outletId: z.string().uuid(),
    destination,
    payment: reviewPayment.optional(),
    items: z
      .array(
        z
          .object({
            outletMenuItemId: z.string().uuid(),
            scanLinkId: z.string().uuid().optional(),
            scanSku: z.string().trim().min(1).max(160).optional(),
            quantity: z.number().int().min(1).max(99),
            selectedModifiers: z.array(SelectedModifierSchema).max(50),
            notes: z.string().trim().max(500).nullable(),
            unitPriceMinor: z.number().int().min(0).max(2147483647),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
export const AssistedPlacementSchema = AssistedDraftSchema.extend({
  payment: placementPayment.optional(),
  requestId: z.string().uuid(),
  expectedPromotionId: z.uuid().nullable().optional(),
  expectedTotalMinor: z.number().int().min(0).max(2147483647),
});
export type AssistedDraft = z.infer<typeof AssistedDraftSchema>;
export type AssistedPlacement = z.infer<typeof AssistedPlacementSchema>;
