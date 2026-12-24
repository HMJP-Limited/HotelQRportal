import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
const assignment = z
  .object({
    runnerId: z.string().uuid(),
    revision: z.number().int().positive(),
    reason: z.string().trim().min(3).max(200),
  })
  .strict();
@Controller('api/v1/staff/outlets/:outletId/handover')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('manager', 'property_admin', 'group_admin')
export class HandoverController {
  constructor(private readonly db: PrismaClient) {}
  private async outlet(id: string, actor: StaffUserData) {
    const outlet = await this.db.outlet.findFirst({
      where: {
        id,
        OR: actor.roles
          .filter(
            (r) =>
              ['manager', 'property_admin', 'group_admin'].includes(r.role) &&
              (!r.outletId || r.outletId === id),
          )
          .map((r) => ({ propertyId: r.propertyId })),
      },
    });
    if (!outlet) throw new NotFoundException('Outlet unavailable');
    return outlet;
  }
  @Get()
  async read(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Query('cursor') cursor?: string,
  ) {
    const outlet = await this.outlet(id, actor);
    const scope = {
      propertyId: outlet.propertyId,
      role: 'runner',
      OR: [{ outletId: id }, { outletId: null }],
    };
    const runners = await this.db.user.findMany({
      where: { isTestAccount: false, status: 'active', roleAssignments: { some: scope } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const orders = await this.db.order.findMany({
      where: {
        outletId: id,
        isSynthetic: false,
        OR: [
          { status: { in: ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'] } },
          { printJob: { status: { in: ['failed', 'dlq'] } } },
          { deliveryExceptions: { some: { status: { in: ['pending', 'failed'] } } } },
        ],
      },
      include: {
        printJob: { select: { status: true } },
        deliveryExceptions: {
          where: { status: { in: ['pending', 'failed'] } },
          select: { id: true },
        },
      },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return {
      runners,
      nextCursor: orders.length > 50 ? orders[49]!.id : null,
      orders: orders.slice(0, 50).map((o) => ({
        id: o.id,
        number: o.number,
        dailyNumber: o.dailyNumber,
        status: o.status,
        revision: o.revision,
        printStatus: o.printJob?.status,
        owner:
          runners.find((r) => r.id === o.claimedByStaff)?.name ??
          (o.claimedByStaff
            ? 'Assigned runner'
            : ['ready', 'out_for_delivery'].includes(o.status)
              ? 'Runner team'
              : 'Kitchen team'),
        next: o.deliveryExceptions.length
          ? 'Resolve delivery exception'
          : o.printJob && ['failed', 'dlq'].includes(o.printJob.status)
            ? 'Retry kitchen print'
            : ({
                placed: 'Accept order',
                accepted: 'Start preparation',
                preparing: 'Mark ready',
                ready: 'Collect order',
                out_for_delivery: 'Confirm delivery',
              }[o.status] ?? 'Review order'),
        since: o.outAt ?? o.readyAt ?? o.acceptedAt ?? o.placedAt,
        claimedBy: o.claimedByStaff,
      })),
    };
  }
  @Get('receipt')
  async receipt(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number: string,
  ) {
    await this.outlet(outletId, actor);
    if (!number?.trim()) throw new NotFoundException('Enter the receipt number.');
    const order = await this.db.order.findFirst({
      where: {
        outletId,
        isSynthetic: false,
        number: { equals: number.trim().slice(0, 100), mode: 'insensitive' },
      },
      include: {
        items: true,
        managerActions: {
          select: {
            id: true,
            action: true,
            amountMinor: true,
            status: true,
            correctionLineId: true,
            stockDisposition: true,
          },
        },
        payments: {
          select: { provider: true, status: true, amountMinor: true, refundedAmountMinor: true },
        },
        cashCollections: { select: { amountMinor: true } },
        cashPayouts: { select: { amountMinor: true } },
      },
    });
    if (!order) throw new NotFoundException('Receipt not found at this outlet.');
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      currency: order.currency,
      totalMinor: order.totalMinor,
      paymentMethod: order.paymentMethod,
      items: order.items.map((i) => ({
        id: i.id,
        name: (i.menuItemSnapshot as { name?: string }).name ?? 'Item',
        quantity: i.quantity,
        lineMinor: i.linePriceMinor,
      })),
      actions: order.managerActions,
      payments: order.payments,
      cashCollected: order.cashCollections.reduce((s, c) => s + c.amountMinor, 0),
      cashRefunded: order.cashPayouts.reduce((s, c) => s + c.amountMinor, 0),
    };
  }
  @Post(':id/assign')
  async assign(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(assignment)) input: z.infer<typeof assignment>,
  ) {
    const outlet = await this.outlet(outletId, actor);
    return this.db.$transaction(async (tx) => {
      const runner = await tx.user.findFirst({
        where: {
          id: input.runnerId,
          status: 'active',
          roleAssignments: {
            some: {
              propertyId: outlet.propertyId,
              role: 'runner',
              OR: [{ outletId }, { outletId: null }],
            },
          },
        },
      });
      if (!runner) throw new NotFoundException('Runner unavailable');
      const order = await tx.order.findFirst({ where: { id, outletId, isSynthetic: false } });
      if (!order) throw new NotFoundException('Order unavailable');
      const changed = await tx.order.updateMany({
        where: {
          id,
          outletId,
          status: 'ready',
          revision: input.revision,
          claimedByStaff: order.claimedByStaff,
        },
        data: { claimedByStaff: runner.id, claimedAt: new Date(), revision: { increment: 1 } },
      });
      if (!changed.count) throw new ConflictException('Order changed. Refresh before assigning.');
      await tx.orderEvent.create({
        data: {
          orderId: id,
          fromStatus: 'ready',
          toStatus: 'ready',
          actorType: 'staff',
          actorId: actor.id,
          revision: input.revision + 1,
          note: 'Runner assignment: ' + input.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: outlet.propertyId,
          actorType: 'staff',
          actorId: actor.id,
          targetType: 'order',
          targetId: id,
          action: 'order.runner_assigned',
          before: { runnerId: order.claimedByStaff },
          after: { runnerId: runner.id },
          reason: input.reason,
        },
      });
      return { assigned: true };
    });
  }
}
