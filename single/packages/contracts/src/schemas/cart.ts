import { CampaignDiscountSchema, PromoCodeStateSchema } from './promotions.js';
import { z, partialWithoutDefaults } from '../zod.js';
import { MoneyMinorSchema } from './money.js';
import { AllergenTagSchema, ModifierGroupSchema } from './menu.js';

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
  allergenAcknowledgements: z.array(AllergenTagSchema).default([]),
});
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

export const UpdateCartItemInputSchema = partialWithoutDefaults(
  CartItemInputSchema.omit({ outletMenuItemId: true }),
).refine((value) => Object.keys(value).length > 0, 'At least one cart item field is required');
export type UpdateCartItemInput = z.infer<typeof UpdateCartItemInputSchema>;

export const CartItemSchema = CartItemInputSchema.extend({
  id: z.string().uuid(),
  name: z.string().min(1),
  imageUrl: z.string().url().nullable().optional(),
  // Current configuration metadata is display-only; PATCH and checkout revalidate it.
  modifierGroups: z.array(ModifierGroupSchema).optional(),
  allergenTags: z.array(AllergenTagSchema).optional(),
  allergenDisclosure: z.string().nullable().optional(),
  unitPriceMinor: MoneyMinorSchema,
  linePriceMinor: MoneyMinorSchema,
  allergenConflictWarnings: z.array(AllergenTagSchema).default([]),
  allergenAcknowledgements: z.array(AllergenTagSchema).default([]),
});
export type CartItem = z.infer<typeof CartItemSchema>;

export const CartResponseSchema = z.object({
  cartId: z.string().uuid(),
  promotion: CampaignDiscountSchema.optional(),
  promoCode: PromoCodeStateSchema.optional(),
  serviceChargeBasis: z
    .discriminatedUnion('type', [
      z.object({
        type: z.literal('fixed'),
        unit: z.enum(['tray', 'person']).optional(),
        minor: MoneyMinorSchema,
      }),
      z.object({ type: z.literal('percent'), percent: z.number().nonnegative() }),
    ])
    .optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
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

export const CartValidationErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  itemId: z.string().uuid().optional(),
});

export const CartValidationResponseSchema = z.object({
  valid: z.boolean(),
  errors: z.array(CartValidationErrorSchema),
  requiredAllergenAcknowledgements: z.array(
    z.object({
      itemId: z.string().uuid(),
      allergens: z.array(AllergenTagSchema),
    }),
  ),
});
export type CartValidationResponse = z.infer<typeof CartValidationResponseSchema>;
