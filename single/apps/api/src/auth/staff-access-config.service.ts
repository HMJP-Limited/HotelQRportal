import type { StaffTimeoutPolicy } from '@hotelqr/contracts';
import { readStaffTimeouts } from './staff-timeouts.js';
import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { CorporateSsoConfig } from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { MfaService } from './mfa.service.js';
import { oidcUrl } from './oidc-http.js';

@Injectable()
export class StaffAccessConfigService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly encryption: MfaService,
  ) {}
  async assertOwner(actor: StaffUserData, propertyId: string) {
    const owners = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!owners.length)
      throw new ForbiddenException('Only the hotel super admin can manage staff access');
    const scope = await resolveStaffTenantScope(this.prisma, owners);
    if (!scope.propertyIds.has(propertyId))
      throw new ForbiddenException('Property is outside your hotel');
  }
  async timeoutPolicy(actor: StaffUserData, propertyId: string) {
    await this.assertOwner(actor, propertyId);
    return readStaffTimeouts(this.prisma, propertyId);
  }
  async saveTimeouts(
    actor: StaffUserData,
    propertyId: string,
    policy: StaffTimeoutPolicy,
    revision: number,
  ) {
    await this.assertOwner(actor, propertyId);
    return this.prisma.$transaction(async (tx) => {
      const current = await readStaffTimeouts(tx, propertyId);
      const changed = await tx.property.updateMany({
        where: { id: propertyId, staffTimeoutRevision: revision },
        data: { staffTimeoutPolicy: policy, staffTimeoutRevision: { increment: 1 } },
      });
      if (!changed.count)
        throw new ConflictException(
          'Timeout settings changed. Reload the saved values before editing again.',
        );
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId,
          action: 'staff.timeouts.updated',
          targetType: 'property',
          targetId: propertyId,
          before: current.policy,
          after: policy,
        },
      });
      return { policy, revision: revision + 1 };
    });
  }

  async publicPropertyId() {
    const anchor =
      this.config.get<string>('staff.authPropertyId') ||
      this.config.get<string>('sso.defaultPropertyId');
    if (!anchor && this.config.get<string>('deploymentMode') !== 'single') return null;
    const property = await this.prisma.property.findFirst({
      where: anchor
        ? { id: anchor, status: 'active' }
        : {
            status: 'active',
            roleAssignments: {
              some: { role: 'group_admin', outletId: null, user: { status: 'active' } },
            },
          },
      select: { id: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return property?.id ?? null;
  }
  async badgeEnabled(propertyId?: string | null) {
    const id = propertyId ?? (await this.publicPropertyId());
    const stored = id
      ? await this.prisma.staffAccessConfig.findUnique({
          where: { propertyId: id },
          select: { badgeEnabled: true },
        })
      : null;
    return stored?.badgeEnabled ?? this.config.get<boolean>('staff.badgeAuthEnabled') ?? false;
  }
  redirectUri() {
    const origin = this.config.get<string>('staff.publicOrigin');
    if (!origin) throw new BadRequestException('The HTTPS staff portal origin must be configured');
    return `${oidcUrl(origin).origin}/api/v1/auth/sso/callback`;
  }
  async runtime() {
    const propertyId = await this.publicPropertyId();
    const stored = propertyId
      ? await this.prisma.staffAccessConfig.findUnique({ where: { propertyId } })
      : null;
    if (stored)
      return {
        ...stored,
        enabled: stored.ssoEnabled,
        clientSecret: stored.clientSecretEncrypted
          ? this.encryption.decrypt(stored.clientSecretEncrypted)
          : '',
        redirectUri: this.redirectUri(),
        version: `${stored.propertyId}:${stored.revision}`,
      };
    return {
      propertyId: propertyId ?? '',
      enabled: Boolean(this.config.get<string>('sso.issuer')),
      provider: 'oidc',
      label: 'Corporate SSO',
      issuer: this.config.get<string>('sso.issuer') ?? '',
      clientId: this.config.get<string>('sso.clientId') ?? '',
      clientSecret: this.config.get<string>('sso.clientSecret') ?? '',
      redirectUri: this.config.get<string>('sso.redirectUri') ?? '',
      allowedEmailDomains: this.config.get<string[]>('sso.allowedEmailDomains') ?? [],
      autoProvision: this.config.get<boolean>('sso.autoProvision') ?? false,
      defaultRole:
        this.config.get<string>('sso.defaultRole') === 'manager'
          ? 'supervisor'
          : (this.config.get<string>('sso.defaultRole') ?? 'front_desk'),
      version: createHash('sha256')
        .update(
          JSON.stringify(
            [
              'sso.issuer',
              'sso.clientId',
              'sso.clientSecret',
              'sso.redirectUri',
              'sso.allowedEmailDomains',
            ].map((key) => this.config.get(key)),
          ),
        )
        .digest('hex'),
    };
  }
  async read(actor: StaffUserData, propertyId: string) {
    await this.assertOwner(actor, propertyId);
    const stored = await this.prisma.staffAccessConfig.findUnique({ where: { propertyId } });
    return {
      badgeEnabled: await this.badgeEnabled(propertyId),
      sso: {
        enabled: stored?.ssoEnabled ?? false,
        provider: stored?.provider ?? 'entra',
        label: stored?.label ?? 'Corporate SSO',
        issuer: stored?.issuer ?? '',
        clientId: stored?.clientId ?? '',
        secretConfigured: Boolean(stored?.clientSecretEncrypted),
        allowedEmailDomains: stored?.allowedEmailDomains ?? [],
        autoProvision: stored?.autoProvision ?? false,
        defaultRole: stored?.defaultRole ?? 'front_desk',
        testedAt: stored?.testedAt ?? null,
        revision: stored?.revision ?? 0,
        redirectUri: this.redirectUri(),
      },
    };
  }
  async save(actor: StaffUserData, propertyId: string, input: CorporateSsoConfig) {
    await this.assertOwner(actor, propertyId);
    const issuer = oidcUrl(input.issuer).toString().replace(/\/$/, '');
    const host = new URL(issuer).hostname;
    if (input.provider === 'google' && issuer !== 'https://accounts.google.com')
      throw new BadRequestException('Google Workspace uses https://accounts.google.com');
    if (
      input.provider === 'entra' &&
      !/^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]{36}\/v2\.0$/i.test(issuer)
    )
      throw new BadRequestException(
        'Use the tenant-specific Microsoft Entra issuer with your directory tenant ID',
      );
    if (input.provider === 'okta' && !/\.(okta\.com|okta-emea\.com|oktapreview\.com)$/.test(host))
      throw new BadRequestException(
        'Use your Okta organisation issuer; use Custom OIDC for a custom domain',
      );
    const current = await this.prisma.staffAccessConfig.findUnique({ where: { propertyId } });
    const connectionChanged =
      current &&
      (current.issuer !== issuer ||
        current.clientId !== input.clientId ||
        current.provider !== input.provider);
    if ((connectionChanged || !current?.clientSecretEncrypted) && !input.clientSecret)
      throw new BadRequestException('A new client secret is required for this connection');
    const secret = input.clientSecret
      ? this.encryption.encrypt(input.clientSecret)
      : current!.clientSecretEncrypted;
    const data = {
      ssoEnabled: input.enabled,
      provider: input.provider,
      label: input.label,
      issuer,
      clientId: input.clientId,
      clientSecretEncrypted: secret,
      allowedEmailDomains: input.allowedEmailDomains,
      autoProvision: input.autoProvision,
      defaultRole: input.defaultRole,
      testedAt: null,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.staffAccessConfig.upsert({
        where: { propertyId },
        create: { propertyId, ...data, revision: 1 },
        update: { ...data, revision: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'staff.sso.configured',
          targetType: 'staff_access_config',
          targetId: propertyId,
          after: {
            provider: input.provider,
            enabled: input.enabled,
            issuer,
            allowedEmailDomains: input.allowedEmailDomains,
            autoProvision: input.autoProvision,
            defaultRole: input.defaultRole,
            secretChanged: Boolean(input.clientSecret),
          },
        },
      });
    });
    return this.read(actor, propertyId);
  }
  async setBadges(actor: StaffUserData, propertyId: string, enabled: boolean) {
    await this.assertOwner(actor, propertyId);
    await this.prisma.$transaction(async (tx) => {
      await tx.staffAccessConfig.upsert({
        where: { propertyId },
        create: { propertyId, badgeEnabled: enabled },
        update: { badgeEnabled: enabled },
      });
      if (!enabled) {
        const users = await tx.user.findMany({
          where: { OR: [{ propertyId }, { roleAssignments: { some: { propertyId } } }] },
          select: { id: true },
        });
        const ids = users.map((u) => u.id);
        await tx.user.updateMany({
          where: { id: { in: ids } },
          data: { authVersion: { increment: 1 } },
        });
        await tx.staffRefreshSession.updateMany({
          where: { userId: { in: ids }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'staff.badge.policy_changed',
          targetType: 'staff_access_config',
          targetId: propertyId,
          after: { enabled },
        },
      });
    });
    return { enabled };
  }
}
