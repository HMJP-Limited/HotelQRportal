import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Public } from '../auth/public.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { AuthService } from '../auth/auth.service.js';
import {
  McpAccessService,
  clientSchema,
  chatGptCallback,
  groups,
  roleNames,
  origin,
  resource,
} from './access.js';
import { invitationTools } from './invitations.js';
import { requiresStepUp, toolDirectory } from './tools.js';
import { McpRuntime } from './runtime.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Controller()
@Public()
export class McpPublicController {
  constructor(
    private access: McpAccessService,
    private runtime: McpRuntime,
  ) {}
  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  metadata() {
    return {
      resource: resource(),
      resource_name: 'HotelQR Staff Operations',
      authorization_servers: [origin()],
      scopes_supported: groups,
      bearer_methods_supported: ['header'],
    };
  }
  @Get('.well-known/oauth-authorization-server') issuer() {
    return {
      issuer: origin(),
      registration_endpoint: origin() + '/oauth/register',
      authorization_response_iss_parameter_supported: true,
      authorization_endpoint: origin() + '/oauth/authorize',
      token_endpoint: origin() + '/oauth/token',
      revocation_endpoint: origin() + '/oauth/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: groups,
    };
  }
  @Post('oauth/register')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async register(@Body() body: unknown, @Res() reply: FastifyReply) {
    reply.header('Cache-Control', 'no-store');
    try {
      return reply.code(201).send(await this.access.register(body));
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      return reply.code(400).send({ error: e.message });
    }
  }
  @Get('oauth/authorize') @Throttle({ default: { limit: 60, ttl: 60000 } }) async authorize(
    @Query() q: unknown,
    @Res() reply: FastifyReply,
  ) {
    return reply
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .redirect(await this.access.begin(q), 302);
  }
  @Post('oauth/token') @Throttle({ default: { limit: 120, ttl: 60000 } }) async token(
    @Body() body: Record<string, string>,
    @Res() reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store').header('Pragma', 'no-cache');
    try {
      return reply.code(200).send(await this.access.exchange(body));
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      return reply.code(400).send({ error: 'invalid_grant' });
    }
  }
  @Post('oauth/revoke') @HttpCode(200) async revoke(
    @Body() b: { client_id?: string; token?: string },
  ) {
    if (typeof b?.client_id === 'string' && typeof b?.token === 'string')
      await this.access.revoke(b.client_id, b.token);
    return {};
  }
  @Get('mcp') async get(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.handle(req, reply, false);
  }
  @Post('mcp') async post(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return this.handle(req, reply, true);
  }
  private async handle(req: FastifyRequest, reply: FastifyReply, post: boolean) {
    reply.header('Cache-Control', 'no-store');
    if (req.headers.origin && req.headers.origin !== origin())
      return reply.code(403).send({ error: 'origin_denied' });
    let a;
    try {
      a = await this.access.bearer(req.headers.authorization);
    } catch (e) {
      if (!(e instanceof ForbiddenException) && (e as { status?: number }).status !== 401) throw e;
      return reply
        .header(
          'WWW-Authenticate',
          'Bearer resource_metadata="' + origin() + '/.well-known/oauth-protected-resource/mcp"',
        )
        .code(401)
        .send({ error: 'invalid_token' });
    }
    await this.access.throttle(a);
    if (!post) return reply.header('Allow', 'POST').code(405).send();
    await this.access.db.mcpGrant.updateMany({
      where: {
        id: a.grant.id,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(Date.now() - 60000) } }],
      },
      data: { lastUsedAt: new Date() },
    });
    const headers = new globalThis.Headers();
    for (const key of ['content-type', 'accept', 'mcp-protocol-version', 'mcp-session-id'])
      if (typeof req.headers[key] === 'string') headers.set(key, req.headers[key]);
    const r = await this.runtime.rpc(a, headers, req.body);
    if (r.type) reply.type(r.type);
    return reply.code(r.status).send(r.text || undefined);
  }
}

@Controller('api/v1/staff/mcp')
@UseGuards(JwtAuthGuard)
export class McpStaffController {
  constructor(
    private access: McpAccessService,
    private runtime: McpRuntime,
    private auth: AuthService,
  ) {}
  @Post('connection') @HttpCode(200) view(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(z.object({ request: z.string().max(8000) })))
    b: { request: string },
  ) {
    return this.access.preview(actor, b.request);
  }
  @Post('consent') allow(
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            request: z.string().max(8000),
            outletId: z.uuid().nullable(),
            allow: z.boolean(),
          })
          .strict(),
      ),
    )
    b: { request: string; outletId: string | null; allow: boolean },
  ) {
    return this.access.consent(actor, b.request, b.outletId, b.allow);
  }
  @Get('actions/:id') action(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.runtime.review(actor, id);
  }
  @Post('actions/:id') async decide(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({ approve: z.boolean() }).strict()))
    b: { approve: boolean },
    @Headers('x-step-up-token') step?: string,
  ) {
    if (b.approve) {
      const { tool } = await this.runtime.inspect(actor, id);
      if (requiresStepUp(tool) && !this.auth.verifyStepUp(step, actor.id))
        throw new ForbiddenException({
          error: {
            code: 'STEP_UP_REQUIRED',
            message: 'Verify your identity before confirming this operation',
          },
        });
    }
    return this.runtime.decide(actor, id, b.approve, step);
  }
}
@Controller('api/v1/superadmin/staff-mcp/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class McpAdminController {
  constructor(
    private runtime: McpRuntime,
    private access: McpAccessService,
    private auth: AuthService,
  ) {}
  private async owner(actor: StaffUserData, p: string, write = false, step?: string) {
    const roles = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!roles.length || !(await resolveStaffTenantScope(this.access.db, roles)).propertyIds.has(p))
      throw new ForbiddenException();
    if (write && !this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage MCP access' },
      });
  }
  @Get('invitations')
  async pendingInvitations(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.owner(actor, propertyId);
    return this.access.db.mcpCommand.findMany({
      where: {
        propertyId,
        userId: actor.id,
        tool: { in: invitationTools },
        status: 'pending',
        expiresAt: { gt: new Date() },
        grant: { revokedAt: null, expiresAt: { gt: new Date() }, client: { enabled: true } },
      },
      select: { id: true, preview: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
  @Get('invitations/:id')
  async reviewInvitation(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.owner(actor, p);
    return this.runtime.review(actor, id, p);
  }
  @Post('invitations/:id')
  async decideInvitation(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({ approve: z.boolean() }).strict()))
    body: { approve: boolean },
    @Headers('x-step-up-token') step?: string,
  ) {
    await this.owner(actor, p, body.approve, step);
    return this.runtime.decide(actor, id, body.approve, step, p);
  }
  @Get() async state(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    await this.owner(actor, p);
    const db = this.access.db;
    const [policy, clients, grants, outlets, history] = await Promise.all([
      db.mcpPolicy.findUnique({ where: { propertyId: p } }),
      db.mcpClient.findMany({
        where: { propertyId: p, enabled: true },
        orderBy: { createdAt: 'desc' },
      }),
      db.mcpGrant.findMany({
        where: {
          propertyId: p,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          accessHash: { not: null },
        },
        select: {
          id: true,
          clientId: true,
          userId: true,
          outletId: true,
          expiresAt: true,
          lastUsedAt: true,
        },
        take: 250,
        orderBy: { createdAt: 'desc' },
      }),
      db.outlet.findMany({
        where: { propertyId: p, status: 'active' },
        select: { id: true, nameI18n: true },
      }),
      db.auditLog.findMany({
        where: { propertyId: p, action: { startsWith: 'mcp.' } },
        select: { action: true, createdAt: true, actorId: true, after: true },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);
    const users = await db.user.findMany({
      where: { id: { in: grants.map((g) => g.userId) } },
      select: { id: true, name: true },
    });
    return {
      enabled: policy?.enabled ?? false,
      endpoint: resource(),
      groups,
      roles: roleNames,
      tools: toolDirectory(),
      outlets,
      clients,
      grants: grants.map((g) => ({
        ...g,
        name: users.find((u) => u.id === g.userId)?.name ?? 'Staff member',
      })),
      history,
    };
  }
  @Put() async toggle(
    @CurrentUser() a: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(z.object({ enabled: z.boolean() }).strict()))
    b: { enabled: boolean },
  ) {
    await this.owner(a, p, true, step);
    const db = this.access.db;
    await db.$transaction(async (tx) => {
      await tx.mcpPolicy.upsert({
        where: { propertyId: p },
        create: { propertyId: p, enabled: b.enabled },
        update: b,
      });
      if (!b.enabled) {
        await tx.mcpGrant.updateMany({
          where: { propertyId: p, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } else if ((await tx.mcpClient.count({ where: { propertyId: p } })) === 0) {
        await tx.mcpClient.create({
          data: {
            propertyId: p,
            name: 'ChatGPT',
            redirects: [chatGptCallback],
            roles: roleNames,
            groups: ['identity', 'orders'],
            outletIds: [],
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: a.id,
          propertyId: p,
          action: 'mcp.policy',
          after: { enabled: b.enabled },
        },
      });
    });
    return b;
  }
  @Post('clients') async add(
    @CurrentUser() a: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(clientSchema)) b: z.infer<typeof clientSchema>,
  ) {
    await this.owner(a, p, true, step);
    validateTools(b.blockedTools);
    const ids = [...new Set(b.outletIds)];
    if (
      ids.length !==
      (await this.access.db.outlet.count({
        where: { id: { in: ids }, propertyId: p, status: 'active' },
      }))
    )
      throw new BadRequestException('Unknown outlet');
    const [created] = await this.access.db.$transaction([
      this.access.db.mcpClient.create({ data: { ...b, propertyId: p } }),
      this.audit(a, p, 'client.register', { name: b.name, groups: b.groups }),
    ]);
    return { id: created.id };
  }
  @Put('clients/:id') async updateClient(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(clientSchema)) settings: z.infer<typeof clientSchema>,
  ) {
    await this.owner(actor, propertyId, true, step);
    validateTools(settings.blockedTools);
    const ids = [...new Set(settings.outletIds)];
    if (
      ids.length !==
      (await this.access.db.outlet.count({
        where: { id: { in: ids }, propertyId, status: 'active' },
      }))
    )
      throw new BadRequestException('Unknown outlet');
    await this.access.db.$transaction([
      this.access.db.mcpClient.update({ where: { id, propertyId, enabled: true }, data: settings }),
      this.access.db.mcpGrant.updateMany({
        where: { clientId: id, propertyId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.audit(actor, propertyId, 'client.update', {
        id,
        groups: settings.groups,
        ...(settings.blockedTools ? { blockedTools: settings.blockedTools } : {}),
        roles: settings.roles,
        outletIds: settings.outletIds,
      }),
    ]);
    return { id };
  }
  @Delete('clients/:id') async remove(
    @CurrentUser() a: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step: string,
  ) {
    await this.owner(a, p, true, step);
    const db = this.access.db;
    await db.$transaction([
      db.mcpClient.updateMany({ where: { id, propertyId: p }, data: { enabled: false } }),
      db.mcpGrant.updateMany({
        where: { propertyId: p, clientId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.audit(a, p, 'client.revoke', { id }),
    ]);
    return { revoked: true };
  }
  @Delete('grants/:id') async revoke(
    @CurrentUser() a: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step: string,
  ) {
    await this.owner(a, p, true, step);
    await this.access.db.$transaction([
      this.access.db.mcpGrant.updateMany({
        where: { id, propertyId: p, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.audit(a, p, 'grant.revoke', { id }),
    ]);
    return { revoked: true };
  }
  private audit(
    a: StaffUserData,
    p: string,
    event: string,
    after: Record<string, string | string[] | boolean>,
  ) {
    return this.access.db.auditLog.create({
      data: { actorType: 'staff', actorId: a.id, propertyId: p, action: 'mcp.' + event, after },
    });
  }
}

function validateTools(blocked: string[] = []) {
  const names = new Set(toolDirectory().map((t) => t.name));
  if (blocked.some((k) => !names.has(k))) throw new BadRequestException('Unknown MCP tool');
}
