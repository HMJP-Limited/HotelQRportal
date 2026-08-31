import { z } from 'zod';
import { MoneyMinorSchema } from './money.js';
import { AllergenTagSchema } from './menu.js';

export const SelectedModifierSchema = z.object({
  groupId: z.string().uuid(),
  optionId: z.string().uuid(),
  qty: z.number().int().min(1).max(20),
});
export type SelectedModifier = z.infer<typeof SelectedModifierSchema>;

export const CartItemInputSchema = z.object({
  outletMenuItemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
  selectedModifiers: z.array(SelectedModifierSchema),
  notes: z.string().max(500).nullable(),
});
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

export const CartItemSchema = CartItemInputSchema.extend({
  id: z.string().uuid(),
  unitPriceMinor: MoneyMinorSchema,
  linePriceMinor: MoneyMinorSchema,
  allergenConflictWarnings: z.array(AllergenTagSchema).default([]),
});
export type CartItem = z.infer<typeof CartItemSchema>;

export const CartResponseSchema = z.object({
  cartId: z.string().uuid(),
  items: z.array(CartItemSchema),
  totals: z.object({
    itemsSubtotal: MoneyMinorSchema,
    ofWhichVat: MoneyMinorSchema,
    serviceCharge: MoneyMinorSchema,
    gratuity: MoneyMinorSchema.nullable(),
    total: MoneyMinorSchema,
  }),
});
export type CartResponse = z.infer<typeof CartResponseSchema>;
