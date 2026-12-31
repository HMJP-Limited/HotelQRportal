import { timedBill, ticketClock } from '../finance/bill-balance.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import { firebase } from '../realtime/firebase.js';
import { applePush } from '../realtime/apple-push.js';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

const supervision = z.union([
  z.object({ ack: z.string().uuid() }).strict(),
  z
    .object({
      minutes: z.union([z.literal(0), z.literal(2), z.literal(5), z.literal(10), z.literal(15)]),
    })
    .strict(),
  z
    .object({ kind: z.enum(['placed', 'ready', 'payment']), through: z.string().datetime() })
    .strict(),
]);
const request = z
  .object({
    kind: z.enum(['placed', 'ready', 'payment']),
    ids: z.array(z.string().uuid()).max(200),
    read: z.array(z.string().uuid()).max(200),
  })
  .strict();
const roles: Record<string, string[]> = {
  placed: ['kitchen', 'bar', 'waiter', 'manager', 'property_admin', 'group_admin'],
  ready: ['waiter', 'runner', 'manager', 'group_admin'],
  payment: ['cashier'],
};

// Ticket access is independent of permission to accept orders or collect payment.
@Controller('api/v1/staff/mobile/inbox')
@UseGuards(JwtAuthGuard)
export class MobileInboxController {
  constructor(private db: PrismaClient) {}
  private async supervisor(actor: StaffUserData, outletId: string) {
    const properties = actor.roles
      .filter(
        (r) =>
          ['manager', 'property_admin', 'group_admin'].includes(r.role) &&
          (!r.outletId || (r.role !== 'group_admin' && r.outletId === outletId)),
      )
      .map((r) => r.propertyId);
    const outlet = await this.db.outlet.findFirst({
      where: { id: outletId, status: 'active', propertyId: { in: properties } },
      select: { propertyId: true },
    });
    if (!outlet) throw new ForbiddenException();
    return outlet.propertyId;
  }
  @Post('help/:outletId')
  async help(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(z.object({ requestId: z.string().uuid() }).strict()))
    body: { requestId: string },
  ) {
    const outlet = await this.db.outlet.findFirst({
      where: {
        id: outletId,
        status: 'active',
        OR: actor.roles
          .filter((r) => !r.outletId || r.outletId === outletId)
          .map((r) => ({ propertyId: r.propertyId })),
      },
      select: { propertyId: true },
    });
    if (!outlet) throw new ForbiddenException();
    const propertyId = outlet.propertyId;
    const created = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.id + '-help'},0))`;
      const where = { propertyId, action: 'mobile.help', actorId: actor.id, targetId: outletId };
      const found = await tx.auditLog.findFirst({
        where: {
          ...where,
          OR: [{ createdAt: { gte: new Date(Date.now() - 60000) } }, { reason: body.requestId }],
        },
      });
      if (found) return false;
      await tx.auditLog.create({
        data: { ...where, actorType: 'staff', targetType: 'outlet', reason: body.requestId },
      });
      return true;
    });
    if (!created) return { duplicate: true, accepted: 0 };
    const devices = await this.db.$queryRaw<{ token: string }[]>`
     SELECT DISTINCT s."mobilePushToken" AS token
     FROM staff_devices d JOIN properties p ON p.id=d."propertyId"
     JOIN staff_refresh_sessions s ON s."mobileDeviceId"=d.id AND s.id=(SELECT recent.id FROM staff_refresh_sessions recent
       WHERE recent."mobileDeviceId"=d.id ORDER BY recent."createdAt" DESC,recent.id DESC LIMIT 1) AND s."mobilePlatform"=d.platform
     JOIN users u ON u.id=s."userId" AND u.status='active'
     JOIN role_assignments a ON a."userId"=u.id AND a."propertyId"=p.id
     WHERE p.id=${propertyId} AND u.id<>${actor.id} AND d.status<>'blocked'
       AND (NOT p."approvedMobileOnly" OR d.status='approved') AND s."revokedAt" IS NULL AND s."expiresAt">now() AND s."idleUntil">now()
       AND ((a.role IN ('manager','property_admin') AND (a."outletId" IS NULL OR a."outletId"=${outletId})) OR (a.role='group_admin' AND a."outletId" IS NULL))
       AND (d.terminal->>'outletId' IS NULL OR d.terminal->>'outletId' IN ('',${outletId}))
       AND s."mobilePushToken" IS NOT NULL`;
    const results = await Promise.allSettled(
      devices.map(async ({ token }) => {
        const sender = token.startsWith('fcm:')
          ? firebase()
          : token.startsWith('apns:')
            ? applePush
            : undefined;
        return sender?.send(token.slice(token.indexOf(':') + 1), { event: 'supervisor', outletId });
      }),
    );
    return {
      duplicate: false,
      accepted: results.filter((r) => r.status === 'fulfilled' && r.value === 'accepted').length,
    };
  }

  @Get('history/:outletId')
  @Header('Cache-Control', 'private, no-store')
  async history(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const propertyId = await this.supervisor(actor, outletId);
    return this.db.auditLog.findMany({
      where: {
        propertyId,
        targetType: 'outlet',
        targetId: outletId,
        action: {
          in: [
            'mobile.help',
            'mobile.help.ack',
            'mobile.supervisor.reviewed',
            'mobile.supervisor.policy',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, action: true, createdAt: true, after: true },
    });
  }
  @Get('supervisor/:outletId')
  @Header('Cache-Control', 'private, no-store')
  async review(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.supervisor(actor, outletId);
    const [policy] = await this.db.$queryRaw<
      { minutes: number }[]
    >`SELECT minutes FROM mobile_supervisor_settings WHERE "outletId"=${outletId}`;
    const counts = await this.db.$queryRaw<{ kind: string; count: number; through: Date }[]>`
     SELECT q.kind,count(*)::integer AS count,max(q."startedAt") AS through FROM mobile_supervisor_due q
     WHERE q."outletId"=${outletId} AND NOT EXISTS(
      SELECT 1 FROM mobile_alert_reads r WHERE r."orderId"=q."orderId" AND r."userId"=${actor.id}
      AND r."outletId"=${outletId} AND r.kind='supervisor_'||q.kind AND r."seenAt">=q."startedAt")
     GROUP BY q.kind ORDER BY q.kind`;
    const help = await this.db.$queryRaw<{ id: string; createdAt: Date; name: string }[]>`
     SELECT a.id,a."createdAt",u.name FROM audit_logs a JOIN users u ON u.id=a."actorId"
     WHERE a.action='mobile.help' AND a."actorId"<>${actor.id} AND a."targetId"=${outletId} AND a."createdAt">now()-interval '30 minutes'
     AND NOT EXISTS(SELECT 1 FROM audit_logs b WHERE b.action='mobile.help.ack' AND b."targetId"=${outletId} AND b.reason=a.id)
     ORDER BY a."createdAt" DESC`;
    return { minutes: policy?.minutes ?? 5, counts, ...(help.length ? { help } : {}) };
  }
  @Post('supervisor/:outletId')
  async configure(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(supervision)) body: z.infer<typeof supervision>,
  ) {
    const propertyId = await this.supervisor(actor, outletId);
    await this.db.$transaction(async (tx) => {
      if ('ack' in body) {
        if (
          !(await tx.auditLog.findFirst({
            where: {
              propertyId,
              action: 'mobile.help',
              targetId: outletId,
              id: body.ack,
              actorId: { not: actor.id },
            },
          }))
        )
          throw new ForbiddenException();
      } else if ('minutes' in body) {
        await tx.$executeRaw`INSERT INTO mobile_supervisor_settings ("outletId",minutes,"updatedBy") VALUES
          (${outletId},${body.minutes},${actor.id}) ON CONFLICT ("outletId") DO UPDATE SET
          minutes=excluded.minutes,"updatedBy"=excluded."updatedBy","updatedAt"=now()`;
      } else {
        await tx.$executeRaw`INSERT INTO mobile_alert_reads ("userId","outletId",kind,"orderId")
          SELECT ${actor.id},${outletId},'supervisor_'||kind,"orderId" FROM mobile_supervisor_due
          WHERE "outletId"=${outletId} AND kind=${body.kind} AND "startedAt"<=${new Date(body.through)}
          ON CONFLICT ("userId","outletId",kind,"orderId") DO UPDATE SET "seenAt"=now()`;
      }
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId,
          reason: 'ack' in body ? body.ack : null,
          action:
            'ack' in body
              ? 'mobile.help.ack'
              : 'minutes' in body
                ? 'mobile.supervisor.policy'
                : 'mobile.supervisor.reviewed',
          targetType: 'outlet',
          targetId: outletId,
          after: body,
        },
      });
    });
    return this.review(outletId, actor);
  }
  private incomingScope(propertyId: string, actor: StaffUserData): Prisma.OrderWhereInput {
    const scope = assistedOutletScope(actor);
    if (!scope.OR?.some((entry) => entry.propertyId === propertyId)) throw new ForbiddenException();
    return {
      propertyId,
      outlet: { propertyId, status: 'active', ...scope },
      // Assisted orders can also have a null createdByStaff.
      guestSession: { is: { qrToken: { not: 'staff-assisted' } } },
      createdByStaff: null,
      isSynthetic: false,
      status: 'placed',
      OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
    };
  }

  @Get('incoming/:propertyId')
  @Header('Cache-Control', 'private, no-store')
  async incoming(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    const rows = await this.db.order.findMany({
      where: { ...this.incomingScope(propertyId, actor), outletId },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        outletId: true,
        number: true,
        ...timedBill,
        currency: true,
        totalMinor: true,
        status: true,
        paymentMethod: true,
        placedAt: true,
        kdsNotifiedAt: true,
        table: { select: { label: true } },
        room: { select: { number: true } },
        items: { select: { quantity: true, menuItemSnapshot: true } },
        mobileAlertReads: {
          where: { userId: actor.id, kind: 'arrival' },
          select: { seenAt: true },
        },
      },
    });
    return rows
      .map(ticketClock)
      .map(
        ({
          items,
          mobileAlertReads,
          table,
          room,
          kdsNotifiedAt,
          currency,
          totalMinor,
          status,
          paymentMethod,
          ...ticket
        }) => ({
          ...ticket,
          arrivedAt: kdsNotifiedAt ?? ticket.placedAt,
          table: table?.label ?? null,
          room: room?.number ?? null,
          seen: mobileAlertReads.length > 0,
          items: items.map(({ quantity, menuItemSnapshot }) => ({
            quantity,
            name: String((menuItemSnapshot as { name?: string } | null)?.name ?? 'Item').slice(
              0,
              160,
            ),
          })),
        }),
      );
  }

  @Get('incoming/:propertyId/:orderId')
  @Header('Cache-Control', 'private, no-store')
  async incomingDetails(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const row = await this.db.order.findFirst({
      where: { id: orderId, ...this.incomingScope(propertyId, actor) },
      select: {
        status: true,
        paymentMethod: true,
        notes: true,
        currency: true,
        subtotalMinor: true,
        taxMinor: true,
        tipMinor: true,
        serviceChargeMinor: true,
        totalMinor: true,
        ...billPayments,
        items: {
          select: {
            quantity: true,
            menuItemSnapshot: true,
            linePriceMinor: true,
            unitPriceMinor: true,
          },
        },
      },
    });
    if (!row) throw new ForbiddenException('Order is no longer waiting or available.');
    return {
      paymentMethod: row.paymentMethod,
      notes: row.notes,
      currency: row.currency,
      subtotalMinor: row.subtotalMinor,
      taxMinor: row.taxMinor,
      tipMinor: row.tipMinor,
      serviceChargeMinor: row.serviceChargeMinor,
      totalMinor: row.totalMinor,
      dueMinor: row.paymentMethod === 'owner_internal' ? 0 : dueOnBill(row),
      items: row.items.map(({ menuItemSnapshot, ...line }) => {
        const snapshot = menuItemSnapshot as { name?: string; modifierDescriptions?: unknown };
        return {
          ...line,
          name: String(snapshot?.name || 'Item'),
          modifiers: Array.isArray(snapshot?.modifierDescriptions)
            ? snapshot.modifierDescriptions.filter((x) => typeof x === 'string')
            : [],
        };
      }),
    };
  }

  @Post('incoming/:propertyId/:orderId/seen')
  async acknowledge(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const row = await this.db.order.findFirst({
      where: { id: orderId, ...this.incomingScope(propertyId, actor) },
      select: { outletId: true },
    });
    if (!row) throw new ForbiddenException('Order is no longer waiting or available.');
    await this.db.$executeRaw`
      INSERT INTO "mobile_alert_reads" ("userId", "outletId", "kind", "orderId")
      SELECT ${actor.id}, "outletId", 'arrival', id FROM active_orders
      WHERE id=${orderId} AND "propertyId"=${propertyId} AND "outletId"=${row.outletId}
        AND status='placed' AND "createdByStaff" IS NULL AND NOT "isSynthetic"
      ON CONFLICT DO NOTHING`;
    return { seen: true };
  }

  @Post(':outletId')
  async sync(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(request)) { kind, ids, read }: z.infer<typeof request>,
  ) {
    const properties = actor.roles
      .filter(
        (r) =>
          roles[kind]!.includes(r.role) &&
          (!r.outletId || (r.outletId === outletId && r.role !== 'group_admin')),
      )
      .map((r) => r.propertyId);
    if (
      !properties.length ||
      !(await this.db.outlet.findFirst({
        where: { id: outletId, status: 'active', propertyId: { in: properties } },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const acknowledged = read.filter((id) => ids.includes(id));
    if (acknowledged.length)
      await this.db.$executeRaw`
 INSERT INTO "mobile_alert_reads" ("userId","outletId","kind","orderId")
 SELECT ${actor.id},${outletId},${kind},id FROM active_orders WHERE "outletId"=${outletId}
 AND id IN (${Prisma.join(acknowledged)}) AND NOT "isSynthetic"
 ON CONFLICT DO NOTHING`;
    const rows = ids.length
      ? await this.db.$queryRaw<{ orderId: string }[]>`
 SELECT "orderId" FROM "mobile_alert_reads" WHERE "userId"=${actor.id} AND "outletId"=${outletId} AND kind=${kind}
 AND "orderId" IN (${Prisma.join(ids)})`
      : [];
    return { read: rows.map((r) => r.orderId) };
  }
}
