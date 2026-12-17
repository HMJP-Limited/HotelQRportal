import { IntegrationKeys, deploymentGatewayReady } from '../integrations/integration-keys.js';
import { folioBridge } from '../integrations/hotel-bridge.js';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

@Injectable()
export class AssistedPaymentPolicy {
  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly keys?: IntegrationKeys,
  ) {}
  async forProperty(db: Prisma.TransactionClient, propertyId: string) {
    const saved = await db.propertyIntegrationConfig.findUnique({
      where: { propertyId },
      select: { pspProvider: true, pmsProvider: true },
    });
    const defaultProvider = this.config.get<string>('psp.provider') ?? 'paystack';
    const provider = saved?.pspProvider ?? defaultProvider;
    const ready =
      deploymentGatewayReady(this.config, provider) ||
      !!(await this.keys?.credentials(propertyId, provider));
    const pms = saved?.pmsProvider ?? this.config.get<string>('pms.adapter') ?? 'local_ledger';
    return {
      provider,
      card:
        ['paystack', 'stripe', 'flutterwave'].includes(provider) &&
        ready &&
        Boolean(this.config.get<string>('staff.publicOrigin')),
      roomCharge:
        Buffer.byteLength(this.config.get<string>('jwt.secret') ?? '') >= 32 &&
        (pms === 'local_ledger' ||
          !!(this.keys ? await this.keys.bridge(propertyId, pms) : folioBridge(propertyId, pms))),
    };
  }
}
