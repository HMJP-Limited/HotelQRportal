import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HostedPaymentChannel } from '@hotelqr/contracts';
import { correlationHeaders } from '../telemetry/correlation.js';

type Fetcher = typeof fetch;

export interface PaymentIntentInput {
  split?: unknown;
  reference: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  email: string;
  callbackUrl: string;
  channels?: HostedPaymentChannel[];
}

export interface PaymentIntentResult {
  providerRef: string;
  clientSecret: string | null;
  checkoutUrl: string;
}

function lastFour(value: unknown) {
  return typeof value === 'string' && /^\d{4}$/.test(value) ? { cardLastFour: value } : {};
}
function paymentDate(value: unknown) {
  if (typeof value !== 'string' || !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return {};
  const time = Date.parse(value);
  return Number.isFinite(time) ? { paidAt: new Date(time) } : {};
}
export interface PaymentVerification {
  paidAt?: Date;
  cardLastFour?: string;
  providerRef: string;
  providerTransactionId: string | null;
  status: 'authorised' | 'captured' | 'pending' | 'failed';
  amountMinor: number;
  currency: string;
}

export interface ProviderWebhookEvent {
  eventId: string | null;
  providerRef: string | null;
  providerTransactionId: string | null;
  status: 'authorised' | 'captured' | 'failed' | 'ignored';
}

export interface RefundResult {
  status: 'pending' | 'refunded';
  providerRefundId: string | null;
}

export interface PspAdapter {
  readonly provider: 'paystack' | 'flutterwave' | 'stripe';
  createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  verifyPayment(
    providerRef: string,
    providerTransactionId?: string | null,
  ): Promise<PaymentVerification>;
  refund(
    providerRef: string,
    providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<RefundResult>;
  capture(
    providerRef: string,
    providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<PaymentVerification>;
  voidAuthorization(providerRef: string, providerTransactionId: string | null): Promise<void>;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  parseWebhook(body: unknown): ProviderWebhookEvent;
}

export class PspRequestError extends Error {
  constructor(
    provider: string,
    readonly statusCode: number,
  ) {
    super(`${provider} request failed with status ${statusCode}`);
  }
}

/** Paystack hosted checkout and ledger verification (FR-PA-002/005). */
export class PaystackAdapter implements PspAdapter {
  readonly provider = 'paystack' as const;

  constructor(
    private readonly secretKey: string,
    private readonly fetcher: Fetcher = fetch,
    private readonly baseUrl = 'https://api.paystack.co',
  ) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const payload = await this.request('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        reference: input.reference,
        amount: String(input.amountMinor),
        currency: input.currency,
        email: input.email,
        callback_url: input.callbackUrl,
        split: input.split,
        channels: input.channels,
        metadata: JSON.stringify({ orderId: input.orderId }),
      }),
    });
    const data = object(payload.data);
    return {
      providerRef: stringValue(data.reference, 'Paystack reference'),
      clientSecret: stringValue(data.access_code, 'Paystack access code'),
      checkoutUrl: stringValue(data.authorization_url, 'Paystack checkout URL'),
    };
  }

  async verifyPayment(providerRef: string): Promise<PaymentVerification> {
    const payload = await this.request(`/transaction/verify/${encodeURIComponent(providerRef)}`);
    const data = object(payload.data);
    return {
      ...paymentDate(data.paid_at ?? data.paidAt),
      ...lastFour(object(data.authorization).last4),
      providerRef: stringValue(data.reference, 'Paystack reference'),
      providerTransactionId: data.id === null || data.id === undefined ? null : String(data.id),
      status:
        data.status === 'success'
          ? 'captured'
          : data.status === 'failed' || data.status === 'abandoned'
            ? 'failed'
            : 'pending',
      amountMinor: integerValue(data.amount, 'Paystack amount'),
      currency: stringValue(data.currency, 'Paystack currency'),
    };
  }

  async refund(
    providerRef: string,
    _providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<RefundResult> {
    const payload = await this.request('/refund', {
      method: 'POST',
      body: JSON.stringify({ transaction: providerRef, amount: amountMinor }),
    });
    const data = object(payload.data);
    return {
      status: data.status === 'processed' ? 'refunded' : 'pending',
      providerRefundId: data.id === null || data.id === undefined ? null : String(data.id),
    };
  }

  async capture(): Promise<PaymentVerification> {
    throw new Error('Paystack hosted checkout captures immediately');
  }

  async voidAuthorization(): Promise<void> {
    throw new Error('Paystack hosted checkout does not expose authorisations');
  }

  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    if (!this.secretKey || !signature) return false;
    const expected = createHmac('sha512', this.secretKey).update(rawBody).digest('hex');
    return safeEqual(expected, signature);
  }

  parseWebhook(body: unknown): ProviderWebhookEvent {
    const payload = object(body);
    const data = object(payload.data);
    const event = typeof payload.event === 'string' ? payload.event : '';
    return {
      eventId: data.id === null || data.id === undefined ? null : `${event}:${String(data.id)}`,
      providerRef: typeof data.reference === 'string' ? data.reference : null,
      providerTransactionId: data.id === null || data.id === undefined ? null : String(data.id),
      status:
        event === 'charge.success' ? 'captured' : event === 'charge.failed' ? 'failed' : 'ignored',
    };
  }

  private request(path: string, init: RequestInit = {}) {
    return providerRequest(this.fetcher, this.provider, `${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  }
}

/** Flutterwave Standard hosted checkout and ledger verification. */
export class FlutterwaveAdapter implements PspAdapter {
  readonly provider = 'flutterwave' as const;

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
    private readonly fetcher: Fetcher = fetch,
    private readonly baseUrl = 'https://api.flutterwave.com/v3',
  ) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const payload = await this.request('/payments', {
      method: 'POST',
      body: JSON.stringify({
        tx_ref: input.reference,
        amount: formatMajorAmount(input.amountMinor),
        currency: input.currency,
        redirect_url: input.callbackUrl,
        customer: { email: input.email },
        payment_options: input.channels?.map(flutterwaveChannel).join(','),
        meta: { orderId: input.orderId },
        customizations: { title: 'Hotel order payment' },
      }),
    });
    const data = object(payload.data);
    return {
      providerRef: input.reference,
      clientSecret: null,
      checkoutUrl: stringValue(data.link, 'Flutterwave checkout URL'),
    };
  }

  async verifyPayment(
    providerRef: string,
    providerTransactionId?: string | null,
  ): Promise<PaymentVerification> {
    const path = providerTransactionId
      ? `/transactions/${encodeURIComponent(providerTransactionId)}/verify`
      : `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(providerRef)}`;
    const payload = await this.request(path);
    const data = object(payload.data);
    const status = typeof data.status === 'string' ? data.status : '';
    return {
      ...paymentDate(data.paid_at),
      ...lastFour(object(data.card).last_4digits),
      providerRef: stringValue(data.tx_ref, 'Flutterwave reference'),
      providerTransactionId:
        data.id === null || data.id === undefined
          ? (providerTransactionId ?? null)
          : String(data.id),
      status:
        status === 'successful' || status === 'succeeded'
          ? 'captured'
          : status === 'failed'
            ? 'failed'
            : 'pending',
      amountMinor: majorToMinor(data.amount),
      currency: stringValue(data.currency, 'Flutterwave currency'),
    };
  }

  async refund(
    _providerRef: string,
    providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<RefundResult> {
    if (!providerTransactionId) throw new Error('Flutterwave transaction ID is required to refund');
    const payload = await this.request(
      `/transactions/${encodeURIComponent(providerTransactionId)}/refund`,
      {
        method: 'POST',
        body: JSON.stringify({ amount: formatMajorAmount(amountMinor) }),
      },
    );
    const data = object(payload.data);
    const status = typeof data.status === 'string' ? data.status : '';
    return {
      status: status.startsWith('completed-') ? 'refunded' : 'pending',
      providerRefundId: data.id === null || data.id === undefined ? null : String(data.id),
    };
  }

  async capture(): Promise<PaymentVerification> {
    throw new Error('Flutterwave Standard captures immediately');
  }

  async voidAuthorization(): Promise<void> {
    throw new Error('Flutterwave Standard does not expose authorisations');
  }

  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    if (!this.webhookSecret || !signature) return false;
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('base64');
    return safeEqual(expected, signature);
  }

  parseWebhook(body: unknown): ProviderWebhookEvent {
    const payload = object(body);
    const data = object(payload.data);
    const event =
      typeof payload.type === 'string'
        ? payload.type
        : typeof payload.event === 'string'
          ? payload.event
          : '';
    const providerStatus = typeof data.status === 'string' ? data.status : '';
    const successful = ['successful', 'succeeded', 'success'].includes(providerStatus);
    return {
      eventId:
        typeof payload.id === 'string'
          ? payload.id
          : typeof payload.webhook_id === 'string'
            ? payload.webhook_id
            : null,
      providerRef:
        typeof data.tx_ref === 'string'
          ? data.tx_ref
          : typeof data.reference === 'string'
            ? data.reference
            : null,
      providerTransactionId: data.id === null || data.id === undefined ? null : String(data.id),
      status:
        event === 'charge.completed' && successful
          ? 'captured'
          : event === 'charge.completed' && providerStatus === 'failed'
            ? 'failed'
            : 'ignored',
    };
  }

  private request(path: string, init: RequestInit = {}) {
    return providerRequest(this.fetcher, this.provider, `${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  }
}

/** Stripe Checkout with manual PaymentIntent capture (FR-PA-002/003/005). */
export class StripeAdapter implements PspAdapter {
  readonly provider = 'stripe' as const;

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
    private readonly fetcher: Fetcher = fetch,
    private readonly baseUrl = 'https://api.stripe.com/v1',
  ) {}

  async createIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const body = new URLSearchParams({
      mode: 'payment',
      client_reference_id: input.reference,
      success_url: input.callbackUrl,
      cancel_url: input.callbackUrl,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(input.amountMinor),
      'line_items[0][price_data][product_data][name]': 'Hotel order',
      'payment_intent_data[capture_method]': 'manual',
      'payment_intent_data[metadata][orderId]': input.orderId,
      'payment_intent_data[metadata][merchantReference]': input.reference,
      'metadata[orderId]': input.orderId,
      'metadata[merchantReference]': input.reference,
      customer_email: input.email,
    });
    const payload = await this.request('/checkout/sessions', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': input.reference },
    });
    return {
      providerRef: stringValue(payload.id, 'Stripe Checkout Session ID'),
      clientSecret: null,
      checkoutUrl: stringValue(payload.url, 'Stripe Checkout URL'),
    };
  }

  async verifyPayment(
    providerRef: string,
    providerTransactionId?: string | null,
  ): Promise<PaymentVerification> {
    const session = await this.request(
      `/checkout/sessions/${encodeURIComponent(providerRef)}?expand%5B%5D=payment_intent`,
    );
    const intent = object(session.payment_intent);
    const transactionId =
      typeof intent.id === 'string' ? intent.id : (providerTransactionId ?? null);
    const status = typeof intent.status === 'string' ? intent.status : '';
    return {
      providerRef: stringValue(session.id, 'Stripe Checkout Session ID'),
      providerTransactionId: transactionId,
      status:
        status === 'requires_capture'
          ? 'authorised'
          : status === 'succeeded'
            ? 'captured'
            : status === 'canceled' || status === 'requires_payment_method'
              ? 'failed'
              : 'pending',
      amountMinor: integerValue(session.amount_total, 'Stripe amount'),
      currency: stringValue(session.currency, 'Stripe currency').toUpperCase(),
    };
  }

  async capture(
    providerRef: string,
    providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<PaymentVerification> {
    if (!providerTransactionId) throw new Error('Stripe PaymentIntent ID is required to capture');
    const payload = await this.request(
      `/payment_intents/${encodeURIComponent(providerTransactionId)}/capture`,
      {
        method: 'POST',
        body: new URLSearchParams({ amount_to_capture: String(amountMinor) }),
        headers: { 'Idempotency-Key': `capture-${providerRef}` },
      },
    );
    return {
      providerRef,
      providerTransactionId: stringValue(payload.id, 'Stripe PaymentIntent ID'),
      status: payload.status === 'succeeded' ? 'captured' : 'pending',
      amountMinor: integerValue(payload.amount_received, 'Stripe captured amount'),
      currency: stringValue(payload.currency, 'Stripe currency').toUpperCase(),
    };
  }

  async voidAuthorization(_providerRef: string, providerTransactionId: string | null) {
    if (!providerTransactionId) throw new Error('Stripe PaymentIntent ID is required to cancel');
    await this.request(`/payment_intents/${encodeURIComponent(providerTransactionId)}/cancel`, {
      method: 'POST',
      body: new URLSearchParams(),
      headers: { 'Idempotency-Key': `void-${providerTransactionId}` },
    });
  }

  async refund(
    _providerRef: string,
    providerTransactionId: string | null,
    amountMinor: number,
  ): Promise<RefundResult> {
    if (!providerTransactionId) throw new Error('Stripe PaymentIntent ID is required to refund');
    const payload = await this.request('/refunds', {
      method: 'POST',
      body: new URLSearchParams({
        payment_intent: providerTransactionId,
        amount: String(amountMinor),
      }),
      headers: { 'Idempotency-Key': `refund-${providerTransactionId}-${amountMinor}` },
    });
    return {
      status: payload.status === 'succeeded' ? 'refunded' : 'pending',
      providerRefundId: typeof payload.id === 'string' ? payload.id : null,
    };
  }

  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    if (!this.webhookSecret || !signature) return false;
    const fields = Object.fromEntries(
      signature.split(',').map((part) => {
        const [key, ...value] = part.split('=');
        return [key, value.join('=')];
      }),
    );
    const timestamp = fields.t;
    const supplied = fields.v1;
    if (!timestamp || !supplied || !/^\d+$/.test(timestamp)) return false;
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
    const expected = createHmac('sha256', this.webhookSecret)
      .update(`${timestamp}.${rawBody.toString('utf8')}`)
      .digest('hex');
    return safeEqual(expected, supplied);
  }

  parseWebhook(body: unknown): ProviderWebhookEvent {
    const payload = object(body);
    const event = typeof payload.type === 'string' ? payload.type : '';
    const data = object(payload.data);
    const session = object(data.object);
    return {
      eventId: typeof payload.id === 'string' ? payload.id : null,
      providerRef: typeof session.id === 'string' ? session.id : null,
      providerTransactionId:
        typeof session.payment_intent === 'string' ? session.payment_intent : null,
      status:
        event === 'checkout.session.completed'
          ? 'authorised'
          : event === 'checkout.session.async_payment_failed'
            ? 'failed'
            : 'ignored',
    };
  }

  private request(path: string, init: RequestInit = {}) {
    return providerRequest(this.fetcher, this.provider, `${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        ...init.headers,
      },
    });
  }
}

async function providerRequest(
  fetcher: Fetcher,
  provider: string,
  url: string,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await fetcher(url, {
    ...init,
    headers: correlationHeaders(init.headers),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new PspRequestError(provider, response.status);
  }
  return payload as Record<string, unknown>;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label} is missing`);
  return value;
}

function integerValue(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${label} is invalid`);
  return parsed;
}

function formatMajorAmount(amountMinor: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error('Invalid amount');
  return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, '0')}`;
}

function majorToMinor(value: unknown): number {
  const text = String(value);
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error('Flutterwave amount is invalid');
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(amount)) throw new Error('Flutterwave amount is unsafe');
  return amount;
}

function flutterwaveChannel(channel: HostedPaymentChannel) {
  return channel === 'bank' ? 'account' : channel === 'bank_transfer' ? 'banktransfer' : channel;
}
