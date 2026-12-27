import { cashierAccess } from '@hotelqr/contracts';
import { presets, readPresets } from '../catalog/sku-presets.js';
import { readSkuAccess, skuPlatform, skuAccess } from '../auth/hotel-sku-access.js';
import { board, change, changeStation } from './station.js';
import { dateWindow, localToday } from '../reports/report-calendar.js';
import { applePush } from '../realtime/apple-push.js';
import { checkMobileUpdate, mobilePolicies, publication, readiness } from './mobile-updates.js';
import { checkVersion } from '../auth/staff-release.js';
import { readPosHeader, savePosHeader } from './pos-header-policy.js';
import { firebase } from '../realtime/firebase.js';
import { androidProfile, androidPolicy, terminalPolicy, checkTerminal } from '../auth/terminal.js';
import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  ASSISTED_ORDER_ROLES,
  QrTokenSchema,
  PosHeaderPolicyEditSchema,
  type PosHeaderPolicyEdit,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { verifyQrPublicRef } from '../session/qr-token.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

const QueueDecision = z
  .object({
    action: z.enum(['pause', 'resume', 'retry', 'system', 'cancel']),
    route: z.enum(['receipt', 'kitchen', 'bar', 'all']),
  })
  .strict()
  .refine((v) => ['pause', 'resume'].includes(v.action) === (v.route === 'all'));

const Registration = z
  .object({
    platform: z.enum(['ios', 'android']),
    version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
    pendingPrints: z.number().int().min(0).max(9999).optional(),
    apnsToken: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .nullable()
      .optional(),
    failure: z.enum(['render', 'runtime', 'memory']).optional(),
    fcmToken: z
      .string()
      .regex(/^[A-Za-z0-9_:.-]{60,4096}$/)
      .nullable()
      .optional(),
    // Accept the previous app's session updates while it upgrades.
    pushToken: z
      .string()
      .regex(/^(?:Expo|Exponent)PushToken\[[\w-]{10,180}\]$/)
      .nullable()
      .optional(),
  })
  .strict();

@Controller('api/v1/staff/mobile')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MobileController {
  constructor(
    private db: PrismaClient,
    private config: ConfigService,
  ) {}

  @Post('session')
  async register(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(Registration)) body: z.infer<typeof Registration>,
  ) {
    if (!actor.familyId || !actor.roles.length) throw new ForbiddenException();
    const policy = actor.propertyId
      ? (await mobilePolicies(this.db, actor.propertyId)).find((v) => v.platform === body.platform)
      : undefined;
    // Keep minimum-version enforcement on legacy clients. Only the scoped check-in
    // may disclose optional offers once a managed rollout is configured.
    const available =
      policy &&
      checkVersion(
        {
          platform: policy.platform,
          latest: policy.latest,
          minimum: policy.minimum,
          url: policy.url,
        },
        body.version,
      );
    const update = policy?.rollout ? undefined : available;
    const familyId = actor.familyId;
    const token =
      body.platform === 'android' && body.fcmToken && firebase()
        ? 'fcm:' + body.fcmToken
        : body.platform === 'ios' && body.apnsToken && applePush
          ? 'apns:' + body.apnsToken
          : null;
    const register = async (tx: Pick<PrismaClient, 'staffRefreshSession'>) => {
      const result = await tx.staffRefreshSession.updateMany({
        where: {
          id: familyId,
          userId: actor.id,
          revokedAt: null,
          mobileDeviceId: { not: null },
          mobilePlatform: body.platform,
        },
        data: {
          mobilePlatform: body.platform,
          mobileVersion: body.version,
          ...(body.pendingPrints === undefined ? {} : { pendingPrints: body.pendingPrints }),
          mobileSeenAt: new Date(),
          mobilePushToken: token,
        },
      });
      if (!result.count) throw new ForbiddenException();
    };
    if (token) {
      // Only the last signed-in account on a shared device can receive its alerts.
      await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${token}, 0))`;
        await tx.staffRefreshSession.updateMany({
          where: { mobilePushToken: token, id: { not: familyId } },
          data: { mobilePushToken: null },
        });
        await register(tx);
      });
    } else await register(this.db);
    if (actor.propertyId && body.failure)
      await this.db.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: actor.propertyId,
          action: 'mobile.failure',
          targetType: 'mobile_session',
          targetId: familyId,
          after: { platform: body.platform, version: body.version, kind: body.failure },
        },
      });
    return { notifications: !!token, update };
  }

  @Get('profile')
  async profile(@CurrentUser() actor: StaffUserData) {
    if (!actor.familyId || !actor.propertyId) throw new ForbiddenException();
    const session = await this.db.staffRefreshSession.findFirst({
      where: { id: actor.familyId, userId: actor.id, revokedAt: null },
      select: { mobileDeviceId: true, mobileVersion: true },
    });
    if (!session?.mobileDeviceId) throw new ForbiddenException();
    const device = await this.db.staffDevice.findFirstOrThrow({
      where: { id: session.mobileDeviceId, propertyId: actor.propertyId },
    });
    return { profile: androidProfile(device, actor.roles, session.mobileVersion) };
  }
  @Post('update')
  checkUpdate(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(readiness)) body: z.infer<typeof readiness>,
  ) {
    return checkMobileUpdate(this.db, actor, body);
  }
  private async printScope(actor: StaffUserData, outletId: string, review: boolean) {
    if (
      !actor.propertyId ||
      !actor.familyId ||
      !actor.roles.some(
        (r) =>
          r.propertyId === actor.propertyId &&
          (!r.outletId || r.outletId === outletId) &&
          (!review || ['manager', 'property_admin', 'group_admin'].includes(r.role)),
      )
    )
      throw new ForbiddenException();
    const outlet = await this.db.outlet.findFirst({
      where: { id: outletId, propertyId: actor.propertyId, status: 'active' },
      select: { id: true },
    });
    if (!outlet) throw new ForbiddenException();
    return actor.propertyId;
  }

  @Get('station/:outletId')
  async tasks(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
  ) {
    return board(this.db, actor, await this.printScope(actor, outletId, false), outletId);
  }
  @Post('station/:outletId')
  async station(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Body(new ZodValidationPipe(change)) body: z.infer<typeof change>,
  ) {
    return changeStation(
      this.db,
      actor,
      await this.printScope(actor, outletId, false),
      outletId,
      body,
    );
  }
  @Get('station/:outletId/timeline/:number')
  async activityTimeline(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('number') number: string,
  ) {
    const propertyId = await this.printScope(actor, outletId, true);
    const order = await this.db.order.findFirst({
      where: { propertyId, outletId, number, isSynthetic: false },
      select: {
        id: true,
        events: { select: { actorId: true, toStatus: true, createdAt: true } },
        payments: { select: { status: true, createdAt: true } },
      },
    });
    if (!order) throw new NotFoundException();
    const logs = await this.db.auditLog.findMany({
      where: {
        propertyId,
        targetId: { in: [number, order.id] },
        action: { startsWith: 'document.' },
        after: { path: ['outletId'], equals: outletId },
      },
      select: { actorId: true, createdAt: true, action: true, targetType: true },
    });
    const users = await this.db.user.findMany({
      where: {
        id: { in: [...order.events, ...logs].flatMap((e) => (e.actorId ? [e.actorId] : [])) },
      },
      select: { id: true, name: true },
    });
    const who = (id: string | null) => users.find((u) => u.id === id)?.name;
    return [
      ...logs.map((e) => ({
        at: e.createdAt,
        event: e.action + ' · ' + e.targetType,
        by: who(e.actorId),
      })),
      ...order.events.map((e) => ({ at: e.createdAt, event: e.toStatus, by: who(e.actorId) })),
      ...order.payments.map((e) => ({ at: e.createdAt, event: 'Payment · ' + e.status })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
  }
  @Post('print-queue/:outletId')
  async queueDecision(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Body(new ZodValidationPipe(QueueDecision)) body: z.infer<typeof QueueDecision>,
  ) {
    const propertyId = await this.printScope(actor, outletId, false);
    return this.db.auditLog.create({
      data: {
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action: 'mobile.print.request',
        targetType: 'outlet',
        targetId: outletId,
        after: body,
      },
      select: { id: true },
    });
  }
  @Get('print-queue/:outletId')
  async queueHistory(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
  ) {
    const propertyId = await this.printScope(actor, outletId, true);
    return this.db.auditLog.findMany({
      where: {
        propertyId,
        action: 'mobile.print.request',
        targetType: 'outlet',
        targetId: outletId,
      },
      select: { id: true, actorId: true, createdAt: true, after: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  @Get('activity/:outletId')
  async activity(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
  ) {
    const outlet = await this.db.outlet.findFirst({
      where: {
        id: outletId,
        status: 'active',
        OR: actor.roles
          .filter((r) => !r.outletId || r.outletId === outletId)
          .map((r) => ({ propertyId: r.propertyId })),
      },
      select: { propertyId: true, property: { select: { timeZone: true } } },
    });
    if (
      !outlet ||
      !actor.roles.some(
        (r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === outletId),
      )
    )
      throw new ForbiddenException();
    const zone = outlet.property.timeZone,
      today = localToday(zone),
      { start, end } = dateWindow(today, today, zone);
    const order = { outletId, isSynthetic: false, propertyId: outlet.propertyId };
    const day = { gte: start, lt: end };
    const [placed, deliveries, collections] = await Promise.all([
      this.db.order.count({
        where: {
          ...order,
          placedAt: day,
          OR: [
            { attribution: { is: { staffId: actor.id } } },
            { attribution: null, createdByStaff: actor.id },
            {
              attribution: null,
              events: {
                some: { actorType: 'staff', actorId: actor.id, fromStatus: null, revision: 1 },
              },
            },
          ],
        },
      }),
      this.db.order.count({ where: { ...order, deliveredAt: day, claimedByStaff: actor.id } }),
      actor.roles.some(
        (r) =>
          cashierAccess(r) &&
          r.propertyId === outlet.propertyId &&
          (!r.outletId || r.outletId === outletId),
      )
        ? this.db.cashCollection.count({
            where: { order, collectorId: actor.id, collectedAt: day },
          })
        : undefined,
    ]);
    const now = new Date();
    const shift = await this.db.staffShift.findFirst({
      where: {
        propertyId: outlet.propertyId,
        userId: actor.id,
        status: 'scheduled',
        OR: [{ outletId }, { outletId: null }],
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      select: { startsAt: true, endsAt: true },
      orderBy: { startsAt: 'desc' },
    });
    return { today, zone, placed, deliveries, collections, shift };
  }
  @Post('terminal')
  async terminal(
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            version: z.string().regex(/^[0-9a-z.-]{1,32}$/),
            pendingPrints: z.number().int().min(0).max(50).optional(),
          })
          .strict(),
      ),
    )
    body: { version: string; pendingPrints?: number },
  ) {
    if (!actor.familyId) throw new ForbiddenException();
    const session = await this.db.staffRefreshSession.findFirst({
      where: { id: actor.familyId, userId: actor.id, revokedAt: null, mobilePlatform: 'windows' },
    });
    if (!session?.mobileDeviceId) throw new ForbiddenException();
    const device = await this.db.staffDevice.findUniqueOrThrow({
      where: { id: session.mobileDeviceId },
    });
    const policy = checkTerminal(device, actor.roles);
    if (!policy) throw new ForbiddenException();
    if (policy.channel === 'stable' && !/^\d+\.\d+\.\d+$/.test(body.version))
      throw new ForbiddenException('Stable release required.');
    const saved = await this.db.staffRefreshSession.updateMany({
      where: { id: actor.familyId, revokedAt: null, mobileDeviceId: device.id },
      data: {
        mobileSeenAt: new Date(),
        mobileVersion: body.version,
        pendingPrints: body.pendingPrints,
      },
    });
    if (!saved.count) throw new ForbiddenException();
    const header = await readPosHeader(this.db, device.propertyId);
    return { ...policy, headerLayout: header.overrides[device.id] ?? header.defaultLayout };
  }
  @Post('destination')
  @Roles(...ASSISTED_ORDER_ROLES)
  async scan(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(QrTokenSchema)) body: { qrToken: string },
  ) {
    const secret = this.config.get<string>('qr.signingSecret');
    const ref = secret && verifyQrPublicRef(body.qrToken, secret);
    const unavailable = () =>
      new NotFoundException('This code is unavailable for your service outlets.');
    if (!ref) throw unavailable();
    const qr = await this.db.qrToken.findFirst({
      where: {
        publicRef: ref,
        status: 'active',
        revokedAt: null,
        outlet: { ...assistedOutletScope(actor), status: 'active', isAcceptingOrders: true },
      },
      select: {
        outletId: true,
        roomId: true,
        tableId: true,
        room: { select: { propertyId: true } },
        table: { select: { outletId: true } },
        outlet: { select: { propertyId: true } },
      },
      orderBy: { issuedAt: 'desc' },
    });
    if (
      !qr ||
      (qr.tableId && qr.table?.outletId !== qr.outletId) ||
      (qr.roomId && qr.room?.propertyId !== qr.outlet.propertyId) ||
      (qr.roomId && qr.tableId)
    )
      throw unavailable();
    return {
      outletId: qr.outletId,
      destination: qr.tableId ? 'table/' + qr.tableId : qr.roomId ? 'room/' + qr.roomId : 'pickup',
    };
  }
}

const skuChange = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('photography'),
      version: z.number().int().nonnegative(),
      values: presets,
    })
    .strict(),
  z.object({ action: z.literal('access'), mode: skuAccess, previous: skuAccess }).strict(),
  z
    .object({
      action: z.enum(['approve', 'block']),
      device: z.string().uuid(),
      previous: z.enum(['pending', 'approved', 'blocked']),
    })
    .strict(),
  z
    .object({ action: z.literal('signout'), device: z.string().uuid(), session: z.string().uuid() })
    .strict(),
]);
@Controller('api/v1/superadmin/mobile/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class MobileAdminController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
    private realtime: RealtimeGateway,
  ) {}

  @Get('hotel-sku')
  @Header('Cache-Control', 'no-store')
  async hotelSku(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    const scope = await this.scope(actor, propertyId);
    const [mode, property, devices, sessions, history] = await Promise.all([
      readSkuAccess(this.db, propertyId),
      this.db.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: { approvedMobileOnly: true, name: true },
      }),
      this.db.staffDevice.findMany({
        where: { propertyId, platform: skuPlatform },
        orderBy: { seenAt: 'desc' },
        select: { id: true, status: true, lastUser: true, seenAt: true },
      }),
      this.db.staffRefreshSession.findMany({
        where: { ...scope, mobilePlatform: skuPlatform },
        select: {
          id: true,
          mobileDeviceId: true,
          user: { select: { name: true } },
          idleUntil: true,
          expiresAt: true,
        },
      }),
      this.db.auditLog.findMany({
        where: { propertyId, action: { startsWith: 'hotel_sku.' } },
        take: 20,
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, action: true, targetId: true, after: true },
      }),
    ]);
    const versions = devices.length
      ? await this.db.staffRefreshSession.findMany({
          where: { mobileDeviceId: { in: devices.map((d) => d.id) }, mobilePlatform: skuPlatform },
          distinct: ['mobileDeviceId'],
          orderBy: { mobileSeenAt: 'desc' },
          select: { mobileDeviceId: true, mobileVersion: true },
        })
      : [];
    const latest = new Map(
      versions.map((v) => [v.mobileDeviceId, v.mobileVersion?.replace(/^sku-/, '')]),
    );
    return {
      photography: await readPresets(this.db, propertyId),
      mode,
      property,
      history,
      devices: devices.map((d) => ({
        ...d,
        version: latest.get(d.id),
        sessions: sessions.filter((s) => s.mobileDeviceId === d.id),
      })),
    };
  }

  @Post('hotel-sku')
  async manageHotelSku(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(skuChange)) change: z.infer<typeof skuChange>,
  ) {
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage Hotel SKU.' },
      });
    const families = await this.db.$transaction(async (tx) => {
      const deviceScope = { propertyId, platform: skuPlatform };
      let target = propertyId;
      let affected: string[] = [];
      if (change.action === 'photography') {
        await tx.$executeRaw`INSERT INTO sku_options(property_id) VALUES (${propertyId}) ON CONFLICT DO NOTHING`;
        const result =
          await tx.$executeRaw`UPDATE sku_options SET settings=settings || ${JSON.stringify({ photoPresets: change.values, photoVersion: change.version + 1 })}::jsonb WHERE property_id=${propertyId} AND coalesce((settings->>'photoVersion')::int,0)=${change.version}`;
        if (!result) throw new ConflictException('Photo settings changed. Refresh before saving.');
      } else if (change.action === 'access') {
        await tx.$executeRaw`INSERT INTO sku_options(property_id) VALUES (${propertyId}) ON CONFLICT DO NOTHING`;
        const changed =
          await tx.$executeRaw`UPDATE sku_options SET settings=jsonb_set(settings,'{appAccess}',to_jsonb(${change.mode}::text))
         WHERE property_id=${propertyId} AND coalesce(settings->>'appAccess','standard')=${change.previous}`;
        if (!changed) throw new ConflictException('App access changed. Refresh before saving.');
        if (change.mode !== 'standard') {
          const rows = await tx.staffDevice.findMany({
            where: {
              ...deviceScope,
              ...(change.mode === 'approved' ? { status: { not: 'approved' } } : {}),
            },
            select: { id: true },
          });
          affected = rows.map((d) => d.id);
        }
      } else {
        target = change.device;
        const where = { ...deviceScope, id: target };
        if (change.action === 'signout') {
          if (!(await tx.staffDevice.findFirst({ where, select: { id: true } })))
            throw new NotFoundException();
          affected = [target];
        } else {
          const changed = await tx.staffDevice.updateMany({
            where: { ...where, status: change.previous },
            data: { status: change.action === 'approve' ? 'approved' : 'blocked' },
          });
          if (!changed.count)
            throw new ConflictException('Check the device and refresh its status.');
          if (change.action === 'block') affected = [target];
        }
      }
      const sessions = affected.length
        ? await tx.staffRefreshSession.findMany({
            where: {
              mobileDeviceId: { in: affected },
              mobilePlatform: skuPlatform,
              revokedAt: null,
              ...(change.action === 'signout' ? { id: change.session } : {}),
            },
            select: { familyId: true },
          })
        : [];
      if (change.action === 'signout' && !sessions.length)
        throw new NotFoundException('Session already ended.');
      const ids = sessions.map((s) => s.familyId);
      if (ids.length)
        await tx.staffRefreshSession.updateMany({
          where: { familyId: { in: ids }, revokedAt: null },
          data: { revokedAt: new Date(), mobilePushToken: null },
        });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          targetType:
            change.action === 'access' || change.action === 'photography'
              ? 'property'
              : 'mobile_device',
          targetId: target,
          action: 'hotel_sku.' + change.action,
          after: {
            operator: actor.name,
            ...(change.action === 'photography' ? { values: change.values } : {}),
            mode: change.action === 'access' ? change.mode : null,
          },
        },
      });
      return ids;
    });
    for (const id of families) this.realtime.disconnectMobile(id);
    return { updated: true };
  }

  @Get('station-history')
  async stationHistory(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.scope(actor, propertyId);
    const rows = await this.db.auditLog.findMany({
      where: { propertyId, action: { startsWith: 'station.', not: 'station.test_limit' } },
      orderBy: { createdAt: 'desc' },
      take: 150,
      select: {
        id: true,
        createdAt: true,
        actorId: true,
        action: true,
        after: true,
        targetType: true,
        targetId: true,
      },
    });
    const users = await this.db.user.findMany({
      where: { id: { in: rows.flatMap((r) => (r.actorId ? [r.actorId] : [])) } },
      select: { id: true, name: true },
    });
    const sites = await this.db.outlet.findMany({
      where: { propertyId },
      select: { id: true, nameI18n: true },
    });
    return rows.map(({ after, ...row }) => {
      const a = after as Record<string, unknown>;
      return {
        ...row,
        operator: users.find((u) => u.id === row.actorId)?.name,
        outlet: (sites.find((s) => s.id === a.outletId)?.nameI18n as { en?: string })?.en,
        device: a.deviceId ?? row.targetId,
        test: a.test,
        detail:
          a.status ??
          (a.score !== undefined
            ? a.score + '/5'
            : a.opening !== undefined
              ? a.opening
                ? 'Opening'
                : 'Handover'
              : ''),
      };
    });
  }
  private async scope(actor: StaffUserData, propertyId: string) {
    const owners = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (
      !owners.length ||
      !(await resolveStaffTenantScope(this.db, owners)).propertyIds.has(propertyId)
    )
      throw new ForbiddenException();
    return {
      user: { propertyId },
      mobilePlatform: { not: null, notIn: [skuPlatform] },
      revokedAt: null,
      idleUntil: { gt: new Date() },
      expiresAt: { gt: new Date() },
    };
  }
  @Get()
  async list(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    const rows = await this.db.staffRefreshSession.findMany({
      where: await this.scope(actor, propertyId),
      orderBy: { mobileSeenAt: 'desc' },
      select: {
        id: true,
        user: { select: { name: true } },
        mobilePlatform: true,
        mobileVersion: true,
        mobileDeviceId: true,
        pendingPrints: true,
        mobileSeenAt: true,
        mobilePushToken: true,
        idleUntil: true,
        expiresAt: true,
      },
    });
    return rows.map(({ mobilePushToken, ...row }) => ({
      ...row,
      notifications: /^(fcm|apns):/.test(mobilePushToken ?? ''),
    }));
  }
  @Get('releases')
  async versions(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.scope(actor, propertyId);
    return {
      releases: await mobilePolicies(this.db, propertyId),
      history: await this.db.auditLog.findMany({
        where: { propertyId, action: 'mobile.release' },
        select: { createdAt: true, after: true },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      devices: await this.db
        .$queryRaw`SELECT d.id,d.platform,d.status AS approval, u.version,u.status,u.target,u.health,u."seenAt" FROM staff_devices d LEFT JOIN staff_update_status u ON u."deviceId"=d.id WHERE d."propertyId"=${propertyId} AND d.platform IN ('android','ios') ORDER BY d."seenAt" DESC`,
      timeZone: (
        await this.db.property.findUniqueOrThrow({
          where: { id: propertyId },
          select: { timeZone: true },
        })
      ).timeZone,
      failures: await this.db.auditLog.findMany({
        where: { propertyId, action: 'mobile.failure' },
        select: { createdAt: true, after: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    };
  }
  @Post('releases/:deviceId/probe')
  async requestProbe(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('deviceId', ParseUUIDPipe) deviceId: string,
    @Headers('x-step-up-token') step: string,
    @Body('check', new ZodValidationPipe(z.enum(['routes', 'restart']).optional()))
    check?: 'routes' | 'restart',
  ) {
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to check the device.' },
      });
    if (
      !(await this.db.staffDevice.findFirst({
        where: { id: deviceId, propertyId, platform: 'android', status: 'approved' },
        select: { id: true },
      }))
    )
      throw new BadRequestException('Select an approved Android device.');
    return this.db.auditLog.create({
      data: {
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        targetType: 'device',
        targetId: deviceId,
        action: 'mobile.diagnostic',
        after: { check: check ?? 'routes' },
      },
      select: { id: true },
    });
  }
  @Post('releases')
  async publish(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(publication)) v: z.infer<typeof publication>,
  ) {
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify your identity to manage updates.' },
      });
    return this.db.$transaction(async (tx) => {
      const ids = v.rollout?.devices ?? [];
      if (
        ids.length &&
        (await tx.staffDevice.count({
          where: { propertyId, platform: v.platform, status: 'approved', id: { in: ids } },
        })) !== ids.length
      )
        throw new BadRequestException('Select approved devices from this hotel and platform.');
      const rollout = v.rollout ? JSON.stringify(v.rollout) : null;
      await tx.$executeRaw`INSERT INTO "staff_releases" ("propertyId","platform","minimum","latest","url",rollout) VALUES (${propertyId},${v.platform},${v.minimum},${v.latest},${v.url},${rollout}::jsonb) ON CONFLICT ("propertyId","platform") DO UPDATE SET "minimum"=EXCLUDED."minimum","latest"=EXCLUDED."latest","url"=EXCLUDED."url",rollout=COALESCE(EXCLUDED.rollout, staff_releases.rollout)`;
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          action: 'mobile.release',
          targetType: 'property',
          targetId: propertyId,
          after: v,
        },
      });
      return { saved: true };
    });
  }
  @Get('devices')
  async devices(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.scope(actor, propertyId);
    const property = await this.db.property.findUniqueOrThrow({
      where: { id: propertyId },
      select: {
        approvedMobileOnly: true,
        staffDevices: {
          where: { platform: { not: skuPlatform } },
          orderBy: { seenAt: 'desc' },
          select: {
            id: true,
            terminal: true,
            status: true,
            platform: true,
            lastUser: true,
            seenAt: true,
          },
        },
      },
    });
    return property;
  }
  @Post('android/:id')
  async android(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(androidPolicy)) body: z.infer<typeof androidPolicy>,
  ) {
    return this.saveProfile(actor, propertyId, id, step, body);
  }
  @Get('header-layout')
  @Header('Cache-Control', 'private, no-store')
  async headerLayout(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    await this.scope(actor, propertyId);
    return readPosHeader(this.db, propertyId);
  }

  @Put('header-layout')
  async configureHeader(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(PosHeaderPolicyEditSchema)) body: PosHeaderPolicyEdit,
  ) {
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change POS appearance.',
        },
      });
    return this.db.$transaction((tx) => savePosHeader(tx, propertyId, actor.id, body));
  }

  @Post('terminals/:id')
  async configureTerminal(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step: string,
    @Body(new ZodValidationPipe(terminalPolicy)) body: z.infer<typeof terminalPolicy>,
  ) {
    return this.saveProfile(actor, propertyId, id, step, body);
  }
  private async saveProfile(
    actor: StaffUserData,
    propertyId: string,
    id: string,
    step: string,
    body: z.infer<typeof androidPolicy> | z.infer<typeof terminalPolicy>,
  ) {
    const platform = 'routes' in body ? 'android' : 'windows';
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to configure a terminal',
        },
      });
    const ids = await this.db.$transaction(async (tx) => {
      if (
        body.outletId &&
        !(await tx.outlet.findFirst({ where: { id: body.outletId, propertyId } }))
      )
        throw new NotFoundException();
      if ('routes' in body) {
        const ids = [...new Set(body.routes.map((r) => r.outletId))];
        if (
          ids.length &&
          (await tx.outlet.count({ where: { id: { in: ids }, propertyId, status: 'active' } })) !==
            ids.length
        )
          throw new NotFoundException();
      }
      const saved = await tx.staffDevice.updateMany({
        where: { propertyId, id, platform },
        data: { status: 'approved', terminal: body },
      });
      if (!saved.count) throw new NotFoundException();
      const sessions = await tx.staffRefreshSession.findMany({
        where: { mobileDeviceId: id, revokedAt: null },
        select: { familyId: true },
      });
      const families = sessions.map((s) => s.familyId);
      await tx.staffRefreshSession.updateMany({
        where: { familyId: { in: families } },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          targetType: 'staff_device',
          targetId: id,
          action: platform === 'android' ? 'android.configured' : 'desktop.configured',
          after: body,
        },
      });
      return families;
    });
    for (const family of ids) this.realtime.disconnectMobile(family);
    return { updated: true };
  }
  @Post('devices')
  async manage(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') step: string,
    @Body(
      new ZodValidationPipe(
        z.union([
          z.object({ required: z.boolean() }).strict(),
          z.object({ id: z.string().uuid(), status: z.enum(['approved', 'blocked']) }).strict(),
        ]),
      ),
    )
    change: { required: boolean } | { id: string; status: 'approved' | 'blocked' },
  ) {
    await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to update mobile access',
        },
      });
    const families = await this.db.$transaction(async (tx) => {
      if ('required' in change)
        await tx.property.update({
          where: { id: propertyId },
          data: { approvedMobileOnly: change.required },
        });
      else if (
        !(
          await tx.staffDevice.updateMany({
            where: {
              propertyId,
              id: change.id,
              platform: {
                notIn: change.status === 'approved' ? [skuPlatform, 'windows'] : [skuPlatform],
              },
            },
            data: { status: change.status },
          })
        ).count
      )
        throw new NotFoundException();
      const blocked = await tx.staffDevice.findMany({
        where: {
          propertyId,
          ...('required' in change
            ? { status: change.required ? { not: 'approved' } : 'blocked' }
            : { id: change.id, status: 'blocked' }),
        },
        select: { id: true },
      });
      const sessions = await tx.staffRefreshSession.findMany({
        where: { mobileDeviceId: { in: blocked.map((d) => d.id) }, revokedAt: null },
        select: { familyId: true },
      });
      const ids = sessions.map((s) => s.familyId);
      await tx.staffRefreshSession.updateMany({
        where: { familyId: { in: ids } },
        data: { revokedAt: new Date(), mobilePushToken: null },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorType: 'staff',
          propertyId,
          targetType: 'mobile_device',
          targetId: 'id' in change ? change.id : propertyId,
          action: 'mobile.access.changed',
          after: change,
        },
      });
      return ids;
    });
    for (const id of families) this.realtime.disconnectMobile(id);
    return { updated: true };
  }
  @Post(':id/revoke')
  async revoke(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') step?: string,
  ) {
    const scope = await this.scope(actor, propertyId);
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to sign out this device',
        },
      });
    await this.db.$transaction(async (tx) => {
      const session = await tx.staffRefreshSession.findFirst({
        where: { ...scope, id, familyId: id },
        select: { userId: true },
      });
      if (!session) throw new NotFoundException('Mobile session no longer active');
      await tx.staffRefreshSession.updateMany({
        where: { familyId: id, userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date(), mobilePushToken: null },
      });
      await tx.auditLog.create({
        data: {
          propertyId,
          actorType: 'staff',
          actorId: actor.id,
          action: 'staff.mobile.revoke',
          targetType: 'user',
          targetId: session.userId,
        },
      });
    });
    this.realtime.disconnectMobile(id);
    return { revoked: true };
  }
}
