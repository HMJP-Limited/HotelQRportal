import { timedBill, orderClock } from '../finance/bill-balance.js';
import { creditWindow } from '../order/shift-credit.js';
import { mergedPayment, mergedReceipt } from './merged-payment.js';
import { financials, displayAmounts } from './order-financials.js';
import { cashierAccess } from '@hotelqr/contracts';
import { assertCollectionWindow, allowLateCollection } from './shift-balances.js';
import { manual as recordDistribution } from '../payment/distribution-ledger.js';
import { available, staffSurface } from '../payment/collections-policy.js';
import { invalidateAllocation } from '../payment/collections.service.js';
import { mayInspectChanges, modifiedOrders } from '../order/order-change-history.js';
import { discountLabelCredits, orderDiscountLabels } from '../order/discount-labels.js';
import { tillOrderWindow } from './order-shift.js';
import { allowed as splitAllowed, allocate, splitReview } from '../manager/settlement.js';
import { chargeSummary } from '../order/charge-report.js';
import { orderSearch } from '../order/order-search.js';
import { splitLabels } from '../order/split-labels.js';
import { bankRef, evidence, matchSlip } from '../manager/pos-operations.js';
import { batchInfo, dueLine, reviewed, lockBatch } from './bulk-collection.js';
import {
  correctionRoles,
  recordedChange,
  recordedMethod,
  manualReference,
  retiredReference,
} from './recorded-method.js';
import { breakfastAccess } from '../order/breakfast-access.js';
import { billLocation, billDestination } from './bill-balance.js';
import { terminalBridge, terminalSettlement } from '../integrations/hotel-bridge.js';
import { readRoutes } from '../printer/routes.js';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { CASHIER_ROLES } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { assertNoPendingCorrection, billPayments, dueOnBill } from './bill-balance.js';

const methods = ['manual_transfer', 'manual_pos'];
// Only untouched, explicitly tracked bills can be settled this way. Shared
// dining checks and earlier collections have separate reconciliation flows.
const unpaidCash = {
  paymentMethod: 'cash_on_delivery',
  trackCashCollection: true,
  diningCheckId: null,
  cashCollections: { none: {} },
  cashPayouts: { none: {} },
  payments: { none: {} },
  pmsPostings: { none: {} },
} satisfies Prisma.OrderWhereInput;
const counterMethod = z.enum(['manual_pos', 'manual_transfer', 'cash_on_delivery']);
const correction = z
  .object({
    from: counterMethod,
    to: counterMethod,
    revision: z.number().int().positive(),
    reason: z.string().trim().min(3).max(200),
  })
  .strict();

const confirmation = z
  .object({
    expectedMethod: z.enum(['manual_pos', 'manual_transfer']).optional(),
    tender: z.enum(['card', 'transfer', 'unknown']).optional(),
    amountMinor: z.number().int().positive().max(2147483647),
    reference: bankRef.or(z.literal('')).optional(),
    moniepoint: evidence.optional(),
  })
  .strict();

export const splitConfirmation = confirmation
  .omit({ moniepoint: true })
  .required({ expectedMethod: true })
  .extend({ review: splitReview })
  .strict();
const manualBatch = batchInfo
  .extend({
    singlePayer: manualReference.optional(),
    lines: z
      .array(
        dueLine
          .extend({
            expectedMethod: z.enum(['manual_pos', 'manual_transfer']),
            reference: manualReference.or(z.literal('')).optional(),
          })
          .strict(),
      )
      .min(2)
      .max(25),
  })
  .strict();
@Controller('api/v1/staff/outlets/:outletId/manual-payments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...CASHIER_ROLES)
export class ManualPaymentsController {
  constructor(private readonly db: PrismaClient) {}
  @Get()
  async list(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number?: string,
    @Query('view') view?: string,
    @Query('after') after?: string,
    @Query('settlement') settlement?: string,
    @Query('period') period?: string,
  ) {
    const mobile = view === 'mobile';
    const limit = mobile ? 100 : 50;
    const cursor = mobile && after ? z.string().uuid().safeParse(after) : undefined;
    if (cursor && !cursor.success) throw new BadRequestException('Invalid payment cursor');
    const settings =
      settlement === 'enabled'
        ? await this.db.outlet.findFirst({
            where: { ...assistedOutletScope(actor, true), id: outletId },
            select: { propertyId: true, property: { select: { checkoutMethods: true } } },
          })
        : null;
    const enabled = settings?.property.checkoutMethods ?? [];
    const alternatives = enabled.includes('cash_on_delivery')
      ? []
      : methods.filter((m) => enabled.includes(m));
    const partial = await this.db.$queryRaw<
      { id: string }[]
    >`select o.id from active_orders o join payments p on p."orderId"=o.id and p.status='captured' where o."outletId"=${outletId} and exists(select from split_receipts r where r.order_id=o.id) group by o.id,o."totalMinor" having sum(p."amountMinor"-coalesce(p."refundedAmountMinor",0))<o."totalMinor"`;
    const property =
      settings?.propertyId ??
      (period === 'shift' || period === 'last_shift'
        ? (
            await this.db.outlet.findFirst({
              where: { ...assistedOutletScope(actor, true), id: outletId },
              select: { propertyId: true },
            })
          )?.propertyId
        : undefined);
    const window = property && (await tillOrderWindow(this.db, actor, property, outletId, period));
    const where: Prisma.OrderWhereInput = {
      outletId,
      ...(period === 'last_shift'
        ? window && property
          ? { AND: await creditWindow(this.db, property, window.start, window.end, window.shiftId) }
          : { id: { in: [] } }
        : window && { placedAt: { gte: window.start, lt: window.end } }),
      outlet: assistedOutletScope(actor, true),
      isSynthetic: false,
      OR: [
        {
          paymentMethod: { in: methods },
          OR: [
            { payments: { none: { provider: 'hotel_manual', status: 'captured' } } },
            { id: { in: partial.map((r) => r.id) } },
          ],
        },
        ...(alternatives.length ? [unpaidCash] : []),
      ],
      status: { notIn: ['cancelled', 'voided', 'expired', 'refunded'] },
    };
    if (typeof number === 'string' && number.trim())
      where.AND = [where.AND ?? {}, await orderSearch(this.db, number, [outletId], where)].flat();
    const rows = await this.db.order.findMany({
      where,
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor?.success ? { cursor: { id: cursor.data }, skip: 1 } : {}),
      include: {
        ...timedBill,
        managerActions: discountLabelCredits,
        ...billLocation,
        items: { select: { menuItemSnapshot: true, status: true } },
      },
    });
    const [figures, split, modified] = await Promise.all([
      financials(this.db, rows),
      splitLabels(this.db, rows),
      rows[0]
        ? modifiedOrders(
            this.db,
            rows[0].propertyId,
            rows.map((row) => row.id),
          )
        : new Set<string>(),
    ]);
    const orders = rows
      .slice(0, limit)
      .map((order) => ({
        id: order.id,
        number: order.number,
        dailyNumber: order.dailyNumber,
        diningCheckId: order.diningCheckId,
        breakfast: order.idempotencyKey?.startsWith('breakfast:') ?? false,
        split: split.has(order.id),
        modified: modified.has(order.id),
        destination: billDestination(order),
        method: order.paymentMethod,
        revision: order.financialRevision,
        ...(order.paymentMethod === 'cash_on_delivery' ? { alternatives } : {}),
        placedAt: order.placedAt,
        ...orderClock(order),
        currency: order.currency,
        ...chargeSummary(order),
        ...displayAmounts(figures.get(order.id)),
        ...orderDiscountLabels(order),
        dueMinor: dueOnBill(order),
      }))
      .filter((order) => order.dueMinor > 0);
    if (!mobile) return orders;
    const nextCursor = rows.length > limit ? rows[limit - 1]!.id : null;
    // Count once on entry. Only adjusted bills require the full balance calculation.
    const total = after ? undefined : nextCursor ? await this.countDue(where) : orders.length;
    return { orders, nextCursor, total };
  }

  private async countDue(where: Prisma.OrderWhereInput) {
    const adjusted: Prisma.OrderWhereInput = {
      OR: [
        { cashCollections: { some: {} } },
        { cashPayouts: { some: {} } },
        { payments: { some: billPayments.payments.where } },
        { managerActions: { some: billPayments.managerActions.where } },
        { pmsPostings: { some: billPayments.pmsPostings.where } },
      ],
    };
    const [plain, changed] = await this.db.$transaction(
      [
        this.db.order.count({ where: { AND: [where, { totalMinor: { gt: 0 }, NOT: adjusted }] } }),
        this.db.order.findMany({
          where: { AND: [where, adjusted] },
          select: { ...billPayments, totalMinor: true, status: true },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return plain + changed.filter((order) => dueOnBill(order) > 0).length;
  }
  @Get('recorded-method')
  @Roles(...correctionRoles)
  recorded(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number: string,
  ) {
    return recordedMethod(this.db, outletId, actor, number);
  }

  @Post('recorded-method')
  @Roles(...correctionRoles)
  changeRecorded(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number: string,
    @Body(new ZodValidationPipe(recordedChange)) body: z.infer<typeof recordedChange>,
  ) {
    return recordedMethod(this.db, outletId, actor, number, body);
  }

  @Get('method')
  async paymentMethod(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number') number: string,
  ) {
    if (typeof number !== 'string' || !number || number.length > 80)
      throw new BadRequestException('Order number required.');
    const order = await this.db.order.findFirst({
      where: {
        number,
        outletId,
        outlet: assistedOutletScope(actor, true),
        isSynthetic: false,
        paymentMethod: { in: counterMethod.options },
      },
      include: {
        ...timedBill,
        managerActions: discountLabelCredits,
        ...billLocation,
        items: {
          where: { status: { notIn: ['cancelled', 'voided'] } },
          select: { quantity: true, menuItemSnapshot: true, linePriceMinor: true },
        },
        attribution: true,
        events: {
          where: { revision: 1, fromStatus: null, actorType: 'staff' },
          select: { actorId: true },
          take: 1,
        },
        property: { select: { checkoutMethods: true, timeZone: true } },
      },
    });
    if (!order) throw new NotFoundException('Order unavailable in this outlet.');
    const labels = orderDiscountLabels(order);
    const amounts = (await financials(this.db, [order])).get(order.id);
    const placed = order.attribution?.staffId ?? order.events[0]?.actorId;
    const by = placed
      ? await this.db.user.findUnique({ where: { id: placed }, select: { name: true } })
      : null;
    return {
      id: order.id,
      propertyId: order.propertyId,
      canViewChanges: mayInspectChanges(actor.roles, order.propertyId, outletId),
      modified: (await modifiedOrders(this.db, order.propertyId, [order.id])).has(order.id),
      number,
      dailyNumber: order.dailyNumber,
      ...(order.guestSessionId &&
      !order.diningCheckId &&
      !order.scheduledFor &&
      order.currency === 'NGN' &&
      ['placed', 'accepted', 'preparing'].includes(order.status) &&
      order.totalMinor > 0 &&
      dueOnBill(order) === order.totalMinor &&
      !actor.lockedStation &&
      actor.roles.some(
        (r) =>
          r.propertyId === order.propertyId &&
          ['manager', 'property_admin', 'group_admin'].includes(r.role) &&
          (!r.outletId || (r.outletId === outletId && r.role !== 'group_admin')),
      )
        ? { ownerConversionProperty: order.propertyId }
        : {}),
      split: (await splitLabels(this.db, [order])).has(order.id),
      destination: billDestination(order),
      ...labels,
      dueMinor: dueOnBill(order),
      currency: order.currency,
      method: order.paymentMethod,
      revision: order.financialRevision,
      details: {
        placedAt: order.placedAt,
        ...orderClock(order),
        zone: order.property.timeZone,
        by: by?.name ?? (placed ? 'Former staff' : 'Guest / system'),
        total: amounts?.netTotalMinor ?? order.totalMinor - labels.discountMinor,
        voidMinor: amounts?.voidMinor,
        originalTotalMinor: amounts?.originalTotalMinor,
        items: order.items.map((i) => ({
          quantity: i.quantity,
          amount: i.linePriceMinor,
          name: String((i.menuItemSnapshot as { name?: string })?.name ?? 'Item'),
        })),
      },
      enabled: order.property.checkoutMethods.filter((m) => counterMethod.safeParse(m).success),
    };
  }

  @Post(':id/method')
  async correctMethod(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(correction)) body: z.infer<typeof correction>,
  ) {
    if (body.from === body.to || actor.lockedStation)
      throw new BadRequestException('Choose a different payment method at a cashier station.');
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: {
          id,
          outletId,
          isSynthetic: false,
          outlet: { ...assistedOutletScope(actor, true), status: 'active' },
        },
        include: {
          property: {
            select: {
              collectionPolicy: true,
              checkoutMethods: true,
              posCollection: true,
              transferAccount: true,
            },
          },
          _count: {
            select: {
              payments: true,
              cashCollections: true,
              cashMovements: true,
              cashPayouts: true,
              managerActions: { where: { status: { not: 'superseded' } } },
              pmsPostings: true,
              firsRecords: true,
              deliveryExceptions: true,
              loyaltyEntries: true,
            },
          },
        },
      });
      if (!order) throw new NotFoundException('Order unavailable in this outlet.');
      if (order.paymentMethod !== body.from || order.financialRevision !== body.revision)
        throw new ConflictException('This order changed. Refresh and check the method again.');
      if (!available(order.property, outletId, await staffSurface(tx, actor)).includes(body.to))
        throw new ConflictException('This method is disabled in payment settings.');
      if (
        !order.trackCashCollection ||
        order.diningCheckId ||
        !order.totalMinor ||
        ![
          'placed',
          'accepted',
          'preparing',
          'ready',
          'out_for_delivery',
          'delivered',
          'completed',
        ].includes(order.status) ||
        Object.values(order._count).some(Boolean)
      )
        throw new ConflictException(
          'Only fully unpaid individual orders without payment activity or adjustments can change method.',
        );
      if (
        await tx.businessDay.findFirst({
          where: {
            outletId,
            status: { not: 'open' },
            openedAt: { lte: order.placedAt },
            closedAt: { gte: order.placedAt },
          },
          select: { id: true },
        })
      )
        throw new ConflictException('This business day is closed. Contact Finance.');
      const request = await tx.auditLog.findFirst({
        where: {
          propertyId: order.propertyId,
          targetType: 'order',
          targetId: id,
          action: 'pos.amount.requested',
        },
        orderBy: { createdAt: 'desc' },
        select: { after: true },
      });
      if (request) {
        const key = (request.after as { key?: string } | null)?.key;
        if (
          !key ||
          !(await tx.auditLog.findFirst({
            where: {
              propertyId: order.propertyId,
              targetType: 'order',
              targetId: id,
              action: 'pos.terminal.final',
              after: { path: ['key'], equals: key },
            },
          }))
        )
          throw new ConflictException(
            'Reconcile the outstanding terminal request before changing method.',
          );
      }
      await tx.order.update({
        where: { id },
        data: {
          paymentMethod: body.to,
          financialRevision: { increment: 1 },
          posCollection: body.to === 'manual_pos' ? order.property.posCollection : null,
          transferAccount:
            body.to === 'manual_transfer' && order.property.transferAccount
              ? (order.property.transferAccount as Prisma.InputJsonValue)
              : Prisma.DbNull,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: order.propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'order.payment_method.corrected',
          reason: body.reason,
          targetType: 'order',
          targetId: id,
          before: { method: body.from, revision: body.revision },
          after: { outletId, method: body.to, revision: body.revision + 1, reason: body.reason },
        },
      });
      return { id, method: body.to };
    });
  }

  // A review closes only the cashier's local reminder. Never change the ledger or request a new debit.
  @Post('review-closed')
  @Roles('manager', 'property_admin', 'group_admin')
  async reviewClosed(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(
      new ZodValidationPipe(
        z
          .object({
            number: z.string().trim().min(1).max(100),
            evidence: z.string().trim().min(6).max(160),
          })
          .strict(),
      ),
    )
    body: { number: string; evidence: string },
  ) {
    const order = await this.db.order.findFirst({
      where: {
        outletId,
        number: body.number,
        isSynthetic: false,
        paymentMethod: 'manual_pos',
        status: { in: ['expired', 'cancelled', 'voided'] },
        outlet: {
          OR: actor.roles
            .filter((r) => ['manager', 'property_admin', 'group_admin'].includes(r.role))
            .map((r) => ({ propertyId: r.propertyId, ...(r.outletId ? { id: r.outletId } : {}) })),
        },
        payments: { none: { status: 'captured' } },
      },
      select: { id: true, propertyId: true },
    });
    if (!order) throw new NotFoundException('No eligible closed POS order in this outlet.');
    await this.db.auditLog.create({
      data: {
        propertyId: order.propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action: 'pos.closed.reviewed',
        targetType: 'order',
        targetId: order.id,
        after: { outletId, evidence: body.evidence },
      },
    });
    return { reviewed: true };
  }
  @Get(':id/recovery')
  async recover(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const bill = await this.db.order.findFirst({
      where: {
        id,
        outletId,
        outlet: assistedOutletScope(actor, true),
        isSynthetic: false,
        paymentMethod: 'manual_pos',
      },
      include: { ...billPayments, outlet: true, attribution: true },
    });
    if (!bill) throw new NotFoundException();
    const dueMinor = dueOnBill(bill);
    const closed = ['expired', 'cancelled', 'voided'].includes(bill.status);
    const settled =
      !closed &&
      !dueMinor &&
      !!(await this.db.payment.findFirst({
        where: { orderId: id, status: 'captured', provider: 'hotel_manual' },
        select: { id: true },
      }));
    const routes = readRoutes(bill.outlet.printRoutes);
    return {
      number: bill.number,
      dueMinor,
      currency: bill.currency,
      settled,
      closed,
      reviewed:
        closed &&
        !!(await this.db.auditLog.findFirst({
          where: {
            propertyId: bill.propertyId,
            targetId: id,
            action: 'pos.closed.reviewed',
            after: { path: ['outletId'], equals: outletId },
          },
          select: { id: true },
        })),
      canVerify: !!(
        !closed &&
        dueMinor &&
        routes.enabled &&
        routes.terminal &&
        terminalBridge(bill.propertyId, outletId, routes.terminal)
      ),
    };
  }
  @Post(':id/terminal-status')
  async status(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const order = await this.db.order.findFirst({
      where: {
        id,
        outletId,
        outlet: assistedOutletScope(actor, true),
        isSynthetic: false,
        paymentMethod: 'manual_pos',
      },
      include: { ...billPayments, outlet: true, attribution: true },
    });
    if (!order) throw new NotFoundException();
    const routes = readRoutes(order.outlet.printRoutes);
    const target = routes.terminal;
    const bridge = routes.enabled && target && terminalBridge(order.propertyId, outletId, target);
    if (!bridge) throw new ConflictException('Terminal verification unavailable.');
    const amountMinor = dueOnBill(order);
    const key = ['terminal', id, order.financialRevision, amountMinor].join(':');
    if (
      amountMinor <= 0 ||
      !(await this.db.auditLog.findFirst({
        where: {
          propertyId: order.propertyId,
          action: 'pos.amount.requested',
          targetId: id,
          AND: [
            { after: { path: ['key'], equals: key } },
            { after: { path: ['target'], equals: target } },
          ],
        },
      }))
    )
      throw new ConflictException('No matching terminal request for this balance.');
    const reference = await terminalSettlement(bridge, {
      orderId: id,
      currency: order.currency,
      amountMinor,
      reference: key,
    });
    if (!reference) return { pending: true };
    if (typeof reference !== 'string') {
      // Invalidate only the exact attempt that the provider declared final.
      return this.db.$transaction(async (tx) => {
        const result = await tx.order.updateMany({
          where: {
            id,
            outletId,
            financialRevision: order.financialRevision,
            status: order.status,
            payments: { none: { status: 'captured' } },
          },
          data: { financialRevision: { increment: 1 } },
        });
        if (!result.count)
          throw new ConflictException('Balance changed. Check the original order.');
        await tx.auditLog.create({
          data: {
            actorType: 'staff',
            actorId: actor.id,
            propertyId: order.propertyId,
            targetType: 'order',
            targetId: id,
            action: 'pos.terminal.final',
            after: { key, status: reference.final },
          },
        });
        return { final: reference.final };
      });
    }
    return this.record(
      outletId,
      id,
      actor,
      { amountMinor, reference },
      { revision: order.financialRevision, currency: order.currency, target: bridge.target },
    );
  }
  @Post(':id/split-confirm')
  @Roles()
  splitConfirm(
    @Param('outletId', ParseUUIDPipe) collector: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(splitConfirmation)) input: z.infer<typeof splitConfirmation>,
  ) {
    return this.db.$transaction(async (tx) => {
      const source = await tx.order.findFirst({
        where: {
          id,
          propertyId: {
            in: actor.roles
              .filter((r) => splitAllowed(actor, r.propertyId, collector, 'collect'))
              .map((r) => r.propertyId),
          },
        },
        select: { outletId: true },
      });
      if (!source) throw new ForbiddenException();
      return this.recordWithin(tx, source.outletId, id, actor, input, undefined, false, undefined, {
        collector,
        review: input.review,
      });
    });
  }
  @Post(':id/confirm')
  confirm(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(confirmation)) body: z.infer<typeof confirmation>,
  ) {
    return this.record(outletId, id, actor, body);
  }
  // Privilege to settle a breakfast delivery never confers access to the rest of the till.
  @Post(':id/breakfast-confirm')
  @Roles()
  confirmBreakfast(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(confirmation.required({ expectedMethod: true })))
    body: z.infer<typeof confirmation>,
  ) {
    return this.record(outletId, id, actor, body, undefined, true);
  }

  @Get('merged-receipt')
  @Header('Cache-Control', 'no-store')
  async receipt(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('number', new ZodValidationPipe(z.string().trim().min(1).max(100))) number: string,
  ) {
    return this.db.$transaction((tx) => mergedReceipt(tx, actor, outletId, number));
  }
  @Post('bulk-confirm')
  async bulkConfirm(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(manualBatch)) input: z.infer<typeof manualBatch>,
  ) {
    return this.recordBatch(outletId, actor, input, false);
  }

  @Post('bulk-breakfast-confirm')
  @Roles()
  bulkBreakfast(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(manualBatch)) input: z.infer<typeof manualBatch>,
  ) {
    return this.recordBatch(outletId, actor, input, true);
  }

  private recordBatch(
    outletId: string,
    actor: StaffUserData,
    input: z.infer<typeof manualBatch>,
    breakfastOnly: boolean,
  ) {
    if (actor.lockedStation) throw new ForbiddenException();
    const lines = reviewed(input.lines, input.totalMinor);
    if (
      !breakfastOnly &&
      !actor.roles.some((r) => cashierAccess(r) && (!r.outletId || r.outletId === outletId))
    )
      throw new ForbiddenException();
    return this.db.$transaction(
      async (tx) => {
        if (input.singlePayer) {
          if (breakfastOnly || lines.some((l) => l.reference))
            throw new BadRequestException('Use one payment reference for a merged check.');
          const reference = input.singlePayer.toUpperCase();
          return mergedPayment(
            tx,
            actor,
            outletId,
            input,
            lines,
            reference,
            async (line, site, index) => {
              const result = await this.recordWithin(
                tx,
                site,
                line.orderId,
                actor,
                {
                  amountMinor: line.amountMinor,
                  reference,
                  expectedMethod: lines[0]!.expectedMethod,
                },
                undefined,
                false,
                {
                  batchId: input.batchId,
                  currency: input.currency,
                  revision: line.revision,
                  allocation: index,
                },
              );
              return result.paymentId;
            },
          );
        }
        await lockBatch(tx, lines, outletId);
        const payments = [];
        for (const line of lines) {
          const result = await this.recordWithin(
            tx,
            outletId,
            line.orderId,
            actor,
            line,
            undefined,
            breakfastOnly,
            { batchId: input.batchId, currency: input.currency, revision: line.revision },
          );
          payments.push({ orderId: line.orderId, ...result });
        }
        return { batchId: input.batchId, payments };
      },
      { timeout: 20000 },
    );
  }
  private record(
    outletId: string,
    id: string,
    actor: StaffUserData,
    body: z.infer<typeof confirmation>,
    terminal?: { revision: number; currency: string; target: string },
    breakfastOnly = false,
  ) {
    return this.db.$transaction((tx) =>
      this.recordWithin(tx, outletId, id, actor, body, terminal, breakfastOnly),
    );
  }
  async settleNewBreakfast(
    tx: Prisma.TransactionClient,
    outlet: string,
    id: string,
    actor: StaffUserData,
    input: unknown,
  ) {
    return this.recordWithin(
      tx,
      outlet,
      id,
      actor,
      confirmation.required({ expectedMethod: true }).parse(input),
      undefined,
      true,
    );
  }
  // Only called inside the verified, scoped, serializable shift settlement.
  verifiedPayment(
    tx: Prisma.TransactionClient,
    site: string,
    id: string,
    a: StaffUserData,
    input: unknown,
  ) {
    return this.recordWithin(
      tx,
      site,
      id,
      a,
      confirmation.parse(input),
      undefined,
      false,
      undefined,
      undefined,
      true,
    );
  }
  private async recordWithin(
    tx: Prisma.TransactionClient,
    outletId: string,
    id: string,
    actor: StaffUserData,
    body: z.infer<typeof confirmation>,
    terminal?: { revision: number; currency: string; target: string },
    breakfastOnly = false,
    bulk?: { batchId: string; revision: number; currency: string; allocation?: number },
    split?: { collector: string; review: z.infer<typeof splitReview> },
    verifiedLate = false,
  ) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    await tx.$queryRaw`SELECT id FROM active_orders WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: {
        id,
        outletId,
        outlet:
          split || verifiedLate
            ? { propertyId: { in: actor.roles.map((r) => r.propertyId) } }
            : breakfastOnly
              ? { propertyId: { in: actor.roles.map((r) => r.propertyId) }, type: 'in_room_dining' }
              : assistedOutletScope(actor, true),
        isSynthetic: false,
        paymentMethod: { in: methods },
      },
      include: { ...billPayments, outlet: true, attribution: true },
    });
    if (!order) throw new NotFoundException('Manual payment order unavailable.');
    const allocation = split
      ? await allocate(
          tx,
          order.propertyId,
          id,
          actor,
          split.collector,
          body.amountMinor,
          split.review,
        )
      : undefined;
    if (split && !body.reference && split.review.mode !== 'full')
      throw new ConflictException('Enter the verified transaction reference for a part payment.');
    if (breakfastOnly || order.idempotencyKey?.startsWith('breakfast:')) {
      if (actor.lockedStation || !order.idempotencyKey?.startsWith('breakfast:'))
        throw new ForbiddenException();
      const linked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT "orderId" as id FROM breakfast_actions WHERE "orderId"=${id} AND "propertyId"=${order.propertyId}`;
      const { rights, roomOutlet, settings } = await breakfastAccess(
        tx,
        order.propertyId,
        actor.id,
        actor.roles,
      );
      if (
        settings.independentPayment &&
        (order.createdByStaff === actor.id || order.attribution?.staffId === actor.id)
      )
        throw new ForbiddenException('A different employee must verify this delivery payment.');
      if (
        (
          (await tx.$queryRaw`SELECT id FROM active_owner_orders WHERE order_id=${id} AND state='requested'`) as {
            id: string;
          }[]
        ).length
      )
        throw new ConflictException(
          'Resolve the executive breakfast request before taking payment.',
        );
      if (!linked.length || (!rights.payment && !verifiedLate) || roomOutlet?.id !== outletId)
        throw new ForbiddenException('Breakfast payment access required.');
    }
    if (
      terminal &&
      (order.financialRevision !== terminal.revision ||
        order.paymentMethod !== 'manual_pos' ||
        order.currency !== terminal.currency ||
        readRoutes(order.outlet.printRoutes).terminal !== terminal.target)
    )
      throw new ConflictException('Reconcile this payment against the updated bill.');
    if (
      bulk &&
      (order.currency !== bulk.currency ||
        order.financialRevision !== bulk.revision ||
        order.diningCheckId)
    )
      throw new ConflictException('Review changed or shared bills separately.');
    const reference =
      body.reference?.trim().toUpperCase() ||
      ('HQR-' + id + '-' + order.financialRevision).toUpperCase();
    if (body.expectedMethod && body.expectedMethod !== order.paymentMethod)
      throw new ConflictException('Payment method changed. Refresh the order before collecting.');
    const method = order.paymentMethod;
    if (
      body.moniepoint &&
      (!body.reference ||
        method !== 'manual_pos' ||
        breakfastOnly ||
        terminal ||
        bulk ||
        order.currency !== 'NGN')
    )
      throw new ConflictException('Select a POS bill and enter the verified reference.');
    // Anchor the bank reference on the first allocation to enforce normal duplicate protection.
    // Other allocations share the external reference but have distinct internal keys.
    const key = bulk?.allocation
      ? 'allocation:' + bulk.batchId + ':' + id
      : ['manual', order.propertyId, method, reference].join(':');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},1))`;
    const prior = await tx.payment.findUnique({ where: { providerRef: key } });
    if (prior) {
      if (bulk?.allocation !== undefined)
        throw new ConflictException('This payment reference was already used.');
      if (split || verifiedLate)
        throw new ConflictException('Reference already recorded. Refresh before collecting.');
      if (
        bulk &&
        !(await tx.auditLog.findFirst({
          where: {
            propertyId: order.propertyId,
            actorId: actor.id,
            action: 'manual.payment.confirmed',
            targetType: 'order',
            targetId: id,
            after: { path: ['batchId'], equals: bulk.batchId },
          },
        }))
      )
        throw new ConflictException(
          'A bill was already paid. Refresh and review the remaining orders.',
        );
      if (
        prior.orderId === id &&
        prior.status === 'captured' &&
        prior.amountMinor === body.amountMinor
      )
        return { paymentId: prior.id };
      throw new ConflictException(
        'This payment reference was already recorded. Check the original receipt.',
      );
    }
    if (await retiredReference(tx, order.propertyId, key))
      throw new ConflictException('Reference already used on a corrected or deleted order.');
    const lateOverride =
      !verifiedLate && !terminal && (await assertCollectionWindow(tx, id, actor));
    if (split || bulk || !body.reference || verifiedLate) {
      if (
        await tx.payment.count({
          where: {
            orderId: id,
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
        throw new ConflictException('Resolve outstanding provider payments first.');
      if (
        !verifiedLate &&
        !lateOverride &&
        (await tx.businessDay.findFirst({
          where: {
            outletId,
            status: { not: 'open' },
            openedAt: { lte: order.placedAt },
            closedAt: { gte: order.placedAt },
          },
          select: { id: true },
        })) &&
        !(await allowLateCollection(tx, actor, order.propertyId, id, 'closed_day'))
      )
        throw new ConflictException('This business day is closed. Contact Finance.');
      const request = await tx.auditLog.findFirst({
        where: {
          propertyId: order.propertyId,
          targetType: 'order',
          targetId: id,
          action: 'pos.amount.requested',
        },
        orderBy: { createdAt: 'desc' },
        select: { after: true },
      });
      if (request) {
        const key = (request.after as { key?: string } | null)?.key;
        if (
          !key ||
          !(await tx.auditLog.findFirst({
            where: {
              propertyId: order.propertyId,
              targetType: 'order',
              targetId: id,
              action: 'pos.terminal.final',
              after: { path: ['key'], equals: key },
            },
          }))
        )
          throw new ConflictException(
            'Reconcile the outstanding terminal request before changing method.',
          );
      }
    }
    await assertNoPendingCorrection(tx, id);
    if (!split && dueOnBill(order) !== body.amountMinor)
      throw new ConflictException('The balance has changed. Check the receipt and amount again.');
    const policy = await tx.property.findUniqueOrThrow({
      where: { id: order.propertyId },
      select: { collectionPolicy: true, checkoutMethods: true },
    });
    if (
      policy.collectionPolicy &&
      !available(policy, outletId, await staffSurface(tx, actor)).includes(method)
    )
      throw new ForbiddenException('Disabled on this channel');
    if (policy.collectionPolicy) await invalidateAllocation(tx, id);
    const paid = await tx.payment.create({
      data: {
        orderId: id,
        provider: 'hotel_manual',
        method,
        providerRef: key,
        providerTransactionId: reference,
        idempotencyKey: key,
        status: 'captured',
        amountMinor: body.amountMinor,
        currency: order.currency,
        paidAt: new Date(),
        capturedAt: new Date(),
      },
    });
    await recordDistribution(
      tx,
      order.propertyId,
      id,
      paid.id,
      paid.amountMinor,
      await staffSurface(tx, actor),
      paid.id,
    );
    if (split)
      await tx.$executeRaw`insert into split_receipts(payment_id,order_id,collector,staff_id,target,allocations) values(${paid.id},${id},${split.collector},${actor.id},${split.review.mode === 'portion' ? split.review.sale : null},${JSON.stringify(allocation)}::jsonb)`;
    if (body.moniepoint)
      await matchSlip(
        tx,
        order.propertyId,
        outletId,
        actor.id,
        paid.id,
        order.number,
        body.amountMinor,
        reference,
        body.moniepoint,
      );
    await tx.auditLog.create({
      data: {
        propertyId: order.propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action: 'manual.payment.confirmed',
        targetType: 'order',
        targetId: id,
        after: {
          ...(split ? { collector: split.collector, mode: split.review.mode, allocation } : {}),
          ...(bulk
            ? {
                batchId: bulk.batchId,
                ...(bulk.allocation !== undefined ? { singlePayer: true } : {}),
              }
            : {}),
          ...(!body.reference ? { generatedReference: true } : {}),
          ...(terminal ? { verifiedBy: 'terminal', target: terminal.target } : {}),
          paymentId: paid.id,
          tender: body.tender ?? 'unknown',
          outletId,
          method,
          amountMinor: body.amountMinor,
          currency: order.currency,
          reference,
        },
      },
    });
    return { paymentId: paid.id };
  }
}
