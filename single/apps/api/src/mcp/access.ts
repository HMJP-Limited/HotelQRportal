import { teamAccess, teamPermissions } from '../auth/team-scope.js';
import { directorScope } from '../manager/director-policy.js';
import { areas, permits, profile } from '../manager/oversight-access.js';
import { breakfastAccess, type Rights } from '../order/breakfast-access.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { managementOnly } from '@hotelqr/contracts';
import { myTasks } from '../staff/tasks.js';
import { Redis } from 'ioredis';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient, type McpGrant, type McpClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { readStaffTimeouts } from '../auth/staff-timeouts.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export const groups = [
  'identity',
  'staff_invitations',
  'orders',
  'ordering',
  'kitchen',
  'delivery',
  'reception',
  'payments',
  'catalogue',
  'management',
  'finance',
  'reports',
  'printing',
  'staff_access',
  'hotel_controls',
] as const;
export type Group = (typeof groups)[number];
export const origin = () =>
  new URL(process.env.STAFF_MCP_ORIGIN ?? 'https://mcp.ternopildew.com').origin;
export const resource = () => origin() + '/mcp';
export const digest = (text: string) => createHash('sha256').update(text).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
export const urlSchema = z
  .url()
  .max(2048)
  .refine((value) => {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.hash && !u.username && !u.password;
  }, 'Use an exact HTTPS callback URL.');
export const roleNames = STAFF_ACCESS_GROUPS.map((r) => r.role);
export const clientSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    redirects: z.array(urlSchema).min(1).max(12),
    roles: z.array(z.enum(roleNames)).min(1).max(roleNames.length),
    groups: z.array(z.enum(groups)).min(1).max(groups.length),
    blockedTools: z
      .array(z.string().regex(/^[a-z_0-9]{1,80}$/))
      .max(512)
      .optional(),
    outletIds: z.array(z.uuid()).max(200),
  })
  .strict();
export const chatGptCallback = 'https://chatgpt.com/connector_platform_oauth_redirect';
function chatGptConnection(redirect: string) {
  if (!URL.canParse(redirect)) return false;
  const url = new URL(redirect);
  return (
    url.origin === 'https://chatgpt.com' &&
    /^\/connector\/oauth\/[A-Za-z0-9_-]{1,256}$/.test(url.pathname) &&
    redirect === url.origin + url.pathname
  );
}
const uuid = z.uuid();
const dynamicId = (id: string, redirect: string) => 'dcr_' + id + '_' + digest(redirect);
function allowedCallback(client: McpClient, redirect: string, dynamic: boolean) {
  return (
    Array.isArray(client.redirects) &&
    client.redirects.some(
      (registered) =>
        registered === redirect ||
        (dynamic && registered === chatGptCallback && chatGptConnection(redirect)),
    )
  );
}
const registration = z.object({
  redirect_uris: z.tuple([urlSchema]),
  token_endpoint_auth_method: z.literal('none').optional(),
  response_types: z.array(z.literal('code')).min(1).optional(),
  grant_types: z
    .array(z.enum(['authorization_code', 'refresh_token']))
    .min(1)
    .optional(),
});
const authorize = z.object({
  response_type: z.literal('code'),
  client_id: z.string().max(100),
  redirect_uri: urlSchema,
  state: z.string().max(1024).optional(),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal('S256'),
  resource: z.url().optional(),
  scope: z.string().max(300).optional(),
});
export type McpAccess = {
  actor: StaffUserData;
  grant: McpGrant;
  client: McpClient;
  reportsAllowed: boolean;
  team?: { read: boolean; export: boolean };
  directorRights?: string[];
  oversight?: string[];
  breakfast?: Rights;
  duty?: boolean;
  storeDuty?: boolean;
  sku?: string;
  groups: string[];
};
function valid<T>(value: T | null | undefined): T {
  if (!value) throw new ForbiddenException('MCP access is unavailable');
  return value;
}
@Injectable()
export class McpAccessService {
  private readonly cache: Redis;
  private housekeeping?: NodeJS.Timeout;
  constructor(
    readonly db: PrismaClient,
    private jwt: JwtAuthGuard,
    private config: ConfigService,
  ) {
    this.cache = new Redis(config.getOrThrow<string>('valkey.url'), {
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
    });
    this.cache.on('error', () => {});
  }
  onModuleInit() {
    this.housekeeping = setInterval(() => {
      void this.cleanup().catch(() =>
        Logger.warn('MCP expiry cleanup deferred', 'McpAccessService'),
      );
    }, 60000);
    this.housekeeping.unref();
  }
  onModuleDestroy() {
    clearInterval(this.housekeeping);
    this.cache.disconnect();
  }
  private async cleanup() {
    const now = new Date();
    await this.db.mcpCommand.updateMany({
      where: { status: 'pending', expiresAt: { lte: now } },
      data: { status: 'expired' },
    });
    await this.db.mcpCommand.updateMany({
      where: { status: 'processing', expiresAt: { lt: new Date(Date.now() - 900000) } },
      data: { status: 'needs_review' },
    });
    await this.db.mcpGrant.deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - 7 * 86400000) } },
    });
  }
  async throttle(a: McpAccess) {
    let counts: number[];
    try {
      counts = (await this.cache.eval(
        "local out={} for i,key in ipairs(KEYS) do local n=redis.call('INCR',key) if n==1 then redis.call('EXPIRE',key,60) end out[i]=n end return out",
        2,
        'mcp:rate:client:' + a.client.id,
        'mcp:rate:user:' + a.actor.id,
      )) as number[];
    } catch {
      throw new ServiceUnavailableException('MCP throttling service unavailable');
    }
    if (counts[0]! > 600 || counts[1]! > 120)
      throw new HttpException('MCP request limit reached. Retry in one minute.', 429);
  }
  // Metadata only. Live authentication, permissions and throttling are always
  // checked independently. A missed notification must not prevent a tool call.
  async rememberCatalogue(grantId: string, revision: string) {
    await this.cache
      .set('mcp:catalogue:' + grantId, revision, 'EX', 7 * 86400)
      .catch(() => Logger.warn('MCP discovery tracking unavailable', 'McpAccessService'));
  }
  async listedCatalogue(grantId: string) {
    return this.cache.get('mcp:catalogue:' + grantId).catch(() => null);
  }
  async needsCatalogueRefresh(grantId: string, revision: string) {
    if ((await this.listedCatalogue(grantId)) === revision) return false;
    // A client with a frozen snapshot may ignore the hint. Avoid a refresh loop.
    return (
      (await this.cache
        .set('mcp:notice:' + grantId + ':' + revision, '1', 'EX', 3600, 'NX')
        .catch(() => null)) === 'OK'
    );
  }
  async cacheActionLinks(command: string, values: Record<string, unknown>) {
    await this.cache.set('mcp:action-link:' + command, JSON.stringify(values), 'EX', 300);
  }
  async actionLinks(command: string) {
    const data = await this.cache.get('mcp:action-link:' + command);
    return data ? JSON.parse(data) : undefined;
  }
  quote(g: string, data: string) {
    return this.jwt.signJwt(
      { sub: g, type: 'mcp_order_quote', digest: digest(data), requestId: randomUUID() },
      300,
    );
  }
  verifyQuote(token: string, g: string, data: string) {
    try {
      const p = this.jwt.verifyJwt(token) as {
        type?: string;
        sub: string;
        digest?: string;
        requestId?: string;
      };
      if (p.type === 'mcp_order_quote' && p.sub === g && p.digest === digest(data) && p.requestId)
        return p.requestId;
    } catch {
      /* Invalid and expired signatures receive the same response below. */
    }
    throw new BadRequestException('Request a fresh quote for these items and prices.');
  }

  async client(id: string) {
    const c = valid(await this.db.mcpClient.findUnique({ where: { id } }));
    valid(
      c.enabled &&
        (await this.db.mcpPolicy.findUnique({ where: { propertyId: c.propertyId } }))?.enabled,
    );
    return c;
  }
  async register(metadata: unknown) {
    const input = registration.safeParse(metadata);
    if (
      !input.success ||
      (input.data.grant_types && !input.data.grant_types.includes('authorization_code'))
    )
      throw new BadRequestException('invalid_client_metadata');
    const [redirect] = input.data.redirect_uris;
    const pinned =
      this.config.get<string>('staff.authPropertyId') ||
      this.config.get<string>('sso.defaultPropertyId');
    if (!pinned && this.config.get<string>('deploymentMode') !== 'single')
      throw new ForbiddenException();
    const policies = await this.db.mcpPolicy.findMany({
      where: { enabled: true, ...(pinned ? { propertyId: pinned } : {}) },
      select: { propertyId: true },
      take: 2,
    });
    if (policies.length !== 1) throw new ForbiddenException();
    const matches = await this.db.mcpClient.findMany({
      where: {
        propertyId: policies[0]!.propertyId,
        enabled: true,
        redirects: {
          hasSome: chatGptConnection(redirect) ? [redirect, chatGptCallback] : [redirect],
        },
      },
      take: 2,
    });
    const [c] = matches;
    if (matches.length !== 1 || !c || !allowedCallback(c, redirect, true))
      throw new BadRequestException('invalid_redirect_uri');
    return {
      client_id: dynamicId(c.id, redirect),
      client_name: c.name,
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      scope: c.groups.join(' '),
    };
  }
  async begin(query: unknown) {
    const result = authorize.safeParse(query);
    if (!result.success) throw new BadRequestException('Invalid authorization request');
    const q = result.data;
    const dynamic = q.client_id.startsWith('dcr_');
    const id = dynamic ? q.client_id.slice(4, 40) : q.client_id;
    valid(
      uuid.safeParse(id).success && (!dynamic || q.client_id === dynamicId(id, q.redirect_uri)),
    );
    const c = await this.client(id);
    valid(
      allowedCallback(c, q.redirect_uri, dynamic) && (!q.resource || q.resource === resource()),
    );
    const requested = q.scope ? q.scope.split(' ').filter(Boolean) : c.groups;
    const scopes = dynamic ? c.groups.filter((s) => requested.includes(s)) : requested;
    valid(scopes.length && scopes.every((s) => c.groups.includes(s)));
    const request = this.jwt.signJwt(
      {
        sub: c.id,
        type: 'mcp_consent',
        oauthClientId: q.client_id,
        redirect: q.redirect_uri,
        state: q.state ?? '',
        challenge: q.code_challenge,
        scopes,
      },
      300,
    );
    return new URL(
      '/?mcp_connect=' + encodeURIComponent(request),
      this.config.getOrThrow<string>('staff.publicOrigin'),
    ).toString();
  }
  private unpack(token: string) {
    try {
      const p = this.jwt.verifyJwt(token) as ReturnType<JwtAuthGuard['verifyJwt']> & {
        redirect: string;
        state: string;
        oauthClientId?: string;
        challenge: string;
        scopes: string[];
      };
      if (p.type === 'mcp_consent') return p;
    } catch {
      /* Invalid and expired signatures receive the same response below. */
    }
    throw new BadRequestException('The connection request expired. Start again in your assistant.');
  }
  private async includeOwner(
    roles: StaffUserData['roles'],
    source: StaffUserData['roles'],
    client: McpClient,
  ) {
    if (!client.roles.includes('group_admin') || roles.some((r) => r.role === 'group_admin'))
      return;
    const anchors = source.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (
      anchors.length &&
      (await resolveStaffTenantScope(this.db, anchors)).propertyIds.has(client.propertyId)
    )
      roles.push({ role: 'group_admin', propertyId: client.propertyId });
  }
  async preview(actor: StaffUserData, request: string) {
    valid(!actor.lockedStation);
    const p = this.unpack(request),
      c = await this.client(p.sub);
    valid(
      allowedCallback(c, p.redirect, p.oauthClientId === dynamicId(c.id, p.redirect)) &&
        p.scopes.every((s) => c.groups.includes(s)),
    );
    const roles = actor.roles.filter(
      (r) =>
        r.propertyId === c.propertyId &&
        c.roles.includes(r.role) &&
        (r.role !== 'group_admin' || !r.outletId),
    );
    await this.includeOwner(roles, actor.roles, c);
    valid(roles.length);
    const whole = roles.some((r) => !r.outletId);
    const outlets = await this.db.outlet.findMany({
      where: {
        propertyId: c.propertyId,
        status: 'active',
        AND: [
          whole ? {} : { id: { in: roles.flatMap((r) => (r.outletId ? [r.outletId] : [])) } },
          c.outletIds.length ? { id: { in: c.outletIds } } : {},
        ],
      },
      select: { id: true, nameI18n: true },
      orderBy: { id: 'asc' },
    });
    return {
      client: c.name,
      redirect: p.redirect,
      groups: p.scopes,
      propertyWide: whole && !c.outletIds.length,
      outlets: outlets.map((o) => ({ id: o.id, name: (o.nameI18n as { en?: string }).en ?? o.id })),
    };
  }
  async consent(actor: StaffUserData, request: string, outletId: string | null, allow: boolean) {
    const p = this.unpack(request),
      view = await this.preview(actor, request),
      redirect = new URL(view.redirect);
    if (p.state) redirect.searchParams.set('state', p.state);
    redirect.searchParams.set('iss', origin());
    if (!allow) {
      redirect.searchParams.set('error', 'access_denied');
      return { redirect: redirect.href };
    }
    valid(outletId ? view.outlets.some((o) => o.id === outletId) : view.propertyWide);
    const c = await this.client(p.sub);
    const user = valid(
      await this.db.user.findUnique({
        where: { id: actor.id },
        select: { authVersion: true, status: true },
      }),
    );
    valid(user.status === 'active');
    const { policy } = await readStaffTimeouts(this.db, c.propertyId);
    const code = random(),
      now = Date.now();
    await this.db.mcpGrant.create({
      data: {
        clientId: c.id,
        oauthClientId: p.oauthClientId ?? c.id,
        propertyId: c.propertyId,
        userId: actor.id,
        authVersion: user.authVersion,
        mfaAt: actor.mfaAt ? new Date(actor.mfaAt) : null,
        outletId,
        groups: p.scopes,
        codeHash: digest(code),
        redirect: p.redirect,
        challenge: p.challenge,
        codeUntil: new Date(now + 90000),
        expiresAt: new Date(now + policy.loginHours * 3600000),
      },
    });
    redirect.searchParams.set('code', code);
    return { redirect: redirect.href };
  }
  async scope(g: McpGrant): Promise<McpAccess> {
    valid(!g.revokedAt && g.expiresAt.getTime() > Date.now());
    const c = await this.client(g.clientId);
    valid(
      c.propertyId === g.propertyId &&
        (!c.outletIds.length || (g.outletId && c.outletIds.includes(g.outletId))),
    );
    if (g.outletId)
      valid(
        await this.db.outlet.findFirst({
          where: { id: g.outletId, propertyId: g.propertyId, status: 'active' },
          select: { id: true },
        }),
      );
    const u = valid(
      await this.db.user.findUnique({
        where: { id: g.userId },
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          propertyId: true,
          authVersion: true,
          roleAssignments: true,
          jobTitle: true,
        },
      }),
    );
    valid(u.authVersion === g.authVersion && u.status === 'active');
    valid(
      !u.roleAssignments.some((r) => r.role === 'director') ||
        u.roleAssignments.every((r) => r.role === 'director'),
    );
    const roles: StaffUserData['roles'] = u.roleAssignments
      .filter(
        (r) =>
          r.scope !== 'unassigned' &&
          c.roles.includes(r.role) &&
          r.propertyId === g.propertyId &&
          (!r.outletId || r.outletId === g.outletId) &&
          (r.role !== 'group_admin' || !r.outletId),
      )
      .map((r) => ({ role: r.role, propertyId: r.propertyId, outletId: r.outletId ?? undefined }));
    await this.includeOwner(
      roles,
      u.roleAssignments
        .filter((r) => r.scope !== 'unassigned')
        .map((r) => ({ ...r, outletId: r.outletId ?? undefined })),
      c,
    );
    valid(roles.length);
    const owner = roles.some((r) => r.role === 'group_admin' && !r.outletId);
    if (owner) valid(g.mfaAt && g.mfaAt.getTime() <= g.createdAt.getTime() + 30000);
    // Keep page grants tied to the live role assignments accepted by this client.
    const actor: StaffUserData = {
      id: u.id,
      name: u.name,
      mfaAt: g.mfaAt?.getTime(),
      mcpGrantId: g.id,
      supervisor:
        /\bsupervisor\b/i.test(u.jobTitle ?? '') ||
        (!owner && managementOnly({ roles: u.roleAssignments }, g.propertyId)),
      email: u.email,
      propertyId: g.propertyId,
      roles,
    };
    const grants = await myTasks(this.db, actor);
    const currentGroups = g.groups.filter((s) => c.groups.includes(s));
    const directorRights = roles.some((r) => r.role === 'director')
      ? (await directorScope(this.db, g.propertyId, u.id)).config.grants
      : undefined;
    const config = currentGroups.some((g) => g === 'reports' || g === 'management')
      ? await profile(this.db, g.propertyId, u.id)
      : undefined;
    const reporting = roles.map((r) =>
      r.role === 'manager' && /\bsupervisor\b/i.test(u.jobTitle ?? '')
        ? { ...r, role: 'supervisor' }
        : r,
    );
    const oversight =
      config && currentGroups.includes('reports')
        ? areas.filter((area) => reporting.some((r) => permits(r.role, config, area)))
        : undefined;
    const team =
      config && currentGroups.includes('management')
        ? { read: teamAccess(reporting, g.propertyId, grants).allowed, export: false }
        : undefined;
    if (team?.read && config)
      team.export = teamPermissions(reporting, g.propertyId, config, false, grants).canExport;
    const breakfast =
      currentGroups.includes('reception') &&
      !roles.some((r) => r.role === 'director') &&
      (!g.outletId || roles.every((r) => r.outletId === g.outletId))
        ? (await breakfastAccess(this.db, g.propertyId, u.id, roles)).rights
        : undefined;
    const [duties] = currentGroups.some((k) => ['catalogue', 'hotel_controls'].includes(k))
      ? await this.db.$queryRaw<{ duty: boolean; storeDuty: boolean; sku: string }[]>`
    select exists(select 1 from hotel_duties d join role_assignments a on a.id=d.assignment where d.property_id=${g.propertyId} and a."userId"=${u.id} and a."outletId" is null and a.role=any(${roles.filter((r) => !r.outletId).map((r) => r.role)}::text[])) duty,
    exists(select 1 from store_delegations where property_id=${g.propertyId} and staff=${u.id}) as "storeDuty",
    (select settings->'grants'->>${u.id} from sku_options where property_id=${g.propertyId}) sku`
      : [];
    const reportsAllowed =
      currentGroups.includes('reports') &&
      !!(await this.db.reportRecipient.findFirst({
        where: { propertyId: g.propertyId, userId: u.id, revokedAt: null },
        select: { id: true },
      }));
    return {
      client: c,
      grant: g,
      groups: currentGroups,
      ...duties,
      team,
      directorRights,
      oversight,
      breakfast,
      reportsAllowed: owner || reportsAllowed,
      actor: { ...actor, grants },
    };
  }
  async bearer(header: string | undefined) {
    if (!header?.startsWith('Bearer ') || header.length > 160) throw new UnauthorizedException();
    const grant = await this.db.mcpGrant.findUnique({
      where: { accessHash: digest(header.slice(7)) },
    });
    if (!grant?.accessUntil || grant.accessUntil.getTime() <= Date.now())
      throw new UnauthorizedException();
    return this.scope(grant);
  }
  async exchange(body: Record<string, string>) {
    const invalid = () => new BadRequestException('invalid_grant');
    if (body.resource && body.resource !== resource()) throw invalid();
    let grant: McpGrant | null;
    let where: { refreshHash: string } | { codeHash: string };
    const now = new Date();
    if (
      body.grant_type === 'authorization_code' &&
      /^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier ?? '')
    ) {
      where = { codeHash: digest(body.code ?? '') };
      grant = await this.db.mcpGrant.findUnique({ where });
      if (
        !grant ||
        grant.codeUntil <= now ||
        grant.redirect !== body.redirect_uri ||
        grant.challenge !== digest(body.code_verifier!)
      )
        throw invalid();
    } else if (body.grant_type === 'refresh_token') {
      let id: string;
      try {
        const p = this.jwt.verifyJwt(body.refresh_token ?? '');
        if (p.type !== 'mcp_refresh') throw invalid();
        id = p.sub;
      } catch {
        throw invalid();
      }
      grant = await this.db.mcpGrant.findUnique({ where: { id } });
      where = { refreshHash: digest(body.refresh_token!) };
      if (
        grant &&
        (grant.oauthClientId ?? grant.clientId) === body.client_id &&
        grant.refreshHash !== where.refreshHash
      ) {
        await this.db.mcpGrant.updateMany({
          where: { id, revokedAt: null },
          data: { revokedAt: now },
        });
        throw invalid();
      }
    } else throw invalid();
    if (!grant || (grant.oauthClientId ?? grant.clientId) !== body.client_id) throw invalid();
    let access: McpAccess;
    try {
      access = await this.scope(grant);
    } catch {
      throw invalid();
    }
    const seconds = Math.floor((grant.expiresAt.getTime() - Date.now()) / 1000);
    if (seconds < 1) throw invalid();
    const ttl = Math.min(seconds, 600),
      token = random(),
      refresh = this.jwt.signJwt(
        { sub: grant.id, type: 'mcp_refresh', nonce: randomUUID() },
        seconds,
      );
    const updated = await this.db.mcpGrant.updateMany({
      where: { id: grant.id, ...where, revokedAt: null, expiresAt: { gt: now } },
      data: {
        codeHash: null,
        accessHash: digest(token),
        accessUntil: new Date(now.getTime() + ttl * 1000),
        refreshHash: digest(refresh),
        lastUsedAt: now,
      },
    });
    if (!updated.count) throw invalid();
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in: ttl,
      refresh_token: refresh,
      scope: access.groups.join(' '),
    };
  }
  async revoke(clientId: string, token: string) {
    const hash = digest(token);
    await this.db.mcpGrant.updateMany({
      where: {
        revokedAt: null,
        AND: [
          { OR: [{ oauthClientId: clientId }, { oauthClientId: null, clientId }] },
          { OR: [{ refreshHash: hash }, { accessHash: hash }] },
        ],
      },
      data: { revokedAt: new Date() },
    });
  }
}
