import { describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { AssistedPaymentPolicy } from './assisted-payment-policy.js';
const db = (pspProvider: string, pmsProvider: string) =>
  ({
    propertyIntegrationConfig: { findUnique: async () => ({ pspProvider, pmsProvider }) },
  }) as unknown as Prisma.TransactionClient;
describe('assisted payment availability', () => {
  const config = {
    staff: { publicOrigin: 'https://staff.example.test' },
    jwt: { secret: 'x'.repeat(32) },
    psp: {
      provider: 'paystack',
      secretKey: 'test',
      paystackSecretKey: 'test',
      stripeSecretKey: 'test',
      stripeWebhookSecret: 'whsec',
    },
  };
  it('uses the selected property and requires its own gateway credentials', async () => {
    const policy = new AssistedPaymentPolicy(new ConfigService(config));
    expect(await policy.forProperty(db('paystack', 'none'), 'property')).toEqual({
      provider: 'paystack',
      card: true,
      roomCharge: false,
    });
    expect(await policy.forProperty(db('stripe', 'local_ledger'), 'property')).toEqual({
      provider: 'stripe',
      card: false,
      roomCharge: true,
    });
  });
  it('withholds card when the gateway key is missing', async () => {
    const policy = new AssistedPaymentPolicy(new ConfigService({ ...config, psp: {} }));
    expect((await policy.forProperty(db('paystack', 'local_ledger'), 'property')).card).toBe(false);
  });
});
