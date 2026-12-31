import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, type Prisma } from '@prisma/client';
import type { ScimPatch, ScimUserInput } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import { authLookupDigest } from './auth-digest.js';

const userSchema = 'urn:ietf:params:scim:schemas:core:2.0:User';

@Injectable()
export class ScimService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async list(filter?: string, startIndex = 1, count = 100) {
    if (!Number.isInteger(startIndex) || startIndex < 1 || !Number.isInteger(count) || count < 0) {
      throw new BadRequestException('SCIM pagination values are invalid');
    }
    const userName = this.parseFilter(filter);
    const skip = Math.max(0, startIndex - 1);
    const take = Math.min(count, 100);
    const where = {
      ...(userName ? { email: userName } : {}),
      roleAssignments: { some: { propertyId: this.defaultPropertyId() } },
    };
    const [users, totalResults] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { email: 'asc' }, skip, take }),
      this.prisma.user.count({ where }),
    ]);
    return {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
      totalResults,
      startIndex: totalResults ? skip + 1 : 1,
      itemsPerPage: users.length,
      Resources: users.map((user) => this.resource(user)),
    };
  }

  async get(id: string) {
    const user = await this.scopedUser(id);
    return this.resource(user);
  }

  async create(input: ScimUserInput) {
    const email = input.userName.toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ email }, ...(input.externalId ? [{ scimExternalId: input.externalId }] : [])],
      },
    });
    if (
      existing?.scimExternalId &&
      input.externalId &&
      existing.scimExternalId !== input.externalId
    ) {
      throw new ConflictException('SCIM identity conflicts with an existing staff account');
    }
    const propertyId = this.defaultPropertyId();
    const user = existing
      ? await this.updateIdentity(existing, {
          email,
          name: input.name?.formatted ?? existing.name,
          status: input.active ? 'active' : 'inactive',
          ...(input.externalId ? { scimExternalId: input.externalId } : {}),
        })
      : await this.prisma.user.create({
          data: {
            email,
            name: input.name?.formatted ?? email,
            status: input.active ? 'active' : 'inactive',
            propertyId,
            scimExternalId: input.externalId,
          },
        });
    await this.ensureRole(user.id, propertyId);
    await this.audit?.log({
      actorType: 'scim',
      propertyId,
      action: existing ? 'scim.user.updated' : 'scim.user.provisioned',
      targetType: 'user',
      targetId: user.id,
      before: existing
        ? { email: existing.email, name: existing.name, status: existing.status }
        : undefined,
      after: { email: user.email, name: user.name, status: user.status },
    });
    return this.resource(user);
  }

  async replace(id: string, input: ScimUserInput) {
    const existing = await this.scopedUser(id);
    const user = await this.updateIdentity(existing, {
      email: input.userName.toLowerCase(),
      name: input.name?.formatted ?? input.userName,
      status: input.active ? 'active' : 'inactive',
      scimExternalId: input.externalId ?? null,
    });
    await this.audit?.log({
      actorType: 'scim',
      propertyId: this.defaultPropertyId(),
      action: 'scim.user.replaced',
      targetType: 'user',
      targetId: id,
      after: { email: user.email, name: user.name, status: user.status },
    });
    return this.resource(user);
  }

  async patch(id: string, patch: ScimPatch) {
    const existing = await this.scopedUser(id);
    const data: { email?: string; name?: string; status?: string } = {};
    for (const operation of patch.Operations) {
      const path = operation.path?.toLowerCase();
      if (!path && operation.value && typeof operation.value === 'object') {
        const value = operation.value as Record<string, unknown>;
        if (typeof value.active === 'boolean') data.status = value.active ? 'active' : 'inactive';
        if (typeof value.userName === 'string') data.email = this.email(value.userName);
        const name = value.name as Record<string, unknown> | undefined;
        if (typeof name?.formatted === 'string') data.name = this.name(name.formatted);
        continue;
      }
      if (path === 'active') {
        if (operation.op === 'remove') data.status = 'inactive';
        else if (typeof operation.value === 'boolean')
          data.status = operation.value ? 'active' : 'inactive';
        else throw new BadRequestException('SCIM active must be boolean');
      } else if (path === 'username') {
        if (operation.op === 'remove') throw new BadRequestException('SCIM userName is required');
        data.email = this.email(operation.value);
      } else if (path === 'name.formatted') {
        data.name = operation.op === 'remove' ? existing.email : this.name(operation.value);
      } else {
        throw new BadRequestException(`Unsupported SCIM patch path: ${operation.path ?? '(root)'}`);
      }
    }
    const user = await this.updateIdentity(existing, data);
    await this.audit?.log({
      actorType: 'scim',
      propertyId: this.defaultPropertyId(),
      action: 'scim.user.patched',
      targetType: 'user',
      targetId: id,
      before: { email: existing.email, name: existing.name, status: existing.status },
      after: { email: user.email, name: user.name, status: user.status },
    });
    return this.resource(user);
  }

  async deactivate(id: string) {
    const existing = await this.scopedUser(id);
    await this.updateIdentity(existing, { status: 'inactive' });
    await this.audit?.log({
      actorType: 'scim',
      propertyId: this.defaultPropertyId(),
      action: 'scim.user.deactivated',
      targetType: 'user',
      targetId: id,
    });
  }

  private async updateIdentity(
    existing: { id: string; email: string; status: string },
    data: Prisma.UserUpdateInput,
  ) {
    const nextStatus = typeof data.status === 'string' ? data.status : existing.status;
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(nextStatus !== existing.status ? { authVersion: { increment: 1 } } : {}),
        },
      });
      if (nextStatus !== 'active') {
        const now = new Date();
        await Promise.all([
          tx.staffRefreshSession.updateMany({
            where: { userId: existing.id, revokedAt: null },
            data: { revokedAt: now },
          }),
          tx.staffAuthChallenge.deleteMany({ where: { userId: existing.id } }),
          tx.staffBadge.updateMany({
            where: { userId: existing.id, revokedAt: null },
            data: { revokedAt: now },
          }),
          tx.staffCredentialToken.updateMany({
            where: { userId: existing.id, consumedAt: null, revokedAt: null },
            data: { revokedAt: now },
          }),
        ]);
      } else {
        await tx.staffAuthThrottle.deleteMany({
          where: {
            principalHash: {
              in: await Promise.all(
                [existing.email, user.email].map((email) =>
                  authLookupDigest(`password:${email.toLowerCase()}`),
                ),
              ),
            },
          },
        });
      }
      return user;
    });
  }

  private async scopedUser(id: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        id,
        roleAssignments: { some: { propertyId: this.defaultPropertyId() } },
      },
    });
    if (!user) throw new NotFoundException('SCIM user not found');
    return user;
  }

  private async ensureRole(userId: string, propertyId: string) {
    const role = this.defaultRole();
    const existing = await this.prisma.roleAssignment.findFirst({
      where: { userId, propertyId, role, outletId: null },
    });
    if (!existing) {
      await this.prisma.roleAssignment.create({
        data: { userId, propertyId, role, scope: 'hotel' },
      });
    }
  }

  private resource(user: {
    id: string;
    email: string;
    name: string;
    status: string;
    scimExternalId: string | null;
    createdAt: Date;
  }) {
    return {
      schemas: [userSchema],
      id: user.id,
      ...(user.scimExternalId ? { externalId: user.scimExternalId } : {}),
      userName: user.email,
      active: user.status === 'active',
      name: { formatted: user.name },
      meta: { resourceType: 'User', created: user.createdAt.toISOString() },
    };
  }

  private parseFilter(filter?: string) {
    if (!filter) return undefined;
    const match = /^userName\s+eq\s+"([^"]+)"$/i.exec(filter.trim());
    if (!match?.[1]) throw new BadRequestException('Only userName eq filters are supported');
    return this.email(match[1]);
  }

  private email(value: unknown) {
    if (typeof value !== 'string') {
      throw new BadRequestException('SCIM userName must be an email address');
    }
    const normalized = value.trim().toLowerCase();
    const at = normalized.indexOf('@');
    const domain = at >= 0 ? normalized.slice(at + 1) : '';
    const dot = domain.lastIndexOf('.');
    const hasWhitespaceOrControl = Array.from(normalized).some(
      (character) => character.trim() === '' || character.charCodeAt(0) < 33,
    );
    if (
      normalized.length < 5 ||
      normalized.length > 254 ||
      hasWhitespaceOrControl ||
      at < 1 ||
      at !== normalized.lastIndexOf('@') ||
      at > 64 ||
      dot < 1 ||
      dot === domain.length - 1
    ) {
      throw new BadRequestException('SCIM userName must be an email address');
    }
    return normalized;
  }

  private name(value: unknown) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 160) {
      throw new BadRequestException('SCIM formatted name is invalid');
    }
    return value.trim();
  }

  private defaultPropertyId() {
    const value = this.config.get<string>('sso.defaultPropertyId')?.trim();
    if (!value) throw new ServiceUnavailableException('SSO_DEFAULT_PROPERTY_ID is not configured');
    return value;
  }

  private defaultRole() {
    const role = this.config.get<string>('sso.defaultRole')?.trim() ?? '';
    if (
      ![
        'property_admin',
        'supervisor',
        'kitchen',
        'bar',
        'waiter',
        'runner',
        'front_desk',
      ].includes(role)
    ) {
      throw new ServiceUnavailableException('SSO_DEFAULT_ROLE is invalid');
    }
    return role;
  }
}
