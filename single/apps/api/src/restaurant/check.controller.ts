import { available, staffSurface } from '../payment/collections-policy.js';
import { ScopedTask } from '../staff/tasks.js';
import { chargeSummary } from '../order/charge-report.js';
import { issuePdf } from '../printer/snapshot.js';
import { outletRules, profiles, profile, recordDocument, copies } from '../printer/profiles.js';
import { letterhead } from '../printer/sheet.js';
import { combined } from '../printer/bill.js';
import { Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { appliedRate } from '../order/document-data.js';
import { vatLabel } from '../order/receipt-pdf.js';
import { assertNoPendingCorrection } from '../finance/bill-balance.js';
import { PaymentService } from '../payment/payment.service.js';
import { RoomChargeService } from '../pms/room-charge.service.js';
import { AssistedPaymentPolicy } from '../order/assisted-payment-policy.js';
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
import { CASHIER_ROLES, ASSISTED_ORDER_ROLES } from '@hotelqr/contracts';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import {
  billNetDue,
  billPayments,
  timedBill,
  orderClock,
  dueOnBill,
} from '../finance/bill-balance.js';

const openSchema = z.object({ tableId: z.string().uuid(), requestId: z.string().uuid() }).strict();
const part = z.discriminatedUnion('method', [
  z
    .object({
      method: z.enum(['card', 'bank_transfer']),
      email: z.string().email().max(254),
      amountMinor: z.number().int().positive().max(100000000),
      requestId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      method: z.literal('room'),
      roomId: z.string().uuid(),
      guestName: z.string().trim().min(2).max(200),
      amountMinor: z.number().int().positive().max(100000000),
      requestId: z.string().uuid(),
    })
    .strict(),
]);
@Controller('api/v1/staff/outlets/:outletId/checks')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ASSISTED_ORDER_ROLES)
export class CheckController {
  constructor(
    private readonly db: PrismaClient,
    private readonly payments: PaymentService,
    private readonly policy: AssistedPaymentPolicy,
    private readonly rooms: RoomChargeService,
  ) {}
  private async scope(id: string, actor: StaffUserData, cashierOnly = false) {
    if (
      !(await this.db.outlet.findFirst({
        where: { id, ...assistedOutletScope(actor, cashierOnly) },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Outlet unavailable');
  }
  @Get()
  @ScopedTask('waiter', 'tables.manage')
  async list(@Param('outletId', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    await this.scope(id, actor);
    const checks = await this.db.diningCheck.findMany({
      where: { outletId: id, closedAt: null },
      orderBy: { openedAt: 'asc' },
      include: {
        outlet: {
          select: { nameI18n: true, property: { select: { name: true, taxConfig: true } } },
        },
        orders: {
          where: {
            retiredBatchId: null,
            isSynthetic: false,
            status: { notIn: ['cancelled', 'voided', 'expired', 'cart_pending'] },
          },
          orderBy: { placedAt: 'asc' },
          include: {
            ...timedBill,
            items: {
              select: {
                id: true,
                quantity: true,
                menuItemSnapshot: true,
                linePriceMinor: true,
                unitPriceMinor: true,
              },
            },
          },
        },
      },
    });
    return checks.map((c) => ({
      id: c.id,
      tableId: c.tableId,
      openedAt: c.openedAt,
      hotel: c.outlet.property.name,
      outlet:
        (c.outlet.nameI18n as { en?: string }).en ??
        Object.values(c.outlet.nameI18n as Record<string, string>)[0],
      rounds: c.orders.map((o) => ({
        id: o.id,
        number: o.number,
        placedAt: o.placedAt,
        ...orderClock(o),
        dailyNumber: o.dailyNumber,
        currency: o.currency,
        status: o.status,
        paymentMethod: o.paymentMethod,
        totalMinor: Math.max(
          0,
          o.totalMinor - o.managerActions.reduce((n, a) => n + a.amountMinor, 0),
        ),
        vat: vatLabel(
          appliedRate(o, Number((c.outlet.property.taxConfig as { vatRate?: number })?.vatRate)),
        ),
        ...chargeSummary(o),
        tipMinor: o.tipMinor,
        creditMinor: o.managerActions.reduce((n, a) => n + a.amountMinor, 0),
        dueMinor: dueOnBill(o),
        lines: o.items.map((i) => ({
          id: i.id,
          quantity: i.quantity,
          name: String((i.menuItemSnapshot as { name?: string })?.name ?? 'Item'),
          amountMinor: i.linePriceMinor,
          unitMinor: i.unitPriceMinor,
          modifiers: Array.isArray(
            (i.menuItemSnapshot as { modifierDescriptions?: unknown })?.modifierDescriptions,
          )
            ? (
                i.menuItemSnapshot as { modifierDescriptions: unknown[] }
              ).modifierDescriptions.filter((m) => typeof m === 'string' && m.trim())
            : [],
        })),
      })),
    }));
  }
  @Get(':id/print.pdf')
  @ScopedTask('waiter', 'tables.manage')
  async printBill(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
  ) {
    const c = (await this.list(outletId, actor)).find((r) => r.id === id);
    if (!c?.rounds.length) throw new NotFoundException('No open rounds for this table');
    if (new Set(c.rounds.map((r) => r.currency)).size !== 1)
      throw new ConflictException('Print each currency separately');
    const t = await this.db.table.findFirstOrThrow({
      where: { id: c.tableId, outletId },
      include: { outlet: true },
    });
    const propertyId = t.outlet.propertyId;
    const settings = await profiles(this.db, propertyId),
      style = profile(settings, 'combined'),
      head = await letterhead(this.db, propertyId);
    const bytes = await combined(
      head,
      style,
      c.outlet + ' (Table ' + t.label.replace(/^table\s+/i, '') + ')',
      c.openedAt,
      c.rounds,
      actor.name,
    );
    const issued = await issuePdf(
      reply,
      bytes,
      this.db,
      actor.id,
      propertyId,
      outletId,
      'combined',
      id,
      c.rounds,
    );
    const repeat = issued !== bytes;
    const quantity =
      outletRules(settings, outletId).find(
        (r) => r.kind === 'combined' && r.event === (repeat ? 'reprint' : 'manual'),
      )?.copies ?? style.copies;
    if (!quantity)
      throw new ConflictException('Printing is disabled for this document at this outlet.');
    await recordDocument(
      this.db,
      propertyId,
      actor.id,
      'combined',
      c.rounds[0]!.number,
      issued !== bytes,
    );
    return reply
      .header('Cache-Control', 'private, no-store')
      .header(
        'Content-Disposition',
        'inline; filename="combined-' + (style.paper ?? head.paper) + '.pdf"',
      )
      .header('X-Order-Copy', repeat ? '1' : '0')
      .header('X-Order-Copies', String(quantity))
      .type('application/pdf')
      .send(Buffer.from(await copies(issued, quantity)));
  }
  @Post()
  @ScopedTask('waiter', 'tables.manage')
  async open(
    @Param('outletId', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(openSchema)) input: z.infer<typeof openSchema>,
  ) {
    await this.scope(id, actor);
    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM tables WHERE id=${input.tableId} AND "outletId"=${id} FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Table unavailable');
      const existing = await tx.diningCheck.findUnique({ where: { id: input.requestId } });
      if (existing?.tableId === input.tableId && existing.openedBy === actor.id) return existing;
      if (
        existing ||
        (await tx.diningCheck.findFirst({ where: { tableId: input.tableId, closedAt: null } }))
      )
        throw new ConflictException('Table already has an open check.');
      if (
        await tx.businessDay.count({
          where: { outletId: id, status: 'open', collectionMode: 'legacy' },
        })
      )
        throw new ConflictException(
          'Close the existing legacy business day before opening a table check.',
        );
      return tx.diningCheck.create({
        data: { id: input.requestId, tableId: input.tableId, outletId: id, openedBy: actor.id },
      });
    });
  }
  @Post(':id/rounds/:orderId/pay')
  @Roles(...CASHIER_ROLES)
  async pay(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(part)) input: z.infer<typeof part>,
  ) {
    await this.scope(outletId, actor, true);
    const order = await this.db.order.findFirst({
      where: {
        id: orderId,
        outletId,
        diningCheckId: id,
        diningCheck: { closedAt: null },
        isSynthetic: false,
        trackCashCollection: true,
        paymentMethod: 'cash_on_delivery',
        status: { notIn: ['cancelled', 'voided', 'expired'] },
      },
    });
    if (!order?.guestSessionId) throw new NotFoundException('Open round unavailable.');
    const settings = await this.db.property.findUniqueOrThrow({
      where: { id: order.propertyId },
      select: { checkoutMethods: true, collectionPolicy: true },
    });
    if (
      !available(settings, outletId, await staffSurface(this.db, actor)).includes(
        input.method === 'room' ? 'room_charge' : 'card',
      )
    )
      throw new ConflictException('This payment method is disabled.');
    const policy = await this.policy.forProperty(this.db, order.propertyId);
    if (input.method !== 'room') {
      if (!policy.card || (input.method === 'bank_transfer' && policy.provider === 'stripe'))
        throw new ConflictException('Payment method unavailable.');
      const result = await this.payments.createIntent(
        { orderId, email: input.email, channels: [input.method], amountMinor: input.amountMinor },
        order.guestSessionId,
        'check-' + input.requestId,
        'open_check',
      );
      if (new URL(result.checkoutUrl).protocol !== 'https:')
        throw new ConflictException('Invalid provider checkout link.');
      return { checkoutUrl: result.checkoutUrl };
    }
    const integration = await this.db.propertyIntegrationConfig.findUnique({
      where: { propertyId: order.propertyId },
      select: { pmsProvider: true },
    });
    if (integration && integration.pmsProvider !== 'local_ledger')
      throw new ConflictException(
        'Split folio transfers require the local ledger. Use a verified room order instead.',
      );
    if (!policy.roomCharge) throw new ConflictException('Room charging is unavailable.');
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orderId}))`;
      await tx.$queryRaw`SELECT id FROM rooms WHERE id=${input.roomId} AND "propertyId"=${order.propertyId} FOR UPDATE`;
      const room = await tx.room.findFirst({
        where: { id: input.roomId, propertyId: order.propertyId },
      });
      if (!room) throw new NotFoundException('Room unavailable');
      const stay = await this.rooms.matchOccupant(tx, room.id, input.guestName);
      const key = 'check-folio:' + input.requestId;
      const prior = await tx.pmsPosting.findUnique({ where: { idempotencyKey: key } });
      const metadata = { actor: actor.id, stay: stay.id };
      if (prior) {
        if (
          prior.orderId === orderId &&
          prior.amountMinor === input.amountMinor &&
          (prior.vendorRawResponse as { actor?: string })?.actor === actor.id &&
          (prior.vendorRawResponse as { stay?: string })?.stay === stay.id
        )
          return { posted: true };
        throw new ConflictException('Posting reference already used.');
      }
      await assertNoPendingCorrection(tx, orderId);
      const bill = await tx.order.findFirst({
        where: { id: orderId, diningCheck: { id, closedAt: null } },
        include: billPayments,
      });
      if (
        !bill ||
        (bill.roomStayId && bill.roomStayId !== stay.id) ||
        input.amountMinor > dueOnBill(bill)
      )
        throw new ConflictException('Folio or bill balance changed.');
      if (
        await tx.payment.count({
          where: {
            orderId,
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
        throw new ConflictException('Await the pending provider transaction.');
      await tx.pmsPosting.create({
        data: {
          orderId,
          pmsVendor: 'local_ledger',
          pmsFolioRef: stay.folioRef,
          amountMinor: input.amountMinor,
          status: 'posted',
          attempts: 1,
          idempotencyKey: key,
          vendorRawResponse: metadata,
        },
      });
      await tx.order.update({ where: { id: orderId }, data: { roomStayId: stay.id } });
      await tx.auditLog.create({
        data: {
          actorType: 'staff',
          actorId: actor.id,
          propertyId: order.propertyId,
          targetType: 'order',
          targetId: orderId,
          action: 'check.folio_posted',
          after: { amountMinor: input.amountMinor, stayId: stay.id },
        },
      });
      return { posted: true };
    });
  }
  @Post(':id/close')
  @ScopedTask('waiter', 'tables.manage')
  async close(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    await this.scope(outletId, actor);
    return this.db.$transaction(async (tx) => {
      const check = await tx.diningCheck.findFirst({ where: { id, outletId } });
      if (!check) throw new NotFoundException('Check unavailable');
      await tx.$queryRaw`SELECT id FROM tables WHERE id=${check.tableId} FOR UPDATE`;
      const current = await tx.diningCheck.findUniqueOrThrow({
        where: { id },
        include: { orders: { where: { retiredBatchId: null }, include: billPayments } },
      });
      if (current.closedAt) return { id, closedAt: current.closedAt };
      if (current.orders.some((o) => billNetDue(o) !== 0 || o.status === 'cart_pending'))
        throw new ConflictException('Settle all rounds before closing the check.');
      return tx.diningCheck.update({
        where: { id },
        data: { closedAt: new Date(), closedBy: actor.id },
        select: { id: true, closedAt: true },
      });
    });
  }
}
