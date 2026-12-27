import { Reviews } from './review.js';
import { OwnerActions, ManagerActions } from './followup.js';
import { insights } from './insights.js';
import { ReportCentre } from './centre.js';
import {
  Module,
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  ForbiddenException,
  ConflictException,
  NotFoundException,
  Res,
  Headers,
  Header,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import type { FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';
import {
  ReportGenerateSchema,
  ReportScheduleSchema,
  ReportPackSchema,
  ReportFormatSchema,
} from '@hotelqr/contracts';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { StaffManagementService } from '../auth/staff-management.service.js';
import { FinanceModule } from '../finance/finance.module.js';
import { FinanceService } from '../finance/finance.service.js';
import { ManagerModule } from '../manager/manager.module.js';
import { ManagerService } from '../manager/manager.service.js';

import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ReportsService } from '../reports/reports.service.js';
import { localToday } from '../reports/report-calendar.js';
import { ViewGuard, check, owned, parse, rules, type Viewer } from './access.js';
import { OwnerAlerts, validateClient, clientSchema } from './push.js';
import { dashboard, drill } from './dashboard.js';

@Controller('api/v1/hotel-view')
class SignIn {
  constructor(private guard: ViewGuard) {}
  @Post('login')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  login(@Body() input: unknown) {
    return this.guard.start(input);
  }
}
const command = z
  .object({
    action: z.enum([
      'approveExpense',
      'rejectExpense',
      'approveRequest',
      'rejectRequest',
      'pause',
      'resume',
      'suspend',
      'restore',
      'pauseSchedule',
    ]),
    id: z.string().uuid(),
    reason: z.string().trim().min(8).max(300),
    code: z.string().trim().min(6).max(64),
    revision: z.number().int().nonnegative().optional(),
    stamp: z.iso.datetime().optional(),
  })
  .strict();
@Controller('api/v1/hotel-view')
@UseGuards(ViewGuard)
class HotelView {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private people: StaffManagementService,
    private finance: FinanceService,
    private managers: ManagerService,
    private realtime: RealtimeGateway,
    private reports: ReportsService,
  ) {}
  @Get('me')
  @Header('Cache-Control', 'no-store')
  async me(@CurrentUser() user: Viewer) {
    const hotels = await this.db.property.findMany({
      where: { id: { in: await owned(this.db, user) } },
      select: { id: true, name: true, timeZone: true },
      orderBy: { name: 'asc' },
    });
    return {
      name: user.name,
      id: user.id,
      device: user.device,
      properties: hotels.map((h) => ({ ...h, today: localToday(h.timeZone) })),
    };
  }
  @Post('logout')
  async out(@CurrentUser() user: Viewer) {
    await this.db.$transaction([
      this.db
        .$executeRaw`UPDATE hotel_view_devices SET push_token=NULL,token_hash=NULL WHERE id=${user.device} AND family=${user.familyId}`,
      this.db.staffRefreshSession.updateMany({
        where: { id: user.familyId!, userId: user.id },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { ok: true };
  }
  @Get(':p/firebase')
  @Header('Cache-Control', 'no-store')
  async config(@CurrentUser() user: Viewer, @Param('p') p: string) {
    await check(this.db, user, p);
    const [row] = await this.db.$queryRaw<
      { firebase_config: unknown }[]
    >`SELECT firebase_config FROM hotel_view_options WHERE property_id=${p}`;
    return { config: row?.firebase_config ?? null };
  }
  @Post(':p/notifications')
  async subscribe(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() body: unknown) {
    await check(this.db, user, p);
    const { token } = parse(
      z
        .object({
          token: z
            .string()
            .regex(/^[\w:-]{32,4096}$/)
            .nullable(),
        })
        .strict(),
      body,
    );
    await this.db.$executeRaw`UPDATE hotel_view_devices SET push_token=${token},push_property=${p},
    last_alert=CASE WHEN push_property=${p} AND push_token=${token} THEN last_alert ELSE NULL END
    WHERE id=${user.device} AND family=${user.familyId}`;
    return { ok: true };
  }
  @Get(':p/insights/:kind')
  @Header('Cache-Control', 'no-store')
  inspect(
    @CurrentUser() user: Viewer,
    @Param('p') p: string,
    @Param('kind') kind: string,
    @Query() q: unknown,
  ) {
    return insights(this.db, this.managers, user, p, kind, q);
  }
  @Get(':p/summary')
  @Header('Cache-Control', 'no-store')
  summary(@CurrentUser() user: Viewer, @Param('p') p: string, @Query() q: unknown) {
    return dashboard(this.db, user, p, q);
  }
  @Get(':p/list/:key')
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentUser() user: Viewer,
    @Param('p') p: string,
    @Param('key') key: string,
    @Query() q: unknown,
  ) {
    return drill(this.db, user, p, key, q);
  }
  @Post(':p/read')
  async read(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() body: unknown) {
    await check(this.db, user, p);
    const { event } = parse(z.object({ event: z.string().regex(/^[a-z0-9/-]{1,120}$/) }), body);
    await this.db
      .$executeRaw`INSERT INTO hotel_view_reads(owner_id,property_id,event) VALUES(${user.id},${p},${event}) ON CONFLICT(owner_id,property_id,event) DO UPDATE SET seen=now()`;
    return { ok: true };
  }
  @Post(':p/command')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  async action(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() raw: unknown) {
    const opts = await check(this.db, user, p);
    if (!opts.controls) throw new ForbiddenException('Executive actions disabled.');
    const { id, action, reason, code, revision, stamp } = parse(command, raw);
    await this.auth.stepUp(user.id, code);
    const stale = () => new ConflictException('The record changed. Refresh and check again.');
    switch (action) {
      case 'approveExpense':
      case 'rejectExpense': {
        const exp = await this.db.expense.findFirst({
          where: { id, propertyId: p, status: 'submitted' },
        });
        if (!exp || exp.createdBy === user.id || exp.updatedAt.toISOString() !== stamp)
          throw stale();
        await this.finance.decideExpense(
          id,
          { decision: action === 'approveExpense' ? 'approve' : 'reject', reason },
          user,
        );
        break;
      }
      case 'approveRequest':
      case 'rejectRequest': {
        const item = await this.db.managerActionRequest.findFirst({
          where: {
            id,
            propertyId: p,
            status: 'pending',
            order: { propertyId: p, isSynthetic: false },
          },
        });
        if (!item || item.requestedBy === user.id) throw stale();
        if (action === 'approveRequest') await this.managers.approve(id, reason, user, true);
        else await this.managers.reject(id, reason, user);
        break;
      }
      case 'pause':
      case 'resume': {
        const pause = action === 'pause';
        await this.db.$transaction(async (tx) => {
          const changed = await tx.outlet.updateMany({
            where: { id, propertyId: p, status: 'active', isAcceptingOrders: pause },
            data: { isAcceptingOrders: !pause, pausedReason: pause ? reason : null },
          });
          if (changed.count !== 1) throw stale();
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              actorType: 'staff',
              propertyId: p,
              targetId: id,
              targetType: 'outlet',
              action: pause ? 'outlet.paused' : 'outlet.resumed',
              reason,
              after: { device: user.device },
            },
          });
        });
        this.realtime.emitOutletPaused(id, pause, pause ? reason : undefined);
        return { ok: true };
      }
      case 'restore':
      case 'suspend': {
        const target = await this.db.user.findFirst({
          where: { id, status: action === 'restore' ? 'suspended' : 'active' },
          select: {
            propertyId: true,
            roleAssignments: { select: { propertyId: true, role: true } },
          },
        });
        if (
          !target ||
          id === user.id ||
          target.propertyId !== p ||
          !target.roleAssignments.length ||
          target.roleAssignments.some((r) => r.propertyId !== p || r.role === 'group_admin')
        )
          throw stale();
        await this.people.updateStatus(user, id, {
          status: action === 'restore' ? 'active' : 'suspended',
          reason,
        });
        break;
      }
      case 'pauseSchedule': {
        if (
          revision == null ||
          !(await this.db.reportSchedule.findFirst({
            where: { id, propertyId: p, ownerId: user.id },
          }))
        )
          throw stale();
        await this.reports.pauseSchedule(user, id, revision);
        break;
      }
    }
    await this.db.auditLog.create({
      data: {
        actorId: user.id,
        actorType: 'staff',
        propertyId: p,
        targetId: id,
        targetType: 'hotel_view_command',
        action: 'hotel_view.' + action,
        reason,
        after: { device: user.device },
      },
    });
    return { ok: true };
  }
  @Post(':p/report')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async report(@CurrentUser() user: Viewer, @Param('p') p: string, @Body() body: unknown) {
    const opts = await check(this.db, user, p);
    if (!opts.exports) throw new ForbiddenException();
    const b = parse(
      z
        .object({
          pack: ReportPackSchema,
          from: z.iso.date(),
          to: z.iso.date(),
          key: z.string().uuid(),
          frequency: z.enum(['daily', 'weekly', 'monthly']).optional(),
          time: z.string().optional(),
          outlet: z.string().uuid().optional(),
          code: z.string().optional(),
        })
        .strict(),
      body,
    );
    const { timeZone } = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    const args = {
      propertyId: p,
      pack: b.pack,
      title: 'Hotel View · ' + b.pack,
      timeZone,
      outletIds: b.outlet ? [b.outlet] : [],
    };
    if (b.frequency) {
      if (!opts.controls) throw new ForbiddenException();
      await this.auth.stepUp(user.id, b.code);
      await this.reports.saveSchedule(
        user,
        parse(ReportScheduleSchema, {
          ...args,
          status: 'active',
          frequency: b.frequency,
          localTime: b.time ?? '07:00',
        }),
      );
    } else
      await this.reports.create(
        user,
        parse(ReportGenerateSchema, { ...args, from: b.from, to: b.to }),
        b.key,
      );
    return { ok: true };
  }
  @Get(':p/files/:id/:format')
  @Header('Cache-Control', 'no-store')
  async file(
    @CurrentUser() user: Viewer,
    @Param('p') p: string,
    @Param('id') id: string,
    @Param('format') fmt: string,
    @Query('dataset') dataset: string | undefined,
    @Res() reply: FastifyReply,
  ) {
    if (
      !(await check(this.db, user, p)).exports ||
      !(await this.db.reportRun.findFirst({ where: { id, propertyId: p } }))
    )
      throw new NotFoundException();
    const f = await this.reports.download(
      user,
      id,
      parse(ReportFormatSchema, fmt),
      dataset ? parse(z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/), dataset) : undefined,
    );
    return reply
      .type(f.mime)
      .header('Content-Disposition', 'attachment; filename="' + f.name + '"')
      .send(f.body);
  }
}
@Controller('api/v1/superadmin/hotel-view/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
class HotelViewAdmin {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentUser() actor: StaffUserData, @Param('propertyId') p: string) {
    const settings = await check(this.db, actor, p, true);
    const devices = await this.db
      .$queryRaw`SELECT id,label,seen,blocked,(token_hash IS NOT NULL) AS linked FROM hotel_view_devices WHERE owner_id=${actor.id} ORDER BY seen DESC`;
    const [row] = await this.db.$queryRaw<
      { configured: boolean }[]
    >`SELECT firebase_config IS NOT NULL AS configured FROM hotel_view_options WHERE property_id=${p}`;
    return { settings, devices, configured: !!row?.configured };
  }
  @Post()
  async save(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId') p: string,
    @Body() raw: unknown,
    @Headers('x-step-up-token') proof?: string,
  ) {
    await check(this.db, actor, p, true);
    if (!this.auth.verifyStepUp(proof, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity.' },
      });
    const change = parse(
      z.union([
        z.object({ firebase: clientSchema.nullable() }).strict(),
        z.object({ settings: rules }).strict(),
        z.object({ device: z.string().uuid(), block: z.boolean() }).strict(),
      ]),
      raw,
    );
    await this.db.$transaction(async (tx) => {
      if ('firebase' in change) {
        const config = change.firebase ? JSON.stringify(validateClient(change.firebase)) : null;
        await tx.$executeRaw`INSERT INTO hotel_view_options(property_id,firebase_config) VALUES (${p},${config}::jsonb) ON CONFLICT(property_id) DO UPDATE SET firebase_config=EXCLUDED.firebase_config`;
        await tx.$executeRaw`UPDATE hotel_view_devices SET push_token=NULL WHERE push_property=${p}`;
      } else if ('settings' in change) {
        await tx.$executeRaw`INSERT INTO hotel_view_options(property_id,settings) VALUES (${p},${JSON.stringify(change.settings)}::jsonb) ON CONFLICT(property_id) DO UPDATE SET settings=EXCLUDED.settings`;
      } else {
        const [row] = await tx.$queryRaw<
          { family: string }[]
        >`UPDATE hotel_view_devices SET blocked=${change.block},push_token=NULL,token_hash=NULL WHERE owner_id=${actor.id} AND id=${change.device} RETURNING family`;
        if (!row) throw new NotFoundException();
        if (row.family)
          await tx.staffRefreshSession.updateMany({
            where: { id: row.family, userId: actor.id },
            data: { revokedAt: new Date() },
          });
      }
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: actor.id,
          actorType: 'staff',
          targetType: 'hotel_view',
          targetId: 'device' in change ? change.device : p,
          action: 'hotel_view.settings',
          after: 'firebase' in change ? { configured: !!change.firebase } : change,
        },
      });
    });
    return { ok: true };
  }
}
@Module({
  imports: [AuthModule, FinanceModule, ManagerModule, ReportsModule],
  providers: [ViewGuard, OwnerAlerts],
  controllers: [
    Reviews,
    OwnerActions,
    ManagerActions,
    SignIn,
    HotelView,
    HotelViewAdmin,
    ReportCentre,
  ],
})
export class HotelViewModule {}
