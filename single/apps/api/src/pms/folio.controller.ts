import { issuePdf } from '../printer/snapshot.js';
import { profiles, profile, recordDocument, copies } from '../printer/profiles.js';
import { letterhead } from '../printer/sheet.js';
import {
  guardDiary,
  canDateStay,
  expectedDeparture,
  saveWindow,
  requireInspection,
} from './stay-window.js';
import { buildFolioPdf, stayAmounts, stayStatement } from './folio-pdf.js';
import type { FastifyReply } from 'fastify';
import {
  Res,
  Query,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { billPayments, dueOnBill } from '../finance/bill-balance.js';

const stayStatementInput = stayAmounts.extend({
  revision: z.number().int().nonnegative(),
  currency: z.string().length(3),
});
const change = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('departure'),
    expectedDeparture: z.iso.datetime({ local: true, offset: true }),
    revision: z.number().int().nonnegative(),
    reason: z.string().trim().min(5).max(300),
  }),
  z.object({ action: z.literal('charging'), canCharge: z.boolean() }).strict(),
  z
    .object({ action: z.literal('move'), roomId: z.string().uuid(), requestId: z.string().uuid() })
    .strict(),
]);
@Controller('api/v1/staff/reception')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('front_desk', 'manager', 'property_admin', 'group_admin')
export class FolioController {
  constructor(private readonly db: PrismaClient) {}
  private properties(actor: StaffUserData) {
    return actor.roles
      .filter(
        (r) =>
          !r.outletId &&
          ['front_desk', 'manager', 'property_admin', 'group_admin'].includes(r.role),
      )
      .map((r) => r.propertyId);
  }
  @Get('rooms')
  async rooms(@CurrentUser() actor: StaffUserData) {
    const rooms = await this.db.room.findMany({
      where: { propertyId: { in: this.properties(actor) } },
      orderBy: { number: 'asc' },
      select: {
        id: true,
        number: true,
        propertyId: true,
        property: { select: { baseCurrency: true, timeZone: true } },
        stays: {
          where: { checkedOutAt: null },
          select: {
            id: true,
            folioRef: true,
            source: true,
            canCharge: true,
            folioGroupId: true,
            stayCharges: true,
          },
        },
      },
    });
    const roots = await this.db.roomStay.findMany({
      where: {
        id: {
          in: rooms.flatMap((r) =>
            r.stays.flatMap((s) => (s.folioGroupId ? [s.folioGroupId] : [])),
          ),
        },
        room: { propertyId: { in: this.properties(actor) } },
      },
      select: { id: true, stayCharges: true },
    });
    const windows = await this.db.$queryRaw<
      { stay: string; expectedDeparture: Date; revision: number }[]
    >`
    select stay,expected_at as "expectedDeparture",revision from booking_stay_windows where stay=any(${rooms.flatMap((r) => r.stays.map((s) => s.id))}::text[])`;
    const allowed = new Map<string, boolean>();
    for (const p of new Set(rooms.map((r) => r.propertyId)))
      allowed.set(p, await canDateStay(this.db, actor, p));
    return rooms.map((r) => ({
      canDateStay: allowed.get(r.propertyId),
      ...r,
      stays: r.stays.map((s) => ({
        ...s,
        window: windows.find((w) => w.stay === s.id),
        stayCharges: s.folioGroupId
          ? roots.find((t) => t.id === s.folioGroupId)?.stayCharges
          : s.stayCharges,
      })),
    }));
  }
  @Post('stays/:id/statement')
  async saveStatement(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(stayStatementInput)) input: z.infer<typeof stayStatementInput>,
  ) {
    return this.db.$transaction(async (tx) => {
      const stay = await tx.roomStay.findFirst({
        where: { id, checkedOutAt: null, room: { propertyId: { in: this.properties(actor) } } },
        include: { room: { include: { property: { select: { baseCurrency: true } } } } },
      });
      if (!stay) throw new NotFoundException('Active stay unavailable');
      const root = stay.folioGroupId ?? id;
      await tx.$queryRaw`SELECT id FROM room_stays WHERE id=${root} FOR UPDATE`;
      if (!(await tx.roomStay.findFirst({ where: { id, checkedOutAt: null } })))
        throw new ConflictException('Stay already closed.');
      const first = await tx.roomStay.findFirstOrThrow({
        where: { id: root, room: { propertyId: stay.room.propertyId } },
      });
      if (first.source === 'desk_pilot')
        throw new ConflictException('Manage this folio in Reservations.');
      const before = first.stayCharges ? stayStatement.parse(first.stayCharges) : null;
      if (
        (before?.revision ?? 0) !== input.revision ||
        input.currency !== stay.room.property.baseCurrency
      )
        throw new ConflictException('Folio details changed. Reload before saving.');
      const after = stayStatement.parse({ ...input, revision: input.revision + 1 });
      await tx.roomStay.update({ where: { id: root }, data: { stayCharges: after } });
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: stay.room.propertyId,
          action: 'folio.statement.updated',
          targetType: 'room_stay',
          targetId: root,
          before: before ?? undefined,
          after,
        },
      });
      return after;
    });
  }
  @Get('stays/:id/folio.pdf')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
    @Query('print') print?: string,
  ) {
    const snapshot = await this.db.$transaction(
      async (tx) => {
        const selected = await tx.roomStay.findFirst({
          where: { id, room: { propertyId: { in: this.properties(actor) } } },
          include: { room: { include: { property: { select: { name: true, timeZone: true } } } } },
        });
        if (!selected) throw new NotFoundException('Folio unavailable');
        const root = selected.folioGroupId ?? id;
        const stays = await tx.roomStay.findMany({
          where: {
            room: { propertyId: selected.room.propertyId },
            OR: [{ id: root }, { folioGroupId: root }],
          },
          include: { room: true },
          orderBy: { checkedInAt: 'asc' },
        });
        const first = stays.find((s) => s.id === root);
        if (first?.source === 'desk_pilot')
          throw new ConflictException('Use reception guest documents.');
        if (!first?.stayCharges)
          throw new ConflictException('Confirm the accommodation total and deposits first.');
        const amounts = stayStatement.parse(first.stayCharges);
        const orders = await tx.order.findMany({
          where: {
            propertyId: selected.room.propertyId,
            roomStayId: { in: stays.map((s) => s.id) },
            isSynthetic: false,
            OR: [{ paymentMethod: 'room_charge' }, { pmsPostings: { some: {} } }],
          },
          include: { ...billPayments, outlet: true, pmsPostings: true },
          orderBy: { placedAt: 'asc' },
        });
        const charges = orders.flatMap((o) => {
          const posted = o.pmsPostings.filter((p) => p.status === 'posted');
          const amount = posted.reduce((sum, p) => sum + p.amountMinor, 0);
          if (
            o.pmsPostings.some((p) => ['pending', 'failed', 'posting'].includes(p.status)) ||
            (o.paymentMethod === 'room_charge' && dueOnBill({ ...o, pmsPostings: posted }) > 0) ||
            (amount && o.currency !== amounts.currency)
          )
            throw new ConflictException(
              'Resolve unposted charges or mixed currencies before issuing this folio.',
            );
          return amount
            ? [
                {
                  date: o.placedAt,
                  order: o.number,
                  dailyNumber: o.dailyNumber,
                  outlet: (o.outlet.nameI18n as { en?: string }).en ?? 'Room service',
                  amount,
                  currency: o.currency,
                },
              ]
            : [];
        });
        return {
          propertyId: selected.room.propertyId,
          hotel: selected.room.property.name,
          zone: selected.room.property.timeZone,
          reference: first.folioRef,
          arrival: first.checkedInAt,
          departure: stays.at(-1)?.checkedOutAt,
          rooms: stays.map((s) => s.room.number),
          amounts,
          charges,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const style = profile(await profiles(this.db, snapshot.propertyId), 'folio');
    const bytes = await buildFolioPdf(
      snapshot,
      await letterhead(this.db, snapshot.propertyId),
      style,
      actor.name,
    );
    const issued = await issuePdf(
      reply,
      bytes,
      this.db,
      actor.id,
      snapshot.propertyId,
      'property',
      'folio',
      snapshot.reference,
      snapshot,
    );
    await recordDocument(
      this.db,
      snapshot.propertyId,
      actor.id,
      'folio',
      snapshot.reference,
      issued !== bytes,
    );
    return reply
      .type('application/pdf')
      .header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', 'attachment; filename="guest-folio.pdf"')
      .send(Buffer.from(await copies(issued, print === '1' ? style.copies : 1)));
  }
  @Get('stays/:id')
  async read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    const stay = await this.db.roomStay.findFirst({
      where: { id, room: { propertyId: { in: this.properties(actor) } } },
    });
    if (!stay) throw new NotFoundException('Folio unavailable');
    const root = stay.folioGroupId ?? stay.id;
    const orders = await this.db.order.findMany({
      where: {
        isSynthetic: false,
        OR: [{ paymentMethod: 'room_charge' }, { pmsPostings: { some: {} } }],
        roomStay: {
          room: { propertyId: { in: this.properties(actor) } },
          OR: [{ id: root }, { folioGroupId: root }],
        },
      },
      orderBy: { placedAt: 'asc' },
      include: {
        ...billPayments,
        outlet: { select: { nameI18n: true } },
        items: { select: { menuItemSnapshot: true, quantity: true, linePriceMinor: true } },
        pmsPostings: { select: { id: true, amountMinor: true, status: true } },
      },
    });
    return orders.map((o) => ({
      id: o.id,
      number: o.number,
      placedAt: o.placedAt,
      status: o.status,
      currency: o.currency,
      outlet: (o.outlet.nameI18n as { en?: string }).en,
      totalMinor: o.totalMinor,
      outstandingMinor:
        o.paymentMethod !== 'room_charge'
          ? 0
          : dueOnBill({ ...o, pmsPostings: o.pmsPostings.filter((p) => p.status === 'posted') }),
      postings: o.pmsPostings,
      items: o.items.map((i) => ({
        name: (i.menuItemSnapshot as { name?: string }).name ?? 'Item',
        quantity: i.quantity,
        amountMinor: i.linePriceMinor,
      })),
    }));
  }
  @Post('stays/:id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(change)) input: z.infer<typeof change>,
  ) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.roomStay.findFirst({
        where: { id, room: { propertyId: { in: this.properties(actor) } } },
        include: { room: true },
      });
      if (!current) throw new NotFoundException('Folio unavailable');
      const destination = input.action === 'move' ? input.roomId : current.roomId;
      await tx.$queryRaw`SELECT id FROM rooms WHERE id IN (${current.roomId},${destination}) ORDER BY id FOR UPDATE`;
      const stay = await tx.roomStay.findUniqueOrThrow({ where: { id } });
      if (stay.source === 'desk_pilot')
        throw new ConflictException('Manage this stay in Reservations.');
      const [window] = await tx.$queryRaw<
        { at: Date; revision: number }[]
      >`select expected_at as at,revision from booking_stay_windows where stay=${id}`;
      if (input.action === 'departure') {
        if (stay.checkedOutAt || input.revision !== (window?.revision ?? 0))
          throw new ConflictException('Refresh the stay and review the current departure.');
        const end = await expectedDeparture(
          tx,
          actor,
          current.room.propertyId,
          input.expectedDeparture,
        );
        await guardDiary(tx, current.room.propertyId, current.roomId, new Date(), end, id);
        await saveWindow(tx, id, end);
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: actor.id,
            propertyId: current.room.propertyId,
            targetType: 'room_stay',
            targetId: id,
            action: 'folio.departure',
            reason: input.reason,
            before: { expectedDeparture: window?.at.toISOString() ?? null },
            after: { expectedDeparture: end.toISOString(), revision: input.revision + 1 },
          },
        });
        return { id };
      }
      let next = id;
      if (input.action === 'move') {
        const prior = await tx.roomStay.findUnique({ where: { id: input.requestId } });
        if (
          prior?.roomId === destination &&
          prior.folioGroupId === (stay.folioGroupId ?? id) &&
          stay.checkedOutAt
        )
          return { id: prior.id };
        const room = await tx.room.findFirst({
          where: {
            id: destination,
            propertyId: current.room.propertyId,
            stays: { none: { checkedOutAt: null } },
          },
        });
        if (!room || stay.checkedOutAt || destination === stay.roomId)
          throw new ConflictException('Select a vacant room and an active stay.');
        const now = new Date();
        await guardDiary(tx, current.room.propertyId, destination, now, window?.at ?? null);
        await tx.roomStay.update({ where: { id }, data: { checkedOutAt: now } });
        await requireInspection(tx, current.roomId);
        next = (
          await tx.roomStay.create({
            data: {
              id: input.requestId,
              roomId: destination,
              folioGroupId: stay.folioGroupId ?? id,
              guestNameDigest: stay.guestNameDigest,
              folioRef: stay.folioRef,
              canCharge: stay.canCharge,
              source: stay.source,
              checkedInAt: now,
            },
          })
        ).id;
        if (window) await saveWindow(tx, next, window.at);
      } else {
        if (stay.checkedOutAt) throw new ConflictException('Stay already checked out.');
        await tx.roomStay.update({ where: { id }, data: { canCharge: input.canCharge } });
      }
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: current.room.propertyId,
          targetType: 'room_stay',
          targetId: id,
          action: 'folio.' + input.action,
          after: { ...input, stayId: next },
        },
      });
      return { id: next };
    });
  }
}
