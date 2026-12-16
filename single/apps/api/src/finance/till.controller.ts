import { sendEquipment } from '../printer/equipment.js';
import { readRoutes } from '../printer/routes.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { assertNoPendingCorrection } from './bill-balance.js';
import { billPayments, dueOnBill, billNetDue } from './bill-balance.js';
import {
  BadRequestException,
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
import { Prisma, PrismaClient } from '@prisma/client';
import { CASHIER_ROLES } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assistedOutletScope } from '../order/assisted-scope.js';

const minor = z.number().int().min(0).max(2147483647);
const openSchema = z
  .object({ registerName: z.string().trim().min(1).max(60), openingMinor: minor })
  .strict();
const collectionSchema = z
  .object({
    requestId: z.string().uuid(),
    shiftId: z.string().uuid(),
    orderId: z.string().uuid(),
    amountMinor: minor.positive(),
    tenderedMinor: minor,
  })
  .strict()
  .refine((x) => x.tenderedMinor >= x.amountMinor, 'Cash received must cover the amount applied');
const closeSchema = z.object({ countedMinor: minor }).strict();
const payable = [
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'completed',
  'completed_with_comp',
  'partial_void',
  'voided',
  'cancelled',
];
@Controller('api/v1/staff/outlets/:outletId/till')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...CASHIER_ROLES)
export class TillController {
  constructor(
    private readonly db: PrismaClient,
    private readonly config?: IntegrationConfigService,
  ) {}
  private async outlet(id: string, actor: StaffUserData) {
    const outlet = await this.db.outlet.findFirst({
      where: { id, ...assistedOutletScope(actor, true) },
      select: {
        id: true,
        propertyId: true,
        printRoutes: true,
        property: { select: { baseCurrency: true } },
      },
    });
    if (!outlet) throw new NotFoundException('Outlet unavailable');
    return outlet;
  }
  private async lockDay(tx: Prisma.TransactionClient, outletId: string) {
    const [day] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM business_days WHERE "outletId"=${outletId} AND status='open' AND "collectionMode"='explicit' FOR UPDATE`;
    if (!day)
      throw new ConflictException('Open a collection-enabled business day in Finance first.');
    return day;
  }
  @Get()
  async dashboard(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') rawNumber?: unknown,
    @Query('cursor') cursor?: string,
  ) {
    const filter = z.string().optional().safeParse(rawNumber);
    if (!filter.success) throw new BadRequestException('Order number must be a single text value.');
    const searchNumber = filter.data?.substring(0, 80);
    if (cursor !== undefined && !z.string().uuid().safeParse(cursor).success)
      throw new BadRequestException('Enter a valid order cursor.');
    const outlet = await this.outlet(id, actor);
    const day = await this.db.businessDay.findFirst({
      where: { outletId: id, status: 'open' },
      select: { id: true, collectionMode: true, openedAt: true },
    });
    const shift =
      day &&
      (await this.db.tillShift.findFirst({
        where: { businessDayId: day.id, cashierId: actor.id, closedAt: null },
        select: { id: true, registerName: true, openedAt: true },
      }));
    // An order delivered during a legacy business day already counted towards its close.
    const legacy = await this.db.businessDay.findFirst({
      where: { outletId: id, collectionMode: 'legacy' },
      orderBy: { openedAt: 'desc' },
      select: { closedAt: true },
    });
    const orders = await this.db.order.findMany({
      where: {
        outletId: id,
        trackCashCollection: true,
        isSynthetic: false,
        paymentMethod: 'cash_on_delivery',
        status: { in: payable },
        ...(legacy?.closedAt
          ? { OR: [{ deliveredAt: null }, { deliveredAt: { gt: legacy.closedAt } }] }
          : {}),
        ...(searchNumber ? { number: { contains: searchNumber, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: 41,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: billPayments,
    });
    return {
      day,
      shift,
      currency: outlet.property.baseCurrency,
      nextCursor: orders.length > 40 ? orders[39]!.id : null,
      orders: orders.slice(0, 40).map((order) => ({
        id: order.id,
        number: order.number,
        status: order.status,
        totalMinor: order.totalMinor,
        dueMinor: dueOnBill(order),
        refundMinor: Math.min(
          order.cashCollections.reduce((s, c) => s + c.amountMinor, 0) -
            order.cashPayouts.reduce((s, c) => s + c.amountMinor, 0),
          Math.max(0, -billNetDue(order)),
        ),
      })),
    };
  }
  @Post('open')
  async open(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(openSchema)) input: z.infer<typeof openSchema>,
  ) {
    await this.outlet(id, actor);
    return this.db.$transaction(async (tx) => {
      const day = await this.lockDay(tx, id);
      const current = await tx.tillShift.findFirst({
        where: {
          businessDayId: day.id,
          closedAt: null,
          OR: [
            { cashierId: actor.id },
            { registerName: { equals: input.registerName, mode: 'insensitive' } },
          ],
        },
      });
      if (current) {
        if (
          current.cashierId === actor.id &&
          current.registerName === input.registerName &&
          current.openingMinor === input.openingMinor
        )
          return current;
        throw new ConflictException('Cashier or till already has an open shift.');
      }
      return tx.tillShift.create({
        data: { ...input, businessDayId: day.id, cashierId: actor.id },
      });
    });
  }
  @Post('collect')
  async collect(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(collectionSchema)) input: z.infer<typeof collectionSchema>,
  ) {
    const outlet = await this.outlet(id, actor);
    let created = false;
    const result = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.orderId}))`;
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${input.orderId} AND "outletId"=${id} FOR UPDATE`;
      const shift = await tx.tillShift.findFirst({
        where: { id: input.shiftId, cashierId: actor.id, businessDay: { outletId: id } },
      });
      if (!shift) throw new NotFoundException('Till unavailable');
      const existing = await tx.cashCollection.findUnique({
        where: { requestId: input.requestId },
      });
      if (existing) {
        if (
          existing.collectorId === actor.id &&
          existing.orderId === input.orderId &&
          existing.shiftId === input.shiftId &&
          existing.amountMinor === input.amountMinor &&
          existing.tenderedMinor === input.tenderedMinor
        )
          return existing;
        throw new ConflictException('Collection reference already used.');
      }
      const day = await this.lockDay(tx, id);
      const validShift = await tx.tillShift.findFirst({
        where: { id: shift.id, businessDayId: day.id, closedAt: null },
      });
      if (!validShift) throw new ConflictException('Till is closed.');
      const order = await tx.order.findFirst({
        where: {
          id: input.orderId,
          outletId: id,
          trackCashCollection: true,
          isSynthetic: false,
          paymentMethod: 'cash_on_delivery',
          status: { in: payable },
        },
        include: billPayments,
      });
      if (!order) throw new NotFoundException('Bill unavailable for cash collection.');
      await assertNoPendingCorrection(tx, order.id);
      const legacy =
        order.deliveredAt &&
        (await tx.businessDay.findFirst({
          where: { outletId: id, collectionMode: 'legacy', closedAt: { gte: order.deliveredAt } },
        }));
      if (legacy) throw new ConflictException('This delivery predates explicit cash collection.');
      if (
        await tx.payment.count({
          where: {
            orderId: order.id,
            status: {
              in: [
                'initializing',
                'pending',
                'authorised',
                'refund_unknown',
                'refund_pending',
                'refund_initiating',
              ],
            },
          },
        })
      )
        throw new ConflictException(
          'Await the outstanding provider payment before collecting cash.',
        );
      if (input.amountMinor > dueOnBill(order))
        throw new ConflictException('The bill balance changed. Refresh before collecting.');
      created = true;
      return tx.cashCollection.create({ data: { ...input, collectorId: actor.id } });
    });
    if (created && this.config && outlet.printRoutes) {
      try {
        const routes = readRoutes(outlet.printRoutes);
        if (routes.drawer && routes.cashier) {
          await sendEquipment(
            this.config,
            outlet.propertyId,
            routes.cashier,
            'drawer',
            'drawer:' + result.id,
            Buffer.from('{}'),
          );
        }
      } catch {
        return { ...result, drawerFailed: true };
      }
    }
    return result;
  }
  @Post('payout')
  async payout(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(collectionSchema)) input: z.infer<typeof collectionSchema>,
  ) {
    await this.outlet(id, actor);
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.orderId}))`;
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${input.orderId} AND "outletId"=${id} FOR UPDATE`;
      const replay = await tx.cashPayout.findUnique({
        where: { requestId: input.requestId },
        include: { shift: { include: { businessDay: true } } },
      });
      if (replay) {
        if (
          replay.orderId === input.orderId &&
          replay.shiftId === input.shiftId &&
          replay.paidBy === actor.id &&
          replay.amountMinor === input.amountMinor &&
          replay.shift.businessDay.outletId === id
        )
          return { id: replay.id };
        throw new ConflictException('Refund reference already used.');
      }
      const day = await this.lockDay(tx, id);
      const shift = await tx.tillShift.findFirst({
        where: { id: input.shiftId, businessDayId: day.id, cashierId: actor.id, closedAt: null },
      });
      if (!shift) throw new ConflictException('Open your till before paying a refund.');
      const order = await tx.order.findFirst({
        where: {
          id: input.orderId,
          outletId: id,
          isSynthetic: false,
          paymentMethod: 'cash_on_delivery',
        },
        include: billPayments,
      });
      if (!order) throw new NotFoundException('Bill unavailable');
      const cash =
        order.cashCollections.reduce((s, c) => s + c.amountMinor, 0) -
        order.cashPayouts.reduce((s, c) => s + c.amountMinor, 0);
      if (!order.managerActions.length || input.amountMinor > Math.min(cash, -billNetDue(order)))
        throw new ConflictException('Amount exceeds the approved cash refund.');
      return tx.cashPayout.create({
        data: {
          requestId: input.requestId,
          orderId: order.id,
          shiftId: shift.id,
          amountMinor: input.amountMinor,
          paidBy: actor.id,
        },
        select: { id: true },
      });
    });
  }
  @Post(':shiftId/close')
  async close(
    @Param('outletId', ParseUUIDPipe) id: string,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(closeSchema)) input: z.infer<typeof closeSchema>,
  ) {
    await this.outlet(id, actor);
    return this.db.$transaction(async (tx) => {
      const owned = { id: shiftId, cashierId: actor.id, businessDay: { outletId: id } };
      let shift = await tx.tillShift.findFirst({ where: owned });
      if (!shift) throw new NotFoundException('Till unavailable');
      if (!shift.closedAt) {
        await this.lockDay(tx, id);
        shift = await tx.tillShift.findFirstOrThrow({ where: owned });
      }
      if (shift.closedAt) {
        if (shift.countedMinor !== input.countedMinor)
          throw new ConflictException('Shift already closed with another count.');
        return shift;
      }
      const result = await tx.cashCollection.aggregate({
        where: { shiftId },
        _sum: { amountMinor: true },
      });
      const refunds = await tx.cashPayout.aggregate({
        where: { shiftId },
        _sum: { amountMinor: true },
      });
      const expected =
        shift.openingMinor + (result._sum.amountMinor ?? 0) - (refunds._sum.amountMinor ?? 0);
      if (expected > 2147483647)
        throw new ConflictException('Till total exceeds the supported range.');
      return tx.tillShift.update({
        where: { id: shiftId },
        data: { closedAt: new Date(), expectedMinor: expected, countedMinor: input.countedMinor },
      });
    });
  }
}
