import { z } from 'zod';
import { MoneyMinorSchema, TotalsMinorSchema, CurrencyCodeSchema } from './money.js';
import { NotifyConsentSchema } from './qr-session.js';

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

export const PaymentMethodSchema = z.enum(['room_charge', 'card', 'cash_on_delivery']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const BuyerForB2BSchema = z.object({
  tin: z.string().min(1).max(20),
  name: z.string().min(1).max(200),
});
export type BuyerForB2B = z.infer<typeof BuyerForB2BSchema>;

/** `POST /orders` body — FR-CO-005/PA-001/FE-002/PA-006+GS-008 */
export const PlaceOrderInputSchema = z.object({
  cartId: z.string().uuid(),
  paymentMethod: PaymentMethodSchema,
  scheduledFor: z.string().datetime().nullable(),
  allergenAcknowledgements: z.array(z.string().uuid()).default([]),
  buyer: BuyerForB2BSchema.nullable(),
  notify: NotifyConsentSchema.nullable(),
});
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;

export const OrderItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  quantity: z.number().int().min(1),
  lineMinor: MoneyMinorSchema,
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

/** The Order object embedded in `PlaceOrderResponse`. */
export const OrderSchema = z.object({
  id: z.string().uuid(),
  number: z.string().min(1),
  status: OrderStatusSchema,
  revision: z.number().int().min(1),
  currency: CurrencyCodeSchema,
  items: z.array(OrderItemSchema),
  totalsMinor: TotalsMinorSchema,
});
export type Order = z.infer<typeof OrderSchema>;

export const PlaceOrderResponseSchema = z.object({
  order: OrderSchema,
  etaSeconds: z.number().int().min(0),
  status: OrderStatusSchema,
});
export type PlaceOrderResponse = z.infer<typeof PlaceOrderResponseSchema>;
