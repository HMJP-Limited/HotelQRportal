import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  UseGuards,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Header,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { ViewGuard, check, parse, type Viewer } from './access.js';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
const assign = z
  .object({
    outlet: z.string().uuid(),
    manager: z.string().uuid(),
    note: z.string().trim().min(8).max(300),
    dueAt: z.iso.datetime().optional(),
    priority: z.enum(['normal', 'urgent']).default('normal'),
    code: z.string().min(6).max(64),
  })
  .strict();
const managerRoles = ['manager', 'property_admin'];
// An assignment and its completion are immutable, property-scoped audit events.
async function list(db: PrismaClient, p: string, manager?: string, outlet?: string) {
  return db.$queryRaw<
    unknown[]
  >`SELECT a."targetId" AS id,a.reason AS title, coalesce(a.after->>'priority','normal') AS priority,a.after->>'dueAt' AS "dueAt",c.after->>'evidence' AS evidence,
 (c.id IS NULL AND coalesce((a.after->>'dueAt')::timestamptz<now(),false)) AS overdue,o.name AS manager,
 a."createdAt" AS assigned,t."nameI18n"->>'en' AS outlet,c.reason AS resolution,c."createdAt" AS completed
FROM audit_logs a JOIN users o ON o.id=a.after->>'manager'
 JOIN outlets t ON t.id=a.after->>'outlet' AND t."propertyId"=a."propertyId"
 LEFT JOIN audit_logs c ON c."propertyId"=a."propertyId" AND c."targetId"=a."targetId" AND c.action='owner.followup.completed'
 WHERE a.action='owner.followup.assigned' AND a."propertyId"=${p}
 ${manager ? Prisma.sql`AND a.after->>'manager'=${manager} AND t.id=${outlet} AND c.id IS NULL` : Prisma.empty}
 ORDER BY (c.id is null) DESC,a."createdAt" DESC LIMIT 200`;
}
@Controller('api/v1/hotel-view/:p/actions')
@UseGuards(ViewGuard)
export class OwnerActions {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async view(@CurrentUser() u: Viewer, @Param('p') p: string) {
    const settings = await check(this.db, u, p);
    const managers = settings.controls
      ? await this.db.roleAssignment.findMany({
          where: { propertyId: p, role: { in: managerRoles }, user: { status: 'active' } },
          select: { user: { select: { name: true, id: true } }, outletId: true },
        })
      : [];
    return { items: await list(this.db, p), managers };
  }
  @Post() async create(@CurrentUser() u: Viewer, @Param('p') p: string, @Body() body: unknown) {
    if (!(await check(this.db, u, p)).controls) throw new ForbiddenException();
    const { outlet, manager, note, code, dueAt, priority } = parse(assign, body);
    await this.auth.stepUp(u.id, code);
    if (
      !(await this.db.outlet.count({ where: { id: outlet, propertyId: p } })) ||
      !(await this.db.roleAssignment.count({
        where: {
          propertyId: p,
          userId: manager,
          user: { status: 'active' },
          role: { in: managerRoles },
          OR: [{ outletId: null }, { outletId: outlet }],
        },
      }))
    )
      throw new ForbiddenException();
    await this.db.auditLog.create({
      data: {
        actorId: u.id,
        actorType: 'staff',
        propertyId: p,
        targetType: 'owner_followup',
        targetId: randomUUID(),
        action: 'owner.followup.assigned',
        reason: note,
        after: {
          manager,
          outlet,
          priority,
          dueAt:
            dueAt ??
            new Date(Date.now() + (priority === 'urgent' ? 4 : 24) * 3600000).toISOString(),
        },
      },
    });
    return { ok: true };
  }
}
@Controller('api/v1/staff/outlets/:outlet/owner-actions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('manager', 'property_admin')
export class ManagerActions {
  constructor(private db: PrismaClient) {}
  async scope(u: StaffUserData, outlet: string) {
    const o = await this.db.outlet.findUniqueOrThrow({
      where: { id: outlet },
      select: { propertyId: true },
    });
    if (
      !u.roles.some(
        (r) =>
          r.propertyId === o.propertyId &&
          managerRoles.includes(r.role) &&
          (!r.outletId || r.outletId === outlet),
      )
    )
      throw new ForbiddenException();
    return o.propertyId;
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  async view(@CurrentUser() u: StaffUserData, @Param('outlet') outlet: string) {
    return list(this.db, await this.scope(u, outlet), u.id, outlet);
  }
  @Post() async complete(
    @CurrentUser() u: StaffUserData,
    @Param('outlet') outlet: string,
    @Body() body: unknown,
  ) {
    const p = await this.scope(u, outlet);
    const { id, note, evidence } = parse(
      z
        .object({
          id: z.string().uuid(),
          evidence: z.string().trim().max(160).optional(),
          note: z.string().trim().min(8).max(300),
        })
        .strict(),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const [entry] = await tx.$queryRaw<
        unknown[]
      >`SELECT id FROM audit_logs WHERE "propertyId"=${p} AND action='owner.followup.assigned' AND "targetId"=${id} AND after->>'manager'=${u.id} AND after->>'outlet'=${outlet} FOR UPDATE`;
      if (!entry) throw new NotFoundException();
      if (
        await tx.auditLog.count({
          where: { propertyId: p, targetId: id, action: 'owner.followup.completed' },
        })
      )
        throw new ConflictException();
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: u.id,
          actorType: 'staff',
          action: 'owner.followup.completed',
          targetId: id,
          targetType: 'owner_followup',
          reason: note,
          after: { evidence: evidence ?? '' },
        },
      });
      return { ok: true };
    });
  }
}
