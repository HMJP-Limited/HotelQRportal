import { z } from '../zod.js';
import { CurrencyCodeSchema, MoneyMinorSchema } from './money.js';

export const HostedPaymentChannelSchema = z.enum(['card', 'bank', 'ussd', 'bank_transfer']);
export type HostedPaymentChannel = z.infer<typeof HostedPaymentChannelSchema>;

/** Email is relayed to the hosted PSP and is never persisted by HotelQR. */
export const CreatePaymentIntentInputSchema = z.object({
  orderId: z.string().uuid(),
  email: z.string().email().max(254),
  channels: z.array(HostedPaymentChannelSchema).min(1).max(4).optional(),
  amountMinor: z.number().int().positive().max(100_000_000).optional(),
});
export type CreatePaymentIntentInput = z.infer<typeof CreatePaymentIntentInputSchema>;

export const PaymentIntentResponseSchema = z.object({
  paymentId: z.string().uuid(),
  provider: z.enum(['paystack', 'flutterwave', 'stripe']),
  providerRef: z.string().min(1),
  clientSecret: z.string().min(1).nullable(),
  checkoutUrl: z.string().url(),
  status: z.enum(['pending', 'authorised', 'captured']),
  amountMinor: MoneyMinorSchema,
  currency: CurrencyCodeSchema,
});
export type PaymentIntentResponse = z.infer<typeof PaymentIntentResponseSchema>;

export const PaymentProgressSchema = z.object({
  capturedMinor: MoneyMinorSchema,
  outstandingMinor: MoneyMinorSchema,
  partCount: z.number().int().nonnegative(),
});

export const RefundPaymentInputSchema = z.object({
  amountMinor: z.number().int().positive().optional(),
});
export type RefundPaymentInput = z.infer<typeof RefundPaymentInputSchema>;
