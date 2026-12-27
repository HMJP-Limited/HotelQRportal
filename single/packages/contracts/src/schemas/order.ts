import { serviceUnitsSchema } from './service-charges.js';
import { z } from '../zod.js';
import { MoneyMinorSchema, TotalsMinorSchema, CurrencyCodeSchema } from './money.js';
import { NotifyConsentSchema } from './qr-session.js';
import { FirsBlockSchema } from './firs.js';
import { PaymentProgressSchema } from './payment.js';
import { LoyaltyRedemptionSchema } from './loyalty.js';

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

export const OrderStatusSchema = z.enum([
  'cart_pending',
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled',
  'voided',
  'partial_void',
  'completed_with_comp',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

import { PaymentMethodSchema, TransferAccountSchema } from './checkout-methods.js';
export * from './checkout-methods.js';

export const BuyerForB2BSchema = z.object({
  tin: z.string().min(1).max(20),
  name: z.string().min(1).max(200),
  kind: z.enum(['b2b', 'b2g']).default('b2b'),
});
export type BuyerForB2B = z.infer<typeof BuyerForB2BSchema>;

export const RoomChargeVerificationSchema = z.object({
  roomNumber: z.string().trim().min(1).max(32),
  guestName: z.string().trim().min(2).max(200),
});
export type RoomChargeVerification = z.infer<typeof RoomChargeVerificationSchema>;

/** `POST /orders` body — FR-CO-005/PA-001/FE-002/PA-006+GS-008 */
export const PlaceOrderInputSchema = z
  .object({
    cartId: z.string().uuid(),
    expectedPromotionId: z.uuid().nullable().optional(),
    serviceUnits: serviceUnitsSchema.optional(),
    expectedTotalMinor: z.number().int().min(0).max(2147483647).optional(),
    paymentMethod: PaymentMethodSchema,
    directChannel: z.enum(['transfer', 'ussd']).optional(),
    scheduledFor: z.string().datetime().nullable(),
    allergenAcknowledgements: z.array(z.string().uuid()).default([]),
    buyer: BuyerForB2BSchema.nullable(),
    roomCharge: RoomChargeVerificationSchema.nullable(),
    notify: NotifyConsentSchema.nullable(),
    loyalty: LoyaltyRedemptionSchema.nullable().optional(),
  })
  .superRefine((value, context) => {
    if (value.paymentMethod === 'room_charge' && !value.roomCharge) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['roomCharge'],
        message: 'Room and guest-name verification is required for room charge',
      });
    }
    if (value.paymentMethod !== 'room_charge' && value.roomCharge) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['roomCharge'],
        message: 'Room-charge verification is accepted only for room charge',
      });
    }
  });
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;

export const OrderItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  imageUrl: z.string().url().nullable().optional(),
  notes: z.string().nullable().optional(),
  quantity: z.number().int().min(1),
  lineMinor: MoneyMinorSchema,
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

/** The Order object embedded in `PlaceOrderResponse`. */
export const OrderSchema = z.object({
  id: z.string().uuid(),
  number: z.string().min(1),
  dailyNumber: z
    .string()
    .regex(/^[0-9]{4,12}$/)
    .optional(),
  paymentMethod: PaymentMethodSchema.optional(),
  directChannel: z.enum(['transfer', 'ussd']).optional(),
  posCollection: z.enum(['at_delivery', 'at_cashier']).nullable().optional(),
  transferAccount: TransferAccountSchema.nullable().optional(),
  status: OrderStatusSchema,
  revision: z.number().int().min(1),
  currency: CurrencyCodeSchema,
  scheduledFor: z.string().datetime().nullable(),
  items: z.array(OrderItemSchema),
  totalsMinor: TotalsMinorSchema,
});
export type Order = z.infer<typeof OrderSchema>;

export const PlaceOrderResponseSchema = z.object({
  order: OrderSchema,
  firs: FirsBlockSchema.nullable(),
  etaSeconds: z.number().int().min(0),
  status: OrderStatusSchema,
  payment: PaymentProgressSchema.nullable().optional(),
});
export type PlaceOrderResponse = z.infer<typeof PlaceOrderResponseSchema>;

export const AddTipInputSchema = z.object({
  amountMinor: z.number().int().nonnegative().max(100_000_000),
});
export type AddTipInput = z.infer<typeof AddTipInputSchema>;
