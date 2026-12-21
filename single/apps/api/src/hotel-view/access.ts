import {
  BadRequestException,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { sessionDeadline } from '../auth/staff-timeouts.js';
import { activateTenantScope, resolveStaffTenantScope } from '../prisma/tenant-context.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export const rules = z
  .object({
    enabled: z.boolean().default(true),
    controls: z.boolean().default(true),
    exports: z.boolean().default(true),
    delay: z.number().int().min(1).max(240).default(30),
    stock: z.number().int().min(0).max(99999).default(5),
    cancellation: z.number().int().min(0).max(100000000).default(50000),
    highBill: z.number().int().min(0).max(10000000).default(0),
    shortage: z.number().int().min(0).max(100000000).default(1000),
    alertPayments: z.boolean().default(true),
    alertStock: z.boolean().default(true),
    alertChanges: z.boolean().default(true),
  })
  .strict();
export type Rules = z.infer<typeof rules>;
export const login = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(512),
    code: z.string().trim().min(6).max(64),
    label: z.string().trim().min(1).max(80),
    installation: z.string().uuid(),
  })
  .strict();
export function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const value = schema.safeParse(body);
  if (!value.success)
    throw new BadRequestException(value.error.issues[0]?.message || 'Invalid request');
  return value.data;
}
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export async function owned(db: PrismaClient, user: StaffUserData) {
  const owners = user.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
  if (!owners.length) throw new ForbiddenException('Hotel owner access required.');
  return [...(await resolveStaffTenantScope(db, owners)).propertyIds];
}
export async function check(db: PrismaClient, user: StaffUserData, p: string, admin = false) {
  if (!(await owned(db, user)).includes(p))
    throw new ForbiddenException('Property outside owner access.');
  const [row] = await db.$queryRaw<
    { settings: unknown }[]
  >`SELECT settings FROM hotel_view_options WHERE property_id=${p}`;
  const config = rules.parse(row?.settings ?? {});
  if (!config.enabled && !admin)
    throw new ForbiddenException('Hotel View disabled for this property.');
  return config;
}
export type Viewer = StaffUserData & { device: string };
@Injectable()
export class ViewGuard implements CanActivate {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private jwt: JwtAuthGuard,
  ) {}
  async start(raw: unknown) {
    const input = parse(login, raw);
    const session = await this.auth.login(input.email, input.password, input.code);
    try {
      const claims = this.jwt.verifyJwt(session.accessToken);
      if (
        !claims.mfaAt ||
        !claims.fid ||
        !session.user.roles.some((r) => r.role === 'group_admin' && !r.outletId)
      )
        throw new ForbiddenException('Hotel owner access required.');
      const id = session.user.id,
        token = randomBytes(32).toString('hex');
      const user = await this.db.user.findUniqueOrThrow({
        where: { id },
        select: { authVersion: true },
      });
      if (user.authVersion !== claims.av) throw new UnauthorizedException();
      const [device] = await this.db.$queryRaw<
        { id: string }[]
      >`INSERT INTO hotel_view_devices(id,owner_id,installation,label,token_hash,family,version)
 VALUES(${randomUUID()},${id},${digest(input.installation)},${input.label},${digest(token)},${claims.fid},${claims.av})
 ON CONFLICT(owner_id,installation) DO UPDATE SET push_token=NULL,last_alert=NULL,label=EXCLUDED.label,token_hash=EXCLUDED.token_hash,family=EXCLUDED.family,version=EXCLUDED.version,seen=now() WHERE NOT hotel_view_devices.blocked RETURNING id`;
      if (!device) throw new ForbiddenException('This installation is blocked in QR Admin.');
      await this.db.auditLog.create({
        data: {
          propertyId: session.user.roles.find((r) => r.role === 'group_admin' && !r.outletId)!
            .propertyId,
          actorId: id,
          actorType: 'staff',
          targetType: 'hotel_view',
          targetId: device.id,
          action: 'hotel_view.login',
        },
      });
      return { token, device: device.id };
    } catch (e) {
      await this.auth.logout(session.refreshToken);
      throw e;
    }
  }
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const bearer = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? '');
    if (!bearer) throw new UnauthorizedException();
    const [device] = await this.db.$queryRaw<
      { id: string; owner_id: string; family: string; version: number }[]
    >`SELECT id,owner_id,family,version FROM hotel_view_devices WHERE token_hash=${digest(bearer[1])} AND NOT blocked`;
    if (!device?.family) throw new UnauthorizedException();
    const actor = await this.verify(device, req.headers['x-view-activity'] === '1');
    activateTenantScope(await owned(this.db, actor));
    await this.db
      .$executeRaw`UPDATE hotel_view_devices SET seen=now() WHERE id=${device.id} AND seen<now()-interval '1 minute'`;
    req.user = actor;
    return true;
  }
  async verify(
    device: { id: string; owner_id: string; family: string; version: number },
    activity = false,
  ) {
    const user = await this.db.user.findUnique({
      where: { id: device.owner_id },
      include: { roleAssignments: true },
    });
    if (!user || user.status !== 'active' || user.authVersion !== device.version || !user.mfaSecret)
      throw new UnauthorizedException();
    const actor: Viewer = {
      id: user.id,
      name: user.name,
      email: user.email,
      propertyId: user.propertyId,
      device: device.id,
      familyId: device.family,
      roles: user.roleAssignments.map((r) => ({
        role: r.role,
        propertyId: r.propertyId,
        outletId: r.outletId ?? undefined,
      })),
    };
    await sessionDeadline(this.db, user.id, device.family, activity);
    return actor;
  }
}
