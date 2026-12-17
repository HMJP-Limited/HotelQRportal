import { folioBridge } from '../integrations/hotel-bridge.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

@Injectable()
export class AssistedPaymentPolicy {
  constructor(private readonly config: ConfigService) {}
  async forProperty(db: Prisma.TransactionClient, propertyId: string) {
    const saved = await db.propertyIntegrationConfig.findUnique({
      where: { propertyId },
      select: { pspProvider: true, pmsProvider: true },
    });
    const defaultProvider = this.config.get<string>('psp.provider') ?? 'paystack';
    const provider = saved?.pspProvider ?? defaultProvider;
    const secret = this.config.get<string>(`psp.${provider}SecretKey`);
    const generic = this.config.get<string>('psp.secretKey');
    const webhook = this.config.get<string>(`psp.${provider}WebhookSecret`);
    const genericWebhook = this.config.get<string>('psp.webhookSecret');
    // Generic credentials belong to the deployment's selected provider.
    const usable = (specific: string | undefined, fallback: string | undefined) =>
      Boolean(specific?.trim() && (provider === defaultProvider || specific !== fallback));
    const keyReady =
      usable(secret, generic) || Boolean(provider === defaultProvider && generic?.trim());
    const webhookReady =
      usable(webhook, genericWebhook) ||
      Boolean(provider === defaultProvider && genericWebhook?.trim());
    const pms = saved?.pmsProvider ?? this.config.get<string>('pms.adapter') ?? 'local_ledger';
    return {
      provider,
      card:
        ['paystack', 'stripe', 'flutterwave'].includes(provider) &&
        keyReady &&
        (provider === 'paystack' || webhookReady) &&
        Boolean(this.config.get<string>('staff.publicOrigin')),
      roomCharge:
        Buffer.byteLength(this.config.get<string>('jwt.secret') ?? '') >= 32 &&
        (pms === 'local_ledger' || !!folioBridge(propertyId, pms)),
    };
  }
}
