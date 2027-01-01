import { creditWindow } from '../order/shift-credit.js';
import { mergedPayment } from './merged-payment.js';
import { financials, displayAmounts } from './order-financials.js';
import { assertCollectionWindow } from './shift-balances.js';
import { manual as recordDistribution } from '../payment/distribution-ledger.js';
import { available, staffSurface } from '../payment/collections-policy.js';
import { invalidateAllocation } from '../payment/collections.service.js';
import { modifiedOrders } from '../order/order-change-history.js';
import { discountLabelCredits, orderDiscountLabels } from '../order/discount-labels.js';
import { tillOrderWindow } from './order-shift.js';
import { chargeSummary } from '../order/charge-report.js';
import { orderSearch } from '../order/order-search.js';
import { splitLabels } from '../order/split-labels.js';
import { batchInfo, dueLine, reviewed, lockBatch } from './bulk-collection.js';
import { billLocation, billDestination } from './bill-balance.js';
import { ensureDay, clock } from './pos-day.js';
import { seal } from './pos-summary.js';
import { sendEquipment } from '../printer/equipment.js';
import { readRoutes } from '../printer/routes.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { assertNoPendingCorrection } from './bill-balance.js';
import { billPayments, dueOnBill, billNetDue } from './bill-balance.js';
import {
  ForbiddenException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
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
const cashBatch = batchInfo
  .extend({
    singlePayer: z.literal(true).optional(),
    shiftId: z.string().uuid(),
    lines: z
      .array(dueLine.extend({ requestId: z.string().uuid() }).strict())
      .min(2)
      .max(25),
  })
  .strict();
const verification = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('cash'),
      orderId: z.string().uuid(),
      requestId: z.string().uuid(),
      shiftId: z.string().uuid(),
      amountMinor: minor.positive(),
      tenderedMinor: minor,
    })
    .strict(),
  z
    .object({
      kind: z.literal('manual'),
      orderId: z.string().uuid(),
      amountMinor: minor.positive(),
      reference: z
        .string()
        .trim()
        .min(4)
        .max(80)
        .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]+$/),
    })
    .strict(),
]);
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
  // Read only. Never invoke a gateway or open a day to resolve a lost response.
  @Post('verify')
  @HttpCode(200)
  async verify(
    @CurrentUser() actor: StaffUserData,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Body(new ZodValidationPipe(verification)) q: z.infer<typeof verification>,
  ) {
    await this.outlet(outletId, actor);
    return this.db.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: q.orderId,
            outletId,
            isSynthetic: false,
            outlet: assistedOutletScope(actor, true),
            paymentMethod:
              q.kind === 'cash' ? 'cash_on_delivery' : { in: ['manual_pos', 'manual_transfer'] },
          },
          include: billPayments,
        });
        if (!order) throw new NotFoundException('Bill unavailable.');
        const entry =
          q.kind === 'cash'
            ? await tx.cashCollection.findFirst({
                where: {
                  requestId: q.requestId,
                  orderId: q.orderId,
                  collectorId: actor.id,
                  shiftId: q.shiftId,
                  amountMinor: q.amountMinor,
                  tenderedMinor: q.tenderedMinor,
                },
                select: { id: true },
              })
            : await tx.payment.findFirst({
                where: {
                  orderId: q.orderId,
                  provider: 'hotel_manual',
                  providerRef: [
                    'manual',
                    order.propertyId,
                    order.paymentMethod,
                    q.reference.toUpperCase(),
                  ].join(':'),
                  amountMinor: q.amountMinor,
                  currency: order.currency,
                  status: 'captured',
                },
                select: { id: true },
              });
        return {
          confirmed: Boolean(entry),
          id: entry?.id,
          number: order.number,
          currency: order.currency,
          dueMinor: dueOnBill(order),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  private async outlet(id: string, actor: StaffUserData) {
    const outlet = await this.db.outlet.findFirst({
      where: { id, ...assistedOutletScope(actor, true) },
      select: {
        id: true,
        propertyId: true,
        printRoutes: true,
        property: { select: { baseCurrency: true, timeZone: true } },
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
    @Query('period') period?: string,
  ) {
    const filter = z.string().optional().safeParse(rawNumber);
    if (!filter.success) throw new BadRequestException('Order number must be a single text value.');
    const searchNumber = filter.data?.substring(0, 80);
    if (cursor !== undefined && !z.string().uuid().safeParse(cursor).success)
      throw new BadRequestException('Enter a valid order cursor.');
    const outlet = await this.outlet(id, actor);
    await ensureDay(this.db, id, outlet.propertyId);
    const day = await this.db.businessDay.findFirst({
      where: { outletId: id, status: 'open' },
      select: { id: true, collectionMode: true, openedAt: true, businessDate: true },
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
    const window = await tillOrderWindow(this.db, actor, outlet.propertyId, id, period);
    const where: import('@prisma/client').Prisma.OrderWhereInput = {
      outletId: id,
      ...(period === 'last_shift'
        ? window && outlet.propertyId
          ? {
              AND: await creditWindow(
                this.db,
                outlet.propertyId,
                window.start,
                window.end,
                window.shiftId,
              ),
            }
          : { id: { in: [] } }
        : window && { placedAt: { gte: window.start, lt: window.end } }),
      trackCashCollection: true,
      isSynthetic: false,
      paymentMethod: 'cash_on_delivery',
      status: { in: payable },
      ...(legacy?.closedAt
        ? { OR: [{ deliveredAt: null }, { deliveredAt: { gt: legacy.closedAt } }] }
        : {}),
    };
    if (searchNumber)
      where.AND = [where.AND ?? {}, await orderSearch(this.db, searchNumber, [id], where)].flat();
    const orders = await this.db.order.findMany({
      where,
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: 41,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        ...billPayments,
        managerActions: discountLabelCredits,
        ...billLocation,
        items: { select: { menuItemSnapshot: true, status: true } },
      },
    });
    const [figures, split, modified] = await Promise.all([
      financials(this.db, orders),
      splitLabels(this.db, orders),
      modifiedOrders(
        this.db,
        outlet.propertyId,
        orders.map((order) => order.id),
      ),
    ]);
    return {
      day,
      today: clock(outlet.property.timeZone).date,
      propertyId: outlet.propertyId,
      shift,
      currency: outlet.property.baseCurrency,
      nextCursor: orders.length > 40 ? orders[39]!.id : null,
      orders: orders.slice(0, 40).map((order) => ({
        id: order.id,
        number: order.number,
        dailyNumber: order.dailyNumber,
        split: split.has(order.id),
        modified: modified.has(order.id),
        destination: billDestination(order),
        status: order.status,
        revision: order.financialRevision,
        diningCheckId: order.diningCheckId,
        breakfast: order.idempotencyKey?.startsWith('breakfast:') ?? false,
        totalMinor: order.totalMinor,
        ...chargeSummary(order),
        ...displayAmounts(figures.get(order.id)),
        ...orderDiscountLabels(order),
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
    const { row: result, created } = await this.db.$transaction((tx) =>
      this.collectWithin(tx, id, actor, input),
    );
    return this.drawer(outlet, result, created);
  }
  @Post('bulk-collect')
  async bulkCollect(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(cashBatch)) input: z.infer<typeof cashBatch>,
  ) {
    const outlet = await this.outlet(id, actor);
    const lines = reviewed(input.lines, input.totalMinor);
    if (input.singlePayer) {
      const payment = await this.db.$transaction(
        (tx) =>
          mergedPayment(tx, actor, id, input, lines, '', async (line) => {
            const result = await this.collectWithin(
              tx,
              id,
              actor,
              {
                orderId: line.orderId,
                amountMinor: line.amountMinor,
                tenderedMinor: line.amountMinor,
                shiftId: input.shiftId,
                requestId: line.requestId!,
              },
              { revision: line.revision, currency: input.currency, batchId: input.batchId },
            );
            if (!result.created) throw new ConflictException('Cash already recorded.');
            return result.row.id;
          }),
        { timeout: 20000 },
      );
      const drawer = payment.repeated
        ? null
        : await this.drawer(outlet, { id: payment.receipt.lines[0]!.allocation }, true);
      return {
        ...payment,
        drawerFailed: !!(drawer && 'drawerFailed' in drawer && drawer.drawerFailed),
      };
    }
    const paid = await this.db.$transaction(
      async (tx) => {
        await lockBatch(tx, lines, id);
        const rows = [];
        for (const line of lines) {
          rows.push(
            await this.collectWithin(
              tx,
              id,
              actor,
              {
                requestId: line.requestId,
                orderId: line.orderId,
                amountMinor: line.amountMinor,
                tenderedMinor: line.amountMinor,
                shiftId: input.shiftId,
              },
              { revision: line.revision, currency: input.currency, batchId: input.batchId },
            ),
          );
        }
        return rows;
      },
      { timeout: 20000 },
    );
    const created = paid.find((x) => x.created);
    const drawer = created ? await this.drawer(outlet, created.row, true) : null;
    return {
      batchId: input.batchId,
      collections: paid.map((x) => ({ orderId: x.row.orderId, id: x.row.id })),
      drawerFailed: !!(drawer && 'drawerFailed' in drawer && drawer.drawerFailed),
    };
  }
  async verifiedCash(
    tx: Prisma.TransactionClient,
    site: string,
    actor: StaffUserData,
    orderId: string,
    amountMinor: number,
    shiftId: string,
    requestId: string,
  ) {
    const { row, created } = await this.collectWithin(
      tx,
      site,
      actor,
      collectionSchema.parse({
        requestId,
        orderId,
        shiftId,
        amountMinor,
        tenderedMinor: amountMinor,
      }),
      undefined,
      true,
    );
    if (!created) throw new ConflictException('This collection has already been recorded.');
    return row.id;
  }
  private async collectWithin(
    tx: Prisma.TransactionClient,
    id: string,
    actor: StaffUserData,
    input: z.infer<typeof collectionSchema>,
    bulk?: { revision: number; currency: string; batchId: string },
    verifiedLate = false,
  ) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.orderId}))`;
    await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${input.orderId} AND "outletId"=${id} FOR UPDATE`;
    const shift = await tx.tillShift.findFirst({
      where: {
        id: input.shiftId,
        ...(!verifiedLate && { cashierId: actor.id }),
        businessDay: { outletId: id },
      },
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
        return { row: existing, created: false };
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
    if (!verifiedLate) await assertCollectionWindow(tx, order.id, actor);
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
      throw new ConflictException('Await the outstanding provider payment before collecting cash.');
    if (input.amountMinor > dueOnBill(order))
      throw new ConflictException('The bill balance changed. Refresh before collecting.');
    if (
      bulk &&
      (order.diningCheckId ||
        input.amountMinor !== dueOnBill(order) ||
        bulk.revision !== order.financialRevision ||
        bulk.currency !== order.currency)
    )
      throw new ConflictException('Refresh changed bills and settle shared checks separately.');
    const settings = await tx.property.findUniqueOrThrow({
      where: { id: order.propertyId },
      select: { checkoutMethods: true, collectionPolicy: true },
    });
    if (settings.collectionPolicy) {
      if (!available(settings, id, await staffSurface(tx, actor)).includes('cash_on_delivery'))
        throw new ForbiddenException('Cash is disabled for this channel.');
      await invalidateAllocation(tx, order.id);
    }
    const row = await tx.cashCollection.create({ data: { ...input, collectorId: actor.id } });
    await recordDistribution(
      tx,
      order.propertyId,
      order.id,
      row.id,
      row.amountMinor,
      await staffSurface(tx, actor),
      null,
    );
    if (bulk)
      await tx.auditLog.create({
        data: {
          propertyId: order.propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'cash.batch.collected',
          targetType: 'order',
          targetId: order.id,
          after: {
            batchId: bulk.batchId,
            collectionId: row.id,
            amountMinor: row.amountMinor,
            outletId: id,
          },
        },
      });
    return { row, created: true };
  }
  private async drawer<T extends { id: string }>(
    outlet: Awaited<ReturnType<TillController['outlet']>>,
    result: T,
    created: boolean,
  ) {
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
      await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${input.orderId} AND "outletId"=${id} FOR UPDATE`;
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
    return this.db.$transaction(
      async (tx) => {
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
        const closed = await tx.tillShift.update({
          where: { id: shiftId },
          data: { closedAt: new Date(), expectedMinor: expected, countedMinor: input.countedMinor },
        });
        await seal(
          tx,
          await tx.businessDay.findUniqueOrThrow({ where: { id: shift.businessDayId } }),
          closed,
        );
        return closed;
      },
      { timeout: 20000 },
    );
  }
}
