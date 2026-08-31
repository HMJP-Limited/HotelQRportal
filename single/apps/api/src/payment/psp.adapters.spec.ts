import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FlutterwaveAdapter, PaystackAdapter } from './psp.adapters.js';

describe('FR-PA-005 payment webhook verification', () => {
  it('verifies Paystack HMAC signatures and rejects invalid signatures', () => {
    const secret = 'paystack-test-secret';
    const body = { event: 'charge.success', data: { reference: 'ref-1' } };
    const signature = createHmac('sha512', secret).update(JSON.stringify(body)).digest('hex');
    const adapter = new PaystackAdapter(secret, 'public');

    expect(adapter.verifyWebhook(body, signature)).toBe(true);
    expect(adapter.verifyWebhook(body, 'invalid')).toBe(false);
  });

  it('compares Flutterwave verification hashes without accepting empty values', () => {
    const adapter = new FlutterwaveAdapter('flutterwave-test-secret');

    expect(adapter.verifyWebhook({}, 'flutterwave-test-secret')).toBe(true);
    expect(adapter.verifyWebhook({}, '')).toBe(false);
  });
});
