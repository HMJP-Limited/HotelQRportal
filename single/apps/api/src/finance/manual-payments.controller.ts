import { terminalBridge, terminalSettlement } from '../integrations/hotel-bridge.js';
import { readRoutes } from '../printer/routes.js';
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
import { PrismaClient, type Prisma } from '@prisma/client';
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
const confirmation = z
  .object({
    amountMinor: z.number().int().positive().max(2147483647),
    reference: z
      .string()
      .trim()
      .min(4)
      .max(80)
      .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]+$/),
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
  ) {
    const mobile = view === 'mobile';
    const limit = mobile ? 100 : 50;
    const cursor = mobile && after ? z.string().uuid().safeParse(after) : undefined;
    if (cursor && !cursor.success) throw new BadRequestException('Invalid payment cursor');
    const where: Prisma.OrderWhereInput = {
      outletId,
      outlet: assistedOutletScope(actor, true),
      isSynthetic: false,
      paymentMethod: { in: methods },
      status: { notIn: ['cancelled', 'voided', 'expired'] },
      payments: { none: { provider: 'hotel_manual', status: 'captured' } },
      ...(number ? { number: { contains: number.trim().slice(0, 80), mode: 'insensitive' } } : {}),
    };
    const rows = await this.db.order.findMany({
      where,
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor?.success ? { cursor: { id: cursor.data }, skip: 1 } : {}),
      include: billPayments,
    });
    const orders = rows
      .slice(0, limit)
      .map((order) => ({
        id: order.id,
        number: order.number,
        method: order.paymentMethod,
        ...(mobile ? { placedAt: order.placedAt } : {}),
        currency: order.currency,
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
  // A review closes only the cashier's local reminder. Never change the ledger or request a new debit.
  @Post('review-closed')
  @Roles('manager','property_admin','group_admin')
  async reviewClosed(
    @Param('outletId', ParseUUIDPipe) outletId:string,
    @CurrentUser() actor:StaffUserData,
    @Body(new ZodValidationPipe(z.object({number:z.string().trim().min(1).max(100),evidence:z.string().trim().min(6).max(160)}).strict())) body:{number:string;evidence:string},
  ){
    const order=await this.db.order.findFirst({where:{outletId,number:body.number,isSynthetic:false,paymentMethod:'manual_pos',status:{in:['expired','cancelled','voided']},outlet:{OR:actor.roles.filter(r=>['manager','property_admin','group_admin'].includes(r.role)).map(r=>({propertyId:r.propertyId,...(r.outletId?{id:r.outletId}:{})}))},payments:{none:{status:'captured'}}},select:{id:true,propertyId:true}});
    if(!order)throw new NotFoundException('No eligible closed POS order in this outlet.');
    await this.db.auditLog.create({data:{propertyId:order.propertyId,actorId:actor.id,actorType:'staff',action:'pos.closed.reviewed',targetType:'order',targetId:order.id,after:{outletId,evidence:body.evidence}}});
    return {reviewed:true};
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
      include: { ...billPayments, outlet: true },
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
      reviewed: closed && !!(await this.db.auditLog.findFirst({where:{propertyId:bill.propertyId,targetId:id,action:'pos.closed.reviewed',after:{path:['outletId'],equals:outletId}},select:{id:true}})),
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
      include: { ...billPayments, outlet: true },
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
  @Post(':id/confirm')
  confirm(
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(confirmation)) body: z.infer<typeof confirmation>,
  ) {
    return this.record(outletId, id, actor, body);
  }
  private record(
    outletId: string,
    id: string,
    actor: StaffUserData,
    body: z.infer<typeof confirmation>,
    terminal?: { revision: number; currency: string; target: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: {
          id,
          outletId,
          outlet: assistedOutletScope(actor, true),
          isSynthetic: false,
          paymentMethod: { in: methods },
        },
        include: { ...billPayments, outlet: true },
      });
      if (!order) throw new NotFoundException('Manual payment order unavailable.');
      if (
        terminal &&
        (order.financialRevision !== terminal.revision ||
          order.paymentMethod !== 'manual_pos' ||
          order.currency !== terminal.currency ||
          readRoutes(order.outlet.printRoutes).terminal !== terminal.target)
      )
        throw new ConflictException('Reconcile this payment against the updated bill.');
      const reference = body.reference.toUpperCase();
      const key = ['manual', order.propertyId, order.paymentMethod, reference].join(':');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},1))`;
      const prior = await tx.payment.findUnique({ where: { providerRef: key } });
      if (prior) {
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
      await assertNoPendingCorrection(tx, id);
      if (dueOnBill(order) !== body.amountMinor)
        throw new ConflictException('The balance has changed. Check the receipt and amount again.');
      const paid = await tx.payment.create({
        data: {
          orderId: id,
          provider: 'hotel_manual',
          method: order.paymentMethod,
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
      await tx.auditLog.create({
        data: {
          propertyId: order.propertyId,
          actorId: actor.id,
          actorType: 'staff',
          action: 'manual.payment.confirmed',
          targetType: 'order',
          targetId: id,
          after: {
            ...(terminal ? { verifiedBy: 'terminal', target: terminal.target } : {}),
            paymentId: paid.id,
            outletId,
            method: order.paymentMethod,
            amountMinor: body.amountMinor,
            currency: order.currency,
            reference,
          },
        },
      });
      return { paymentId: paid.id };
    });
  }
}
