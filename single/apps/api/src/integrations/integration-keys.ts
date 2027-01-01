import { readFileSync } from 'node:fs';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  integrationFields,
  privateIntegrationField,
  type IntegrationService,
  type IntegrationStatus,
  type IntegrationWrite,
} from '@hotelqr/contracts';
import { z } from 'zod';
import { ReportCrypto } from '../reports/report-storage.js';
import { folioBridge, folioDestination } from './hotel-bridge.js';

type Values = Record<string, string>;
const aad = (propertyId: string, service: string) =>
  JSON.stringify(['hotelqr-integration-v1', propertyId, service]);

export function deploymentGatewayFields(config: ConfigService, provider: string) {
  if (config.get('psp.propertyOnly') === true) return { secretKey: '', webhookSecret: '' };
  const primary = provider === (config.get<string>('psp.provider') ?? 'paystack');
  const field = (suffix: string, fallback: string) => {
    const key = config.get<string>('psp.' + provider + suffix)?.trim();
    const shared = config.get<string>('psp.' + fallback)?.trim();
    return primary ? key || shared || '' : key && key !== shared ? key : '';
  };
  return {
    secretKey: field('SecretKey', 'secretKey'),
    webhookSecret: field('WebhookSecret', 'webhookSecret'),
  };
}
export function deploymentGatewayReady(config: ConfigService, provider: string) {
  const { secretKey, webhookSecret } = deploymentGatewayFields(config, provider);
  return Boolean(secretKey && (provider === 'paystack' || webhookSecret));
}

export function integrationCrypto(config: ConfigService) {
  // A separate deployment key keeps provider credentials independent of report key rotation.
  const keyFile = process.env.HOTELQR_INTEGRATION_KEY_FILE;
  if (keyFile) {
    const key = readFileSync(keyFile, 'utf8').trim();
    if (!/^[A-Za-z0-9+/]{43}=$/.test(key)) throw new Error('Invalid integration encryption key');
    return new ReportCrypto(
      new ConfigService({ privacy: { encryptionKey: key }, nodeEnv: 'production' }),
    );
  } else {
    return new ReportCrypto(config);
  }
}

@Injectable()
export class IntegrationKeys {
  private readonly crypto: ReportCrypto;
  constructor(
    private readonly db: PrismaClient,
    private readonly config: ConfigService,
  ) {
    this.crypto = integrationCrypto(config);
  }
  private read(propertyId: string, service: string, ciphertext: string): Values {
    return JSON.parse(this.crypto.decrypt(ciphertext, aad(propertyId, service)));
  }
  async credentials(propertyId: string, service: string) {
    const row = await this.db.integrationSecret.findUnique({
      where: { propertyId_service: { propertyId, service } },
    });
    return row ? this.read(propertyId, service, row.ciphertext) : null;
  }
  // URLs are provisioned by operations. A browser cannot direct a stored token to a different host.
  private endpoints(mode: string) {
    const prefix = mode === 'sandbox' ? 'FIRS_SANDBOX_' : 'FIRS_LIVE_';
    const same = this.config.get('firs.mode') === mode;
    const baseUrl =
      process.env[prefix + 'BASE_URL'] || (same && this.config.get<string>('firs.baseUrl'));
    const tokenUrl =
      process.env[prefix + 'TOKEN_URL'] || (same && this.config.get<string>('firs.tokenUrl'));
    const safe = (s: string) => {
      try {
        const u = new URL(s);
        return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
      } catch {
        return false;
      }
    };
    return baseUrl && tokenUrl && safe(baseUrl) && safe(tokenUrl) ? { baseUrl, tokenUrl } : null;
  }
  async invoice(propertyId: string, mode: string) {
    const profile = await this.credentials(propertyId, 'nibss-' + mode);
    if (!profile) return null;
    const endpoints = this.endpoints(mode);
    if (!endpoints)
      throw new ServiceUnavailableException(
        'The NInvoiceX endpoints for this mode are not configured.',
      );
    return new ConfigService({ firs: { ...profile, ...endpoints } });
  }
  async bridge(propertyId: string, vendor: string) {
    const destination = folioDestination(propertyId, vendor);
    if (!destination) return;
    const saved = await this.credentials(propertyId, vendor);
    return folioBridge(propertyId, vendor, saved?.token);
  }
  async status(propertyId: string, service: IntegrationService): Promise<IntegrationStatus> {
    const row = await this.db.integrationSecret.findUnique({
      where: { propertyId_service: { propertyId, service } },
    });
    const profile = row ? this.read(propertyId, service, row.ciphertext) : {};
    const fields = Object.fromEntries(
      Object.entries(profile).filter(([name]) => !privateIntegrationField(name)),
    );
    const invoice = service.startsWith('nibss-'),
      bridge = 'token' in integrationFields[service];
    const mode = service.slice(6);
    return {
      revision: row?.revision ?? 0,
      fields,
      endpointReady: invoice
        ? !!this.endpoints(mode)
        : bridge
          ? !!folioDestination(propertyId, service)
          : true,
      serverConfigured: invoice
        ? this.config.get('firs.mode') === mode &&
          this.config.get('firs.provider') === 'nibss_ninvoicex'
        : bridge
          ? !!folioBridge(propertyId, service)
          : deploymentGatewayReady(this.config, service),
    };
  }
  async save(
    propertyId: string,
    service: IntegrationService,
    input: IntegrationWrite,
    actorId: string,
  ) {
    const schema = integrationFields[service];
    const stale = () =>
      new ConflictException('These credentials changed. Reopen setup before saving.');
    try {
      await this.db.$transaction(async (tx) => {
        const current = await tx.integrationSecret.findUnique({
          where: { propertyId_service: { propertyId, service } },
        });
        if ((current?.revision ?? 0) !== input.revision) throw stale();
        const fields = Object.keys(schema);
        if (
          !Object.keys(input.values).length ||
          Object.keys(input.values).some((k) => !fields.includes(k))
        )
          throw new BadRequestException('Unexpected credential fields.');
        const values: Values = {
          ...(current ? this.read(propertyId, service, current.ciphertext) : {}),
          ...input.values,
        };
        for (const [name, label] of Object.entries(schema)) {
          if (
            service === 'paystack' &&
            name === 'secretKey' &&
            /^sk_test_/i.test(values[name]?.trim() ?? '')
          )
            throw new BadRequestException('Use Testing & Compliance for test keys.');
          if (
            service === 'paystack' &&
            name === 'previousWebhookSecret' &&
            values[name] === 'retire-previous'
          )
            delete values[name];
          if (
            service === 'paystack' &&
            ['webhookSecret', 'previousWebhookSecret'].includes(name) &&
            !values[name]
          )
            continue;
          const value = values[name];
          if (
            !value ||
            (privateIntegrationField(name)
              ? value.length < (name === 'token' ? 32 : 8)
              : value.length > 200) ||
            (name === 'supplierEmail' && !z.string().email().safeParse(value).success) ||
            (['secretKey', 'token'].includes(name) && /\s/.test(value))
          )
            throw new BadRequestException('Check the ' + label + ' field.');
        }
        const ciphertext = this.crypto.encrypt(JSON.stringify(values), aad(propertyId, service));
        if (current) {
          const changed = await tx.integrationSecret.updateMany({
            where: { propertyId, service, revision: current.revision },
            data: { ciphertext, revision: { increment: 1 } },
          });
          if (!changed.count) throw stale();
        } else await tx.integrationSecret.create({ data: { propertyId, service, ciphertext } });
        await tx.auditLog.create({
          data: {
            propertyId,
            actorId,
            actorType: 'staff',
            action: 'admin.integration_credentials.updated',
            targetType: 'property',
            targetId: propertyId,
            after: { service, revision: input.revision + 1 },
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw stale();
      throw error;
    }
    return this.status(propertyId, service);
  }
}
