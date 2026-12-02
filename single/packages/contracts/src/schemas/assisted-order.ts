import { z } from '../zod.js';
import { SelectedModifierSchema } from './cart.js';

const destination = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pickup') }).strict(),
  z.object({ kind: z.literal('room'), id: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('table'), id: z.string().uuid() }).strict(),
]);
export const AssistedDraftSchema = z
  .object({
    outletId: z.string().uuid(),
    destination,
    items: z
      .array(
        z
          .object({
            outletMenuItemId: z.string().uuid(),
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
  requestId: z.string().uuid(),
  expectedTotalMinor: z.number().int().min(0).max(2147483647),
});
export type AssistedDraft = z.infer<typeof AssistedDraftSchema>;
export type AssistedPlacement = z.infer<typeof AssistedPlacementSchema>;
