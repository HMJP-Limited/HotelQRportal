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
    return { minutes: policy?.minutes ?? 5, counts };
  }
  @Post('supervisor/:outletId')
  async configure(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(supervision)) body: z.infer<typeof supervision>,
  ) {
    const propertyId = await this.supervisor(actor, outletId);
    await this.db.$transaction(async (tx) => {
      if ('minutes' in body) {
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
          action: 'minutes' in body ? 'mobile.supervisor.policy' : 'mobile.supervisor.reviewed',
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
    return rows.map(({ items, mobileAlertReads, table, room, kdsNotifiedAt, ...ticket }) => ({
      ...ticket,
      arrivedAt: kdsNotifiedAt ?? ticket.placedAt,
      table: table?.label ?? null,
      room: room?.number ?? null,
      seen: mobileAlertReads.length > 0,
      items: items.map(({ quantity, menuItemSnapshot }) => ({
        quantity,
        name: String((menuItemSnapshot as { name?: string } | null)?.name ?? 'Item').slice(0, 160),
      })),
    }));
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
      SELECT ${actor.id}, "outletId", 'arrival', id FROM orders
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
 SELECT ${actor.id},${outletId},${kind},id FROM orders WHERE "outletId"=${outletId}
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
