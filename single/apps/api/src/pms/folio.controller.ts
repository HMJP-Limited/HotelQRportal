import {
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

const change = z.discriminatedUnion('action', [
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
    return this.db.room.findMany({
      where: { propertyId: { in: this.properties(actor) } },
      orderBy: { number: 'asc' },
      select: {
        id: true,
        number: true,
        propertyId: true,
        stays: {
          where: { checkedOutAt: null },
          select: { id: true, folioRef: true, canCharge: true },
        },
      },
    });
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
        await tx.roomStay.update({ where: { id }, data: { checkedOutAt: now } });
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
