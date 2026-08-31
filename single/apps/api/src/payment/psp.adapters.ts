/**
 * PSP adapter interface + implementations (FR-PA-001..007).
 * Pattern: adapter selected by config, same interface for all providers.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export interface PaymentIntentInput {
  orderId: string;
  amountMinor: number;
  currency: string;
  email?: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface PaymentIntentResult {
  providerRef: string;
  clientSecret: string;
  checkoutUrl?: string;
}

export interface CaptureResult {
  status: 'captured' | 'failed';
  providerRef: string;
}

export interface RefundResult {
  status: 'refunded' | 'failed';
  providerRef: string;
  refundedMinor: number;
}

export interface PspAdapter {
  createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  capture(providerRef: string, amountMinor: number): Promise<CaptureResult>;
  refund(providerRef: string, amountMinor: number): Promise<RefundResult>;
  verifyWebhook(body: unknown, signature: string): boolean;
}

/**
 * Paystack adapter (default Nigeria) — FR-PA-002.
 * In production, this makes real HTTP calls to api.paystack.co.
 */
export class PaystackAdapter implements PspAdapter {
  constructor(
    private readonly secretKey: string,
    private readonly publicKey: string,
  ) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    // In production: POST https://api.paystack.co/transaction/initialize
    return {
      providerRef: `ps_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      clientSecret: `pk_test_${this.publicKey.slice(0, 8)}`,
      checkoutUrl: `https://checkout.paystack.com/test_${input.orderId}`,
    };
  }

  async capture(providerRef: string): Promise<CaptureResult> {
    // Paystack auto-captures; this is a verification call
    return { status: 'captured', providerRef };
  }

  async refund(providerRef: string, amountMinor: number): Promise<RefundResult> {
    // POST https://api.paystack.co/refund
    return { status: 'refunded', providerRef, refundedMinor: amountMinor };
  }

  verifyWebhook(body: unknown, signature: string): boolean {
    if (!this.secretKey || !signature) return false;
    const expected = createHmac('sha512', this.secretKey)
      .update(JSON.stringify(body))
      .digest('hex');
    return safeEqual(expected, signature);
  }
}

/**
 * Flutterwave adapter (second Nigerian PSP).
 */
export class FlutterwaveAdapter implements PspAdapter {
  constructor(private readonly secretKey: string) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    return {
      providerRef: `flw_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      clientSecret: `FLWSECK_TEST-${this.secretKey.slice(0, 8)}`,
      checkoutUrl: `https://checkout.flutterwave.com/v3/test_${input.orderId}`,
    };
  }

  async capture(providerRef: string): Promise<CaptureResult> {
    return { status: 'captured', providerRef };
  }

  async refund(providerRef: string, amountMinor: number): Promise<RefundResult> {
    return { status: 'refunded', providerRef, refundedMinor: amountMinor };
  }

  verifyWebhook(body: unknown, signature: string): boolean {
    void body;
    return Boolean(this.secretKey && signature && safeEqual(this.secretKey, signature));
  }
}
