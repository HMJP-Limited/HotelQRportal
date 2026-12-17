import { IntegrationKeys } from './integration-keys.js';
import { BadRequestException, Optional, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { FirsProviderConfigInput, PropertyIntegrationConfig } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class IntegrationConfigService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Optional() readonly keys?: IntegrationKeys,
  ) {}

  async get(propertyId: string) {
    await this.requireProperty(propertyId);
    const stored = await this.prisma.propertyIntegrationConfig.findUnique({
      where: { propertyId },
    });
    return stored ?? this.defaults(propertyId);
  }

  async update(propertyId: string, input: PropertyIntegrationConfig, actorId: string) {
    const before = await this.get(propertyId);
    if (this.keys && input.pspProvider !== before.pspProvider) {
      const status = await this.keys.status(propertyId, input.pspProvider);
      if (!status.revision && !status.serverConfigured)
        throw new BadRequestException(
          'Set up credentials for this payment provider before switching.',
        );
    }
    if (
      this.keys &&
      input.pmsProvider !== before.pmsProvider &&
      !['none', 'local_ledger'].includes(input.pmsProvider) &&
      !(await this.keys.bridge(propertyId, input.pmsProvider))
    )
      throw new BadRequestException(
        'Configure the approved folio bridge and token before switching.',
      );
    const updated = await this.prisma.propertyIntegrationConfig.upsert({
      where: { propertyId },
      create: { propertyId, ...input },
      update: input,
    });
    await this.audit.log({
      actorId,
      actorType: 'staff',
      propertyId,
      action: 'admin.integration_config.updated',
      targetType: 'property',
      targetId: propertyId,
      before: this.auditShape(before),
      after: this.auditShape(updated),
    });
    return updated;
  }

  async getFirs(propertyId: string) {
    await this.requireProperty(propertyId);
    const stored = await this.prisma.firsProviderConfig.findUnique({ where: { propertyId } });
    return stored ?? this.firsDefaults(propertyId);
  }

  async updateFirs(propertyId: string, input: FirsProviderConfigInput, actorId: string) {
    const before = await this.getFirs(propertyId);
    if (input.provider === 'nibss_ninvoicex') {
      const status = await this.keys?.status(
        propertyId,
        input.mode === 'live' ? 'nibss-live' : 'nibss-sandbox',
      );
      if (
        !status?.endpointReady ||
        (!status.revision && !status.serverConfigured) ||
        (input.credentialsRef === 'managed' && !status.revision)
      )
        throw new BadRequestException(
          'Configure credentials and approved NInvoiceX endpoints for this mode before enabling it.',
        );
    }
    const updated = await this.prisma.firsProviderConfig.upsert({
      where: { propertyId },
      create: { propertyId, ...input },
      update: input,
    });
    await this.audit.log({
      actorId,
      actorType: 'staff',
      propertyId,
      action: 'admin.firs_config.updated',
      targetType: 'property',
      targetId: propertyId,
      before: this.firsAuditShape(before),
      after: this.firsAuditShape(updated),
    });
    return updated;
  }

  private requireProperty(propertyId: string) {
    return this.prisma.property
      .findUnique({ where: { id: propertyId }, select: { id: true } })
      .then((property) => {
        if (!property) throw new NotFoundException('Property not found');
        return property;
      });
  }

  private defaults(propertyId: string) {
    return {
      id: null,
      propertyId,
      pmsProvider: this.config.get<string>('pms.adapter') ?? 'local_ledger',
      pmsCredentialsRef: null,
      pspProvider: this.config.get<string>('psp.provider') ?? 'paystack',
      pspCredentialsRef: null,
      printerProvider: 'none',
      printerEndpoint: null,
      printerCredentialsRef: null,
      createdAt: null,
      updatedAt: null,
    };
  }

  private firsDefaults(propertyId: string) {
    const mode = this.config.get<string>('firs.mode') ?? 'disabled';
    return {
      id: null,
      propertyId,
      provider: mode === 'disabled' ? 'none' : (this.config.get<string>('firs.provider') ?? 'none'),
      mode,
      merchantTin: this.config.get<string>('firs.merchantTin') || null,
      credentialsRef: null,
      transmissionSchedule: '24h',
      createdAt: null,
      updatedAt: null,
    };
  }

  private auditShape(config: {
    pmsProvider: string;
    pmsCredentialsRef: string | null;
    pspProvider: string;
    pspCredentialsRef: string | null;
    printerProvider: string;
    printerEndpoint: string | null;
    printerCredentialsRef: string | null;
  }) {
    return {
      pmsProvider: config.pmsProvider,
      pmsCredentialsConfigured: Boolean(config.pmsCredentialsRef),
      pspProvider: config.pspProvider,
      pspCredentialsConfigured: Boolean(config.pspCredentialsRef),
      printerProvider: config.printerProvider,
      printerEndpoint: config.printerEndpoint,
      printerCredentialsConfigured: Boolean(config.printerCredentialsRef),
    };
  }

  private firsAuditShape(config: {
    provider: string;
    mode: string;
    merchantTin: string | null;
    credentialsRef: string | null;
    transmissionSchedule: string;
  }) {
    return {
      provider: config.provider,
      mode: config.mode,
      merchantTinConfigured: Boolean(config.merchantTin),
      credentialsConfigured: Boolean(config.credentialsRef),
      transmissionSchedule: config.transmissionSchedule,
    };
  }
}
