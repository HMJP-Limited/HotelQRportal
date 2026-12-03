import { z } from '../zod.js';
export const PaymentMethodSchema = z.enum([
  'manual_transfer',
  'manual_pos',
  'card',
  'room_charge',
  'cash_on_delivery',
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;
export const defaultCheckoutMethods: PaymentMethod[] = ['card', 'room_charge', 'cash_on_delivery'];
export const checkoutLabels: Record<PaymentMethod, string> = {
  manual_transfer: 'Bank transfer to the hotel',
  manual_pos: 'Pay by POS terminal',
  card: 'Online payment',
  room_charge: 'Charge to my room',
  cash_on_delivery: 'Cash on delivery',
};
