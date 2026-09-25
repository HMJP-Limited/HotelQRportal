import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FlutterwaveAdapter, PaystackAdapter, StripeAdapter } from './psp.adapters.js';
import { CORRELATION_HEADER, runWithCorrelation } from '../telemetry/correlation.js';

const input = {
  reference: 'hqr-12345678',
  orderId: '11111111-1111-4111-8111-111111111111',
  amountMinor: 1_420_930,
  currency: 'NGN',
  email: 'guest@example.test',
  callbackUrl: 'https://hotel.example/payment/return',
  channels: ['card', 'ussd', 'bank_transfer'] as const,
};

describe('FR-PA-002/005 provider adapters', () => {
  it('initializes Paystack hosted checkout in subunits with a deterministic reference', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        status: true,
        data: {
          reference: input.reference,
          access_code: 'access-code',
          authorization_url: 'https://checkout.paystack.test/access-code',
        },
      }),
    );
    const adapter = new PaystackAdapter('paystack-test-secret', fetcher, 'https://paystack.test');
    await runWithCorrelation('paystack-flow', () =>
      expect(adapter.createIntent({ ...input, channels: [...input.channels] })).resolves.toEqual({
        providerRef: input.reference,
        clientSecret: 'access-code',
        checkoutUrl: 'https://checkout.paystack.test/access-code',
      }),
    );
    const [url, init] = fetcher.mock.calls[0]!;
    const body = JSON.parse(String(init.body));
    expect(url).toBe('https://paystack.test/transaction/initialize');
    expect(new Headers(init.headers).get(CORRELATION_HEADER)).toBe('paystack-flow');
    expect(body).toMatchObject({
      reference: input.reference,
      amount: '1420930',
      currency: 'NGN',
      email: 'guest@example.test',
      channels: ['card', 'ussd', 'bank_transfer'],
    });
    expect(JSON.parse(body.metadata)).toEqual({ orderId: input.orderId });
  });

  it('normalizes verified Paystack money and status before ledger capture', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        status: true,
        data: {
          id: 4_099_260_516,
          status: 'success',
          reference: input.reference,
          amount: 1_420_930,
          currency: 'NGN',
        },
      }),
    );
    const adapter = new PaystackAdapter('secret', fetcher, 'https://paystack.test');
    await expect(adapter.verifyPayment(input.reference)).resolves.toEqual({
      providerRef: input.reference,
      providerTransactionId: '4099260516',
      status: 'captured',
      amountMinor: 1_420_930,
      currency: 'NGN',
    });
  });

  it('verifies Paystack against the exact raw bytes, not re-serialized JSON', () => {
    const secret = 'paystack-test-secret';
    const raw = Buffer.from('{"event":"charge.success", "data":{"reference":"ref-1"}}');
    const signature = createHmac('sha512', secret).update(raw).digest('hex');
    const adapter = new PaystackAdapter(secret);

    expect(adapter.verifyWebhook(raw, signature)).toBe(true);
    expect(
      adapter.verifyWebhook(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))), signature),
    ).toBe(false);
  });

  it('converts internal kobo to Flutterwave major units without floating-point math', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        status: 'success',
        data: { link: 'https://checkout.flutterwave.test/hosted' },
      }),
    );
    const adapter = new FlutterwaveAdapter(
      'flutterwave-secret',
      'webhook-secret',
      fetcher,
      'https://flutterwave.test/v3',
    );
    await adapter.createIntent({ ...input, channels: [...input.channels] });
    const body = JSON.parse(String(fetcher.mock.calls[0]![1].body));
    expect(body).toMatchObject({
      tx_ref: input.reference,
      amount: '14209.30',
      payment_options: 'card,ussd,banktransfer',
      customer: { email: 'guest@example.test' },
    });
  });

  it('verifies Flutterwave HMAC-SHA256/base64 and converts verified major units to kobo', async () => {
    const secret = 'flutterwave-webhook-secret';
    const raw = Buffer.from('{"type":"charge.completed","id":"event-1"}');
    const signature = createHmac('sha256', secret).update(raw).digest('base64');
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        status: 'success',
        data: {
          id: 1_163_068,
          tx_ref: input.reference,
          amount: 14209.3,
          currency: 'NGN',
          status: 'successful',
        },
      }),
    );
    const adapter = new FlutterwaveAdapter(
      'secret',
      secret,
      fetcher,
      'https://flutterwave.test/v3',
    );
    expect(adapter.verifyWebhook(raw, signature)).toBe(true);
    expect(adapter.verifyWebhook(raw, 'invalid')).toBe(false);
    await expect(adapter.verifyPayment(input.reference, '1163068')).resolves.toMatchObject({
      providerRef: input.reference,
      providerTransactionId: '1163068',
      status: 'captured',
      amountMinor: 1_420_930,
      currency: 'NGN',
    });
  });

  it('creates a Stripe-hosted checkout with manual capture and no card data', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ id: 'cs_test_123', url: 'https://checkout.stripe.test/c/pay/cs_test_123' }),
      );
    const adapter = new StripeAdapter('sk_test', 'whsec_test', fetcher, 'https://stripe.test/v1');
    await expect(
      adapter.createIntent({ ...input, channels: [...input.channels] }),
    ).resolves.toEqual({
      providerRef: 'cs_test_123',
      clientSecret: null,
      checkoutUrl: 'https://checkout.stripe.test/c/pay/cs_test_123',
    });
    const [url, init] = fetcher.mock.calls[0]!;
    const body = new URLSearchParams(String(init.body));
    expect(url).toBe('https://stripe.test/v1/checkout/sessions');
    expect(body.get('payment_intent_data[capture_method]')).toBe('manual');
    expect(body.get('line_items[0][price_data][unit_amount]')).toBe('1420930');
    expect(body.get('customer_email')).toBe('guest@example.test');
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe(input.reference);
    expect(String(init.body)).not.toContain('card_number');
  });

  it('normalizes Stripe authorisation, captures it idempotently, and verifies signatures', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'cs_test_123',
          amount_total: 1_420_930,
          currency: 'ngn',
          payment_intent: { id: 'pi_test_123', status: 'requires_capture' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'pi_test_123',
          status: 'succeeded',
          amount_received: 1_420_930,
          currency: 'ngn',
        }),
      );
    const secret = 'whsec_test';
    const adapter = new StripeAdapter('sk_test', secret, fetcher, 'https://stripe.test/v1');
    await expect(adapter.verifyPayment('cs_test_123')).resolves.toEqual({
      providerRef: 'cs_test_123',
      providerTransactionId: 'pi_test_123',
      status: 'authorised',
      amountMinor: 1_420_930,
      currency: 'NGN',
    });
    await expect(adapter.capture('cs_test_123', 'pi_test_123', 1_420_930)).resolves.toEqual({
      providerRef: 'cs_test_123',
      providerTransactionId: 'pi_test_123',
      status: 'captured',
      amountMinor: 1_420_930,
      currency: 'NGN',
    });
    expect(new Headers(fetcher.mock.calls[1]![1].headers).get('Idempotency-Key')).toBe(
      'capture-cs_test_123',
    );

    const raw = Buffer.from('{"id":"evt_1","type":"checkout.session.completed"}');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', secret)
      .update(`${timestamp}.${raw.toString('utf8')}`)
      .digest('hex');
    expect(adapter.verifyWebhook(raw, `t=${timestamp},v1=${signature}`)).toBe(true);
    expect(adapter.verifyWebhook(Buffer.from('{}'), `t=${timestamp},v1=${signature}`)).toBe(false);
  });
});

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
