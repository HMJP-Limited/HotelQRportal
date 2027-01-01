import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { integrationCrypto } from '../integrations/integration-keys.js';
import { retiredUrls } from './retired-setup.js';

const service = 'cloudflare-cache';
const revision = z.number().int().nonnegative();
const command = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      revision,
      zone: z
        .string()
        .trim()
        .regex(/^[a-f\d]{32}$/i),
      token: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_.-]{20,512}$/),
    })
    .strict(),
  z.object({ action: z.literal('test'), revision }).strict(),
  z.object({ action: z.literal('remove'), revision }).strict(),
  z
    .object({ action: z.literal('purge'), revision, confirm: z.literal('retired-auto-setup') })
    .strict(),
]);
type Settings = {
  zone?: string;
  token?: string;
  verified?: string;
  expires?: string;
  started?: number;
  last?: { at: string; accepted: number; ok: boolean };
};
const stale = () => new ConflictException('Settings changed. Refresh and try again.');
const aad = (property: string) => JSON.stringify(['hotelqr-cloudflare-v1', property]);
function status(s: Settings, revision: number) {
  return {
    revision,
    zone: s.zone ?? '',
    configured: !!s.token,
    verified: s.verified,
    expires: s.expires,
    last: s.last,
    busy: !!s.started && Date.now() - s.started < 90000,
    urls: retiredUrls,
  };
}
async function cloud(token: string, zone?: string, files?: string[]) {
  const response = await fetch(
    'https://api.cloudflare.com/client/v4/' +
      (zone ? 'zones/' + zone + '/purge_cache' : 'user/tokens/verify'),
    {
      method: zone ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: files ? JSON.stringify({ files }) : undefined,
    },
  );
  const data = (await response.json()) as {
    success: boolean;
    result?: { status?: string; expires_on?: string; id?: string };
  };
  if (
    !response.ok ||
    data.success !== true ||
    !data.result ||
    (zone ? !data.result.id : data.result.status !== 'active')
  )
    throw Error('Cloudflare declined request');
  return data.result;
}
@Controller('api/v1/superadmin/cloudflare/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class CloudflareController {
  private readonly crypto;
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    config: ConfigService,
  ) {
    this.crypto = integrationCrypto(config);
  }
  private async load(actor: StaffUserData, propertyId: string) {
    const roles = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (
      !roles.length ||
      !(await resolveStaffTenantScope(this.db, roles)).propertyIds.has(propertyId)
    )
      throw new ForbiddenException();
    const row = await this.db.integrationSecret.findUnique({
      where: { propertyId_service: { propertyId, service } },
    });
    const settings: Settings = row
      ? JSON.parse(this.crypto.decrypt(row.ciphertext, aad(propertyId)))
      : {};
    return { settings, rev: row?.revision ?? 0 };
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    const { settings, rev } = await this.load(actor, p);
    return status(settings, rev);
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async write(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') step: string,
    @Body() body: unknown,
  ) {
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage Cloudflare.' },
      });
    const input = command.safeParse(body);
    if (!input.success) throw new BadRequestException('Check your Cloudflare settings.');
    const c = input.data;
    const { settings: s, rev } = await this.load(actor, propertyId);
    if (rev !== c.revision || status(s, rev).busy) throw stale();
    const store = async (next: Settings, revision: number, action: string) => {
      const ciphertext = this.crypto.encrypt(JSON.stringify(next), aad(propertyId));
      await this.db.$transaction(async (tx) => {
        if (revision === 0) {
          const created = await tx.integrationSecret.createMany({
            data: [{ propertyId, service, ciphertext }],
            skipDuplicates: true,
          });
          if (!created.count) throw stale();
        } else {
          const changed = await tx.integrationSecret.updateMany({
            where: { propertyId, service, revision },
            data: { ciphertext, revision: { increment: 1 } },
          });
          if (!changed.count) throw stale();
        }
        await tx.auditLog.create({
          data: {
            propertyId,
            actorType: 'staff',
            actorId: actor.id,
            action: 'admin.cloudflare.' + action,
            targetType: 'property',
            targetId: propertyId,
            after: {
              revision: revision + 1,
              ...(action === 'purge_finished'
                ? { accepted: next.last?.accepted, ok: next.last?.ok }
                : {}),
            },
          },
        });
      });
      return status(next, revision + 1);
    };
    if (c.action === 'remove') return store({}, rev, 'removed');
    const token = c.action === 'save' ? c.token : s.token;
    if (!token) throw new BadRequestException('Save a token first.');
    if (c.action !== 'purge') {
      const verified = await cloud(token).catch(() => {
        throw new BadRequestException(
          'Token verification failed. Check the user token, expiry and Cloudflare connectivity.',
        );
      });
      const next = c.action === 'save' ? { zone: c.zone, token } : s;
      return store(
        { ...next, verified: new Date().toISOString(), expires: verified.expires_on },
        rev,
        c.action === 'save' ? 'saved' : 'tested',
      );
    }
    if (!s.zone || !s.verified) throw new BadRequestException('Test the token first.');
    await store({ ...s, started: Date.now() }, rev, 'purge_started');
    let accepted = 0;
    try {
      while (accepted < retiredUrls.length) {
        const batch = retiredUrls.slice(accepted, accepted + 100);
        await cloud(token, s.zone, batch);
        accepted += batch.length;
      }
    } catch {
      /* Persist partial progress without recording provider responses or credentials. */
    }
    return store(
      {
        ...s,
        started: undefined,
        last: { at: new Date().toISOString(), accepted, ok: accepted === retiredUrls.length },
      },
      rev + 1,
      'purge_finished',
    );
  }
}
