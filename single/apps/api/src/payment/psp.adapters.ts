import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HostedPaymentChannel } from '@hotelqr/contracts';
import { correlationHeaders } from '../telemetry/correlation.js';

type Fetcher = typeof fetch;

export interface PaymentIntentInput {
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

export interface PaymentVerification {
  providerRef: string;
  providerTransactionId: string | null;
  status: 'captured' | 'pending' | 'failed';
  amountMinor: number;
  currency: string;
}

export interface ProviderWebhookEvent {
  eventId: string | null;
  providerRef: string | null;
  providerTransactionId: string | null;
  status: 'captured' | 'failed' | 'ignored';
}

export interface RefundResult {
  status: 'pending' | 'refunded';
  providerRefundId: string | null;
}

export interface PspAdapter {
  readonly provider: 'paystack' | 'flutterwave';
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
