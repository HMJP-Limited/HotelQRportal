import { BadRequestException } from '@nestjs/common';
import { completedChoices, reversalInput, reversalList, reversePaid } from './paid-reversal.js';
import { AllowTask } from '../staff/tasks.js';
import { itemOffer, itemVoidRequest, voidItems } from './item-void.js';
import { mayInspectChanges } from '../order/order-change-history.js';
import { splitCorrection, correctSplit } from './split-correction.js';
import { deletion, deletionPreview, ownsProperty, removeOrder } from './order-deletion.js';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Headers,
  Query,
  UseGuards,
  ParseUUIDPipe,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { recordedMethod, recordedChange } from '../finance/recorded-method.js';
import { applyOrderDiscount, discountOffer, discountRequest } from './order-discount.js';
import { ManagerService } from './manager.service.js';
import {
  authorize,
  decide,
  queue,
  rights,
  scopedRoles,
  reloadActor,
  type Review,
  type Decision,
} from './transaction-policy.js';
const reason = z.string().trim().min(5).max(200);
const request = z.strictObject({
  orderId: z.string().uuid(),
  revision: z.int().positive(),
  action: z.enum(['cancel', 'void', 'partial_void', 'refund', 'comp']),
  amountMinor: z.int().positive(),
  reason,
});
const decision = z.strictObject({ approve: z.boolean(), reason });
const admin = (r: string) => ['property_admin', 'group_admin'].includes(r);
@Controller('api/v1/staff/transactions')
@UseGuards(JwtAuthGuard)
export class TransactionsController {
  constructor(
    private db: PrismaClient,
    private manager: ManagerService,
    private auth: AuthService,
  ) {}
  @Post('paid-void')
  async paidVoid(
    @CurrentUser() user: StaffUserData,
    @Body() body: unknown,
    @Headers('x-step-up-token') token?: string,
  ) {
    const parsed = z
      .strictObject({
        id: z.uuid(),
        revision: z.int().nonnegative(),
        amount: z.int().positive(),
        reason: z.string().trim().min(5).max(240),
        key: z.uuid(),
      })
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException('Check the order, amount and reason.');
    if (!this.auth.verifyStepUp(token, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the paid void.' },
      });
    const b = parsed.data;
    return this.manager.requestAction(
      b.id,
      { action: 'void', reason: b.reason, amountMinor: b.amount, financialRevision: b.revision },
      'paid-void/' + b.key,
      user,
      true,
      true,
    );
  }
  @Get('paid-reversals/:propertyId')
  @AllowTask('orders.reverse_request', 'orders.reverse_approve')
  reversals(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    return reversalList(this.db, a, p);
  }
  @Get('paid-reversals/:propertyId/:id')
  @AllowTask('orders.reverse_request')
  choices(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() a: StaffUserData,
  ) {
    return completedChoices(this.db, a, p, id);
  }
  @Post('paid-reversals/:propertyId')
  @AllowTask('orders.reverse_request', 'orders.reverse_approve')
  async reversal(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body(new ZodValidationPipe(reversalInput)) b: z.infer<typeof reversalInput>,
    @Headers('x-step-up-token') token?: string,
  ) {
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify the paid reversal.' },
      });
    return reversePaid(this.db, a, p, b);
  }
  @Post('item-void')
  async itemVoid(
    @Body(new ZodValidationPipe(itemVoidRequest)) body: z.infer<typeof itemVoidRequest>,
    @Headers('idempotency-key') key: string,
    @Headers('x-step-up-token') token: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return voidItems(
      this.db,
      body,
      key,
      user,
      this.auth.verifyStepUp(token, user.id),
      this.manager.approvalThresholdMinor,
    );
  }
  @Post('split-correction')
  split(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') token: string,
    @Body(new ZodValidationPipe(splitCorrection)) body: z.infer<typeof splitCorrection>,
  ) {
    return correctSplit(this.db, user, body, this.auth.verifyStepUp(token, user.id));
  }
  @Get(':outlet')
  async options(
    @Param('outlet', ParseUUIDPipe) o: string,
    @CurrentUser() user: StaffUserData,
    @Query('number') number?: string,
  ) {
    const site = await this.db.outlet.findFirstOrThrow({ where: { id: o, status: 'active' } });
    const p = site.propertyId;
    const roles = await scopedRoles(this.db, user, p, o);
    const options = (await rights(this.db, user, p, o)).filter((a) => a.allowed);
    const reviews = roles.some(admin)
      ? await this.db
          .$queryRaw`select t.id,t.action,t."amountMinor",t.payload,u.name,o.number,o.currency from transaction_reviews t join users u on u.id=t."requestedBy" join active_orders o on o.id=t."orderId" where t."outletId"=${o} and t.status='pending' and t."requestedBy"<>${user.id} order by t."createdAt" limit 100`
      : [];
    if (!number) return { options, reviews };
    const owner = await ownsProperty(this.db, user, p);
    if ((!options.length && !owner) || typeof number !== 'string' || number.length > 80)
      throw new ForbiddenException();
    if (!owner && !options.some((a) => a.action !== 'correction'))
      await recordedMethod(this.db, o, user, number);
    const preview = owner ? await deletionPreview(this.db, o, number) : null;
    const order =
      preview?.order ??
      (await this.db.order.findFirst({
        where: { number, outletId: o, isSynthetic: false },
        select: {
          id: true,
          number: true,
          financialRevision: true,
          totalMinor: true,
          status: true,
          currency: true,
        },
      }));
    if (!order) throw new NotFoundException('No such order at this outlet.');
    const editableVoid =
      options.some((a) => a.action === 'partial_void' || a.action === 'void') &&
      ['placed', 'partial_void'].includes(order.status);
    const voidOffer = editableVoid
      ? (await itemOffer(this.db, order.id, mayInspectChanges(user.roles, p, o))).offer
      : undefined;
    const privilege = options.find((item) => item.action === 'discount');
    const offer = privilege ? await discountOffer(this.db, order.id) : null;
    const editable = !!(
      offer &&
      privilege &&
      (privilege.limit === null || offer.existing <= privilege.limit)
    );
    const discount = await this.db.managerActionRequest.aggregate({
      where: { orderId: order.id, action: 'discount', status: 'completed' },
      _sum: { amountMinor: true },
    });
    return {
      options: editable ? options : options.filter((item) => item.action !== 'discount'),
      reviews,
      ...(voidOffer && { voidOffer: { ...voidOffer, canAssign: owner && !!user.mfaAt } }),
      order: { ...order, totalMinor: order.totalMinor - (discount._sum.amountMinor ?? 0) },
      ...(preview?.deletion && { deletion: preview.deletion }),
      discount:
        offer && privilege && editable
          ? {
              subtotalMinor: offer.order.subtotalMinor,
              current: offer.current,
              maximumMinor: Math.min(offer.maximum, privilege.limit ?? offer.maximum),
            }
          : null,
    };
  }
  @Post('discount')
  async discount(
    @Body(new ZodValidationPipe(discountRequest)) body: z.infer<typeof discountRequest>,
    @Headers('idempotency-key') key: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return applyOrderDiscount(this.db, user, body, key);
  }
  @Post('delete')
  async deleteOrder(
    @Body(new ZodValidationPipe(deletion)) body: z.infer<typeof deletion>,
    @Headers('x-step-up-token') token: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return removeOrder(this.db, user, body, this.auth.verifyStepUp(token, user.id));
  }
  @Post('request')
  async submit(
    @Body(new ZodValidationPipe(request)) b: z.infer<typeof request>,
    @Headers('idempotency-key') key: string,
    @Headers('x-step-up-token') token: string,
    @CurrentUser() user: StaffUserData,
  ) {
    const o = await this.db.order.findUniqueOrThrow({ where: { id: b.orderId } });
    await authorize(this.db, user, o, b.action, b.amountMinor);
    const credits = await this.db.managerActionRequest.aggregate({
      where: { orderId: o.id, action: 'discount', status: 'completed' },
      _sum: { amountMinor: true },
    });
    const effective = o.totalMinor - (credits._sum.amountMinor ?? 0);
    if (
      o.financialRevision !== b.revision ||
      (b.action === 'partial_void' ? b.amountMinor >= effective : b.amountMinor !== effective)
    )
      throw new ConflictException('Check the bill and adjustment amount.');
    if (b.action === 'cancel') return this.cancel(user, b);
    const result = await this.manager.requestAction(
      o.id,
      {
        action: b.action === 'partial_void' ? 'void' : b.action,
        reason: b.reason,
        amountMinor: b.amountMinor,
        financialRevision: b.revision,
      },
      key,
      user,
      this.auth.verifyStepUp(token, user.id),
    );
    return { status: result.status };
  }
  @Post('review/:id')
  async review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(decision)) body: z.infer<typeof decision>,
    @Headers('x-step-up-token') token: string,
    @CurrentUser() reviewer: StaffUserData,
  ) {
    if (!this.auth.verifyStepUp(token, reviewer.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Fresh MFA verification is required' },
      });
    const [r] = await this.db.$queryRaw<
      Review[]
    >`select * from transaction_reviews where id=${id} and status='pending'`;
    if (!r) throw new ConflictException('Review is no longer pending.');
    const order = await this.db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    const roles = await scopedRoles(this.db, reviewer, order.propertyId, r.outletId);
    if (!roles.some(admin) || r.requestedBy === reviewer.id) throw new ForbiddenException();
    const d = { id, reviewer, ...body };
    if (!body.approve) {
      await this.db.$transaction((tx) => decide(tx, d, order, r.requestedBy, r.action, r.payload));
      return { status: 'rejected' };
    }
    const actor = await reloadActor(this.db, r.requestedBy);
    if (r.action === 'void' || r.action === 'partial_void')
      return voidItems(
        this.db,
        itemVoidRequest.parse(
          Object.fromEntries(Object.entries(r.payload).filter(([k]) => k !== 'selected')),
        ),
        r.id,
        actor,
        false,
        this.manager.approvalThresholdMinor,
        d,
      );
    if (r.action === 'cancel') return this.cancel(actor, request.parse(r.payload), d);
    await recordedMethod(
      this.db,
      r.outletId,
      actor,
      order.number,
      recordedChange.parse(r.payload),
      d,
    );
    return { status: 'corrected' };
  }
  private cancel(user: StaffUserData, b: z.infer<typeof request>, d?: Decision) {
    return this.db.$transaction(async (tx) => {
      const id = b.orderId;
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`select id from active_orders where id=${id} for update`;
      const o = await tx.order.findUniqueOrThrow({
        where: { id },
        include: {
          _count: {
            select: {
              payments: true,
              cashCollections: true,
              pmsPostings: true,
              firsRecords: true,
              managerActions: {
                where: {
                  status: { notIn: ['rejected', 'superseded'] },
                  NOT: { action: 'discount', status: 'completed' },
                },
              },
            },
          },
          managerActions: {
            where: { action: 'discount', status: 'completed' },
            select: { amountMinor: true },
          },
        },
      });
      const amount = o.totalMinor - o.managerActions.reduce((sum, a) => sum + a.amountMinor, 0);
      const perm = await authorize(tx, user, o, 'cancel', amount);
      if (
        o.status !== 'placed' ||
        amount !== b.amountMinor ||
        o.financialRevision !== b.revision ||
        o.isSynthetic ||
        o.diningCheckId ||
        o.paymentMethod === 'owner_internal' ||
        o.idempotencyKey?.startsWith('breakfast:') ||
        Object.values(o._count).some(Boolean) ||
        (await tx.auditLog.count({
          where: { targetType: 'order', targetId: id, action: 'pos.amount.requested' },
        }))
      )
        throw new ConflictException(
          'Only newly placed, unpaid individual tickets without payment activity can be cancelled here.',
        );
      if (d) await decide(tx, d, o, user.id, 'cancel', b);
      else if (perm.review) return queue(tx, user, o, 'cancel', b);
      const revision = o.revision + 1;
      await tx.order.update({
        where: { id },
        data: { revision, status: 'cancelled', cancelledAt: new Date(), cancelReason: b.reason },
      });
      await tx.orderEvent.create({
        data: {
          orderId: id,
          actorType: 'staff',
          actorId: user.id,
          fromStatus: o.status,
          toStatus: 'cancelled',
          revision,
          note: b.reason,
        },
      });
      await tx.$executeRaw`update prep_tickets set stage='cancelled',change='CANCEL',revision=revision+1,print_state='pending',printed_by=null,updated=now() where order_id=${id} and stage<>'cancelled'`;
      await settleOrderStock(tx, id, 'release', user.id);
      await enqueueOrderNotification(tx, { ...o, status: 'cancelled', revision });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorType: 'staff',
          propertyId: o.propertyId,
          action: 'transaction.cancelled',
          targetType: 'order',
          targetId: id,
          reason: b.reason,
          after: { revision, amountMinor: amount },
        },
      });
      return { status: 'cancelled' };
    });
  }
}
