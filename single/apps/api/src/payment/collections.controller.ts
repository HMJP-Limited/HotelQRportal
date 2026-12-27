import { desktopLab } from './desktop-lab.js';
import { requireRelease, unlocked } from './paystack-compliance.js';
import { generationAction, generationStatus, changeGeneration } from './pool-generation.js';
import { activate } from './paystack-health.js';
import { propose } from './credit-cases.js';
import { drainInbox, enqueue, incident, type Envelope } from './paystack-inbox.js';
import { checkTransfer } from './distribution-provider.js';
import { syncSettlements } from './collection-settlements.js';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Headers,
  Req,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  BadRequestException,
  HttpCode,
  type RawBodyRequest,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Public } from '../auth/public.decorator.js';
import {
  CurrentUser,
  GuestSession,
  MobileLoyaltySession,
  type GuestSessionData,
  type StaffUserData,
} from '../common/decorators/request.decorators.js';
import {
  MobileLoyaltyGuard,
  type MobileLoyaltySessionData,
} from '../loyalty/mobile-loyalty.guard.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  policyOf,
  available,
  policySchema,
  attempt,
  staffSurface,
  lookupCode,
  releaseAt,
  type Policy,
  type Attempt,
} from './collections-policy.js';
import { CollectionsService, audit, profileSelect } from './collections.service.js';
import { checkSignature } from './collection-gateway.js';
import { PaymentService } from './payment.service.js';
import { dueOnBill, billPayments } from '../finance/bill-balance.js';

@Controller('api/v1/payments/direct')
@UseGuards(GuestSessionGuard)
export class GuestCollections {
  constructor(private service: CollectionsService) {}
  @Get() options(@GuestSession() s: GuestSessionData) {
    return this.service.options(s.propertyId, s.outletId, 'guest');
  }
  @Post(':id') start(
    @GuestSession() s: GuestSessionData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(attempt)) input: Attempt,
  ) {
    return this.service.start(s.propertyId, id, 'guest', input, {
      session: s.id,
      outlet: s.outletId,
    });
  }
  @Get(':id') async status(
    @GuestSession() s: GuestSessionData,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (
      !(await this.service.db.order.count({
        where: {
          id,
          guestSessionId: s.id,
          propertyId: s.propertyId,
          outletId: s.outletId,
          directChannel: { not: null },
        },
      }))
    )
      throw new NotFoundException();
    return this.service.status(s.propertyId, id);
  }
}

@Controller('api/v1/staff/outlets/:outletId/collections')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('cashier')
export class StaffCollections {
  constructor(private service: CollectionsService) {}
  private async outlet(id: string, actor: StaffUserData) {
    if (actor.lockedStation) throw new ForbiddenException();
    return this.service.db.outlet.findUniqueOrThrow({
      where: { id },
      select: { propertyId: true },
    });
  }
  @Get() async options(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const { propertyId } = await this.outlet(outlet, actor);
    return this.service.options(propertyId, outlet, await staffSurface(this.service.db, actor));
  }
  @Get('lab')
  async lab(@Param('outletId', ParseUUIDPipe) outlet: string, @CurrentUser() user: StaffUserData) {
    return desktopLab(this.service.db, (await this.outlet(outlet, user)).propertyId, outlet, user);
  }
  @Post('lab')
  async exercise(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() user: StaffUserData,
    @Body() input: unknown,
  ) {
    return desktopLab(
      this.service.db,
      (await this.outlet(outlet, user)).propertyId,
      outlet,
      user,
      input ?? null,
    );
  }
  @Get('monitor')
  async monitor(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    const { propertyId: p } = await this.outlet(outlet, actor);
    const db = this.service.db;
    const prop = await db.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect });
    if (!prop.collectionPolicy || !policyOf(prop.collectionPolicy).enabled)
      return { enabled: false };
    const rows =
      await db.$queryRaw`select a.ref,a.mode,a.amount,a.state,a.expires,o.number,issue.ref as exception,issue.reason,issue.amount as received,d.terminal,d.status delivery,u.name cashier from collection_allocations a join orders o on o.id=a."orderId" left join ps_delivery d on d.property_id=a."propertyId" and d.ref=a.ref left join users u on u.id=d.actor left join lateral (select c.ref,c.reason,c.amount from collection_credits c where c."propertyId"=a."propertyId" and c."allocationId"=a.id and c.state in ('review','proposed','refund_pending','refund_failed') order by c."createdAt" desc limit 1) issue on true where a."propertyId"=${p} and a."outletId"=${outlet} and o."outletId"=${outlet} and o."retiredBatchId" is null and not o."isSynthetic" and a."createdAt">now()-interval '48 hours' order by a."createdAt" desc limit 150`;
    const [health] = await db.$queryRaw<
      { ok: boolean }[]
    >`select not failed and last_verified>now()-interval '35 minutes' as ok from collection_health where property_id=${p}`;
    return { enabled: true, rows, ok: !!health?.ok };
  }
  @Get('lookup') async lookup(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
    @Query('code') code: string,
  ) {
    const { propertyId } = await this.outlet(outlet, actor);
    if (typeof code !== 'string' || !/^HQ[A-F0-9]{16}$/.test(code))
      throw new BadRequestException('Scan a Guest Check');
    const v = code.slice(2).toLowerCase(),
      start = v.slice(0, 8) + '-' + v.slice(8, 12) + '-' + v.slice(12) + '-';
    const rows = await this.service.db.order.findMany({
      where: { id: { startsWith: start }, outletId: outlet, propertyId, isSynthetic: false },
      include: billPayments,
      take: 2,
    });
    if (rows.length !== 1 || lookupCode(rows[0].id) !== code)
      throw new NotFoundException('Check not found in this outlet');
    const o = rows[0];
    return {
      id: o.id,
      number: o.number,
      record: o.dailyNumber,
      status: o.status,
      due: dueOnBill(o),
      total: o.totalMinor,
      method: o.paymentMethod,
    };
  }
  @Post('prepare-check')
  async check(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(z.object({ reference: z.string().trim().min(1).max(100) })))
    input: { reference: string },
  ) {
    const { propertyId } = await this.outlet(outlet, actor);
    const db = this.service.db,
      surface = await staffSurface(db, actor);
    const hotel = await db.property.findUniqueOrThrow({
      where: { id: propertyId },
      select: profileSelect,
    });
    const cfg = policyOf(hotel.collectionPolicy);
    if (
      !cfg.print ||
      cfg.mode !== 'pool' ||
      !available(hotel, outlet, surface).includes('transfer')
    )
      return { ready: false };
    const order = await db.order.findFirst({
      where: {
        propertyId,
        outletId: outlet,
        OR: [{ number: input.reference }, { id: input.reference }],
        paymentMethod: { in: ['manual_pos', 'manual_transfer', 'cash_on_delivery'] },
        status: { notIn: ['cart_pending', 'expired', 'cancelled', 'voided', 'refunded'] },
        isSynthetic: false,
      },
      include: billPayments,
    });
    if (!order || dueOnBill(order) <= 0) return { ready: false };
    const a = await this.service.start(
      propertyId,
      order.id,
      surface,
      { channel: 'transfer' },
      { actor: actor.id, outlet },
    );
    return { ready: a.state === 'active' };
  }
  @Post(':id') async start(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(attempt)) input: Attempt,
  ) {
    const { propertyId } = await this.outlet(outlet, actor);
    return this.service.start(propertyId, id, await staffSurface(this.service.db, actor), input, {
      actor: actor.id,
      outlet,
    });
  }
  @Get(':id') async status(
    @Param('outletId', ParseUUIDPipe) outlet: string,
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { propertyId } = await this.outlet(outlet, actor);
    if (!(await this.service.db.order.count({ where: { id, outletId: outlet, propertyId } })))
      throw new NotFoundException();
    return this.service.status(propertyId, id);
  }
}
const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('settlements') }),
  z.object({
    type: z.literal('queue'),
    customers: z
      .array(z.string().regex(/^CUS_[A-Za-z0-9]+$/))
      .min(1)
      .max(250),
  }),
  z.object({
    type: z.literal('link'),
    member: z.string().trim().min(1).max(128),
    id: z.string().regex(/^\d{1,20}$/),
    customer: z.string().regex(/^CUS_[A-Za-z0-9]+$/),
    consent: z.literal(true),
  }),
  z.object({ type: z.literal('import'), id: z.string().regex(/^\d{1,20}$/) }),
  z.object({ type: z.literal('provision'), customer: z.string().regex(/^CUS_[A-Za-z0-9]+$/) }),
  z.object({
    type: z.literal('account'),
    id: z.string().uuid(),
    state: z.enum(['active', 'suspended', 'reserve']),
    note: z.string().trim().min(4).max(240),
  }),
  z.object({
    type: z.literal('review'),
    id: z.string().uuid(),
    order: z.string().trim().min(2).max(80),
    note: z.string().trim().min(4).max(240),
    approve: z.boolean(),
  }),
  z.object({ type: z.literal('verify'), ref: z.string().regex(/^[a-zA-Z0-9._=-]{2,160}$/) }),
  z.object({
    type: z.literal('refund'),
    id: z.string().uuid(),
    note: z.string().trim().min(4).max(240),
  }),
]);
@Controller('api/v1/admin/properties/:id/collections')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class CollectionAdmin {
  constructor(
    private db: PrismaClient,
    private service: CollectionsService,
    private auth: AuthService,
  ) {}
  private proof(token: string | undefined, actor: StaffUserData) {
    if (!this.auth.verifyStepUp(token, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm collection changes with MFA.' },
      });
  }
  @Get('generation')
  profile(@Param('id', ParseUUIDPipe) p: string) {
    return generationStatus(this.db, p);
  }
  @Post('generation')
  generate(
    @Param('id', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') token: string | undefined,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(generationAction)) input: z.infer<typeof generationAction>,
  ) {
    this.proof(token, actor);
    return changeGeneration(this.service, p, actor.id, input);
  }
  @Get() async dashboard(@Param('id', ParseUUIDPipe) p: string) {
    const where = { propertyId: p };
    const [hotel, outlets, accounts, allocations, credits, totals, history] = await Promise.all([
      this.db.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect }),
      this.db.outlet.findMany({ where, select: { id: true, nameI18n: true } }),
      this.db.collectionAccount.findMany({ where, orderBy: { createdAt: 'desc' } }),
      this.db.collectionAllocation.findMany({
        where: { ...where, state: { in: ['active', 'starting'] } },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.collectionCredit.findMany({ where, orderBy: { createdAt: 'desc' }, take: 150 }),
      this.db.collectionCredit.groupBy({
        by: ['state', 'channel'],
        where,
        _sum: { amount: true, fee: true },
        _count: true,
      }),
      this.db.collectionAllocation.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const exceptions = await this.db.collectionCredit.findMany({
      where: { ...where, state: 'review' },
    });
    const pending = await this.db.collectionAllocation.findMany({
      where: {
        propertyId: p,
        id: { in: exceptions.flatMap((c) => (c.allocationId ? [c.allocationId] : [])) },
      },
      select: { id: true, orderId: true, amount: true },
    });
    const orders = await this.db.order.findMany({
      where: {
        ...where,
        id: {
          in: [
            ...new Set(
              [...history, ...allocations, ...credits, ...exceptions, ...pending]
                .flatMap((a) => [a.orderId, 'proposedOrder' in a ? a.proposedOrder : null])
                .filter((s): s is string => !!s),
            ),
          ],
        },
      },
      select: { id: true, number: true },
    });
    const configured = await this.service.gateway(p).then(
      () => true,
      () => false,
    );
    const reserve = await this.db.$queryRaw<
      { customer: string; state: string }[]
    >`SELECT customer,state FROM collection_reserve WHERE property_id=${p} AND state<>'done' ORDER BY updated`;
    const [health] = await this.db.$queryRaw<
      { last_verified: Date; failed: boolean }[]
    >`SELECT last_verified,failed FROM collection_health WHERE property_id=${p}`;
    const balances = await this.db.walletPosting.groupBy({
      by: ['memberId'],
      where,
      _sum: { amount: true },
    });
    const settlement = await this.db.auditLog.findFirst({
      where: {
        propertyId: p,
        action: { in: ['paystack.settlement.sync', 'paystack.settlement.failed'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, action: true, after: true },
    });
    return {
      settlement,
      held: !(await unlocked(this.db, p)),
      configured,
      reserve,
      health,
      balances,
      policy: policyOf(hotel.collectionPolicy),
      classic: hotel.checkoutMethods,
      outlets: outlets.map((o) => ({
        id: o.id,
        name: (o.nameI18n as Record<string, string>).en ?? o.id,
      })),
      accounts,
      allocations,
      credits,
      exceptions: exceptions.map((c) => ({
        ...c,
        expected: pending.find((a) => a.id === c.allocationId),
      })),
      history,
      totals,
      orders,
    };
  }
  @Post('settings') async save(
    @Param('id', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') token: string | undefined,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(policySchema)) input: Policy,
  ) {
    this.proof(token, actor);
    if (input.enabled || input.wallets || input.settlements) await this.service.gateway(p);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
      const hotel = await tx.property.findUniqueOrThrow({
        where: { id: p },
        select: profileSelect,
      });
      if (input.enabled || input.wallets || input.autoExpand) await requireRelease(tx, p);
      const old = policyOf(hotel.collectionPolicy);
      if (old.version !== input.version)
        throw new ConflictException('Settings changed. Refresh first.');
      const ids = [
        ...new Set(
          [...input.rules, ...input.windows, ...input.terminals]
            .map((r) => r.outlet)
            .filter((id) => id !== '*'),
        ),
      ];
      if ((await tx.outlet.count({ where: { propertyId: p, id: { in: ids } } })) !== ids.length)
        throw new ForbiddenException();
      if (input.enabled || input.rulesOnly || input.settlements || input.wallets)
        await activate(tx, p, input, hotel.checkoutMethods);
      const policy = { ...input, version: old.version + 1 };
      await tx.property.update({ where: { id: p }, data: { collectionPolicy: policy } });
      await audit(tx, p, actor.id, 'policy', p, { before: old, policy });
      return policy;
    });
  }
  @Post('action') async act(
    @Param('id', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') token: string | undefined,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(action)) body: z.infer<typeof action>,
  ) {
    this.proof(token, actor);
    await this.db.property.findUniqueOrThrow({ where: { id: p }, select: { id: true } });
    if (body.type === 'settlements')
      return syncSettlements(this.db, await this.service.gateway(p), p, actor.id);
    if (body.type === 'queue') {
      await requireRelease(this.db, p);
      return this.db.$transaction(async (tx) => {
        let added = 0;
        for (const customer of new Set(body.customers)) {
          if (!(await tx.collectionAccount.count({ where: { propertyId: p, customer } })))
            added +=
              await tx.$executeRaw`INSERT INTO collection_reserve(property_id,customer,actor) VALUES (${p},${customer},${actor.id}) ON CONFLICT DO NOTHING`;
        }
        await audit(tx, p, actor.id, 'reserve.queued', p, { added });
        return { added };
      });
    }
    if (body.type === 'link') {
      const member = await this.db.loyaltyAccount.findFirstOrThrow({
        where: { propertyId: p, status: 'active', memberCode: body.member },
      });
      const gw = await this.service.gateway(p);
      const customer = z
        .object({ first_name: z.string(), last_name: z.string(), customer_code: z.string() })
        .parse(await gw.call('customer/' + body.customer));
      const canonical = (name: string) =>
        name.trim().toLocaleLowerCase().split(/\s+/).sort().join(' ');
      if (
        customer.customer_code !== body.customer ||
        canonical(customer.first_name + ' ' + customer.last_name) !== canonical(member.name)
      )
        throw new BadRequestException('Verified customer and member names must match.');
      const result = await this.service.importAccount(
        p,
        actor.id,
        body.id,
        member.id,
        body.customer,
      );
      await audit(this.db, p, actor.id, 'member.consent.recorded', result.id, {
        memberId: member.id,
      });
      return result;
    }
    if (body.type === 'import') return this.service.importAccount(p, actor.id, body.id);
    if (body.type === 'provision') return this.service.provision(p, actor.id, body.customer);
    if (body.type === 'review')
      return this.service.resolve(p, body.id, actor.id, body.order, body.note, body.approve);
    if (body.type === 'verify') {
      const gw = await this.service.gateway(p);
      await this.service.receive(p, await gw.verify(body.ref));
      await audit(this.db, p, actor.id, 'rechecked', body.ref);
      return { ok: true };
    }
    if (body.type === 'refund') {
      const c = await this.db.collectionCredit.findFirstOrThrow({
        where: { id: body.id, propertyId: p, state: 'review' },
      });
      return propose(this.db, p, actor.id, {
        type: 'propose',
        credit: c.id,
        refund: c.amount,
        deposit: 0,
        lines: [],
        note: body.note,
      });
    }
    return this.db.$transaction(
      async (tx) => {
        const a = await tx.collectionAccount.findFirstOrThrow({
          where: { id: body.id, propertyId: p },
        });
        if (
          !a.memberId &&
          body.state !== 'suspended' &&
          !(
            await tx.$queryRaw<
              unknown[]
            >`select 1 from ps_inventory where property_id=${p} and provider_id=${a.providerId} and eligible and retirement is null and beneficiary=${a.name} and confirmed_at is not null`
          ).length
        )
          throw new ConflictException('Verify the beneficiary in Testing & Compliance first.');
        if (['retiring', 'retired'].includes(a.status))
          throw new ConflictException('Retired accounts cannot be reactivated.');
        if (
          body.state !== 'suspended' &&
          (await tx.collectionCredit.count({
            where: {
              propertyId: p,
              accountId: a.id,
              state: { in: ['review', 'proposed', 'refund_pending', 'refund_failed'] },
            },
          }))
        )
          throw new ConflictException('Resolve all exceptions first');
        if (
          await tx.collectionAllocation.count({
            where: { accountId: a.id, state: { in: ['active', 'starting'] } },
          })
        )
          throw new ConflictException('Resolve active instructions first');
        const cfg = policyOf(
          (await tx.property.findUniqueOrThrow({ where: { id: p }, select: profileSelect }))
            .collectionPolicy,
        );
        await tx.collectionAccount.update({
          where: { id: a.id },
          data: {
            status: body.state,
            availableAt: new Date(Math.max(+a.availableAt, +releaseAt(cfg, new Date(), false))),
          },
        });
        await audit(tx, p, actor.id, 'account.' + body.state, a.id, { note: body.note });
        return { ok: true };
      },
      { isolationLevel: 'Serializable' },
    );
  }
}

const accountCheck = z.object({
  receiver_account_number: z.string().regex(/^\d{10}$/),
  amount: z.number().int().positive(),
  provider: z.literal('titan-paystack'),
  sent_at: z.string().datetime({ offset: true }),
  recipient_account_type: z.enum(['bank_transfer', 'dedicated_nuban']),
});
@Controller('api/v1/payments/paystack/:propertyId')
@Public()
export class CollectionEvents {
  constructor(
    private service: CollectionsService,
    private hosted: PaymentService,
  ) {}
  // Read-only authorisation decision. Only a verified charge can fund a bill.
  @Post('approval')
  @HttpCode(200)
  async approval(@Param('propertyId', ParseUUIDPipe) p: string, @Body() raw: unknown) {
    const reject = { decision: 'REJECT' };
    const parsed = accountCheck.safeParse(raw);
    if (!parsed.success) return reject;
    const body = parsed.data,
      now = new Date(),
      sent = new Date(body.sent_at);
    if (sent > new Date(+now + 60000) || sent < new Date(+now - 300000)) return reject;
    const db = this.service.db;
    if (!(await unlocked(db, p))) return reject;
    const acct = await db.collectionAccount.findFirst({
      where: { propertyId: p, number: body.receiver_account_number, status: 'active' },
    });
    if (acct?.memberId) {
      const hotel = await db.property.findUniqueOrThrow({
        where: { id: p },
        select: profileSelect,
      });
      return policyOf(hotel.collectionPolicy).wallets &&
        (await db.loyaltyAccount.count({
          where: { propertyId: p, id: acct.memberId, status: 'active' },
        }))
        ? { decision: 'ACCEPT' }
        : reject;
    }
    if (body.recipient_account_type === 'dedicated_nuban' && !acct) return reject;
    const a = await db.collectionAllocation.findFirst({
      where: {
        propertyId: p,
        state: 'active',
        expires: { gt: now },
        createdAt: { lte: sent },
        amount: body.amount,
        ...(acct
          ? { accountId: acct.id }
          : {
              mode: 'instant',
              details: { path: ['accountNumber'], equals: body.receiver_account_number },
            }),
      },
    });
    if (!a) return reject;
    const o = await db.order.findFirst({
      where: {
        id: a.orderId,
        propertyId: p,
        outletId: a.outletId,
        financialRevision: a.revision,
        paymentMethod: { not: 'owner_internal' },
      },
      include: billPayments,
    });
    if (
      !o ||
      ['expired', 'refunded', 'cancelled', 'voided'].includes(o.status) ||
      dueOnBill(o) !== body.amount ||
      (await db.managerActionRequest.count({
        where: { orderId: o.id, status: { in: ['pending', 'approved', 'executing', 'failed'] } },
      }))
    )
      return reject;
    return { decision: 'ACCEPT' };
  }
  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Req() req: RawBodyRequest<FastifyRequest>,
    @Headers('paystack-signature') signed?: string,
    @Headers('x-paystack-signature') legacy?: string,
  ) {
    if (!req.rawBody) throw new BadRequestException();
    const gw = await this.service.gateway(p);
    checkSignature(req.rawBody, signed, legacy, gw.keys);
    if ((req.body as { data?: { domain?: string } })?.data?.domain === 'test')
      throw new BadRequestException('Use the Test Bank webhook.');
    return enqueue(this.service.db, p, req.body);
  }
  private timer?: NodeJS.Timeout;
  private running = false;
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.drain().catch(() => console.warn('Paystack inbox unavailable'));
    }, 3000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      await drainInbox(this.service.db, (p, e) => this.processEvent(p, e));
    } finally {
      this.running = false;
    }
  }
  private async processEvent(p: string, event: Envelope) {
    if (event.event === 'ping') return;
    if (event.event.startsWith('refund.') || event.event.startsWith('charge.dispute.'))
      return incident(this.service.db, p, event);
    const gw = await this.service.gateway(p);
    if (['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event.event)) {
      const transfer = z.object({ reference: z.string().min(1).max(160) }).parse(event.data);
      await checkTransfer(this.service.db, gw, p, transfer.reference);
    }
    if (event.event === 'paymentrequest.success') {
      const inv = z.object({ request_code: z.string().min(1) }).parse(event.data);
      await this.service.invoice(p, inv.request_code);
    }
    if (event.event === 'charge.success' || event.event === 'charge.failed') {
      const { reference } = z.object({ reference: z.string().min(1).max(200) }).parse(event.data);
      if (
        await this.service.db.collectionCredit.count({ where: { propertyId: p, ref: reference } })
      )
        return { received: true, duplicate: true };
      if (
        await this.service.db.payment.count({
          where: { order: { propertyId: p }, providerRef: reference, provider: 'paystack' },
        })
      ) {
        return this.hosted.handleWebhook(
          Buffer.from(JSON.stringify(event)),
          event,
          '',
          'paystack',
          p,
        );
      }
      if (event.event === 'charge.failed') return;
      const verified = await gw.verify(reference);
      if (verified.channel === 'pos') await this.service.checkInvoices(p);
      await this.service.receive(p, verified);
    }
    return { received: true };
  }
}
@Controller('api/v1/mobile/loyalty/wallet')
@UseGuards(MobileLoyaltyGuard)
export class GuestWallet {
  constructor(private service: CollectionsService) {}
  @Get() async info(@MobileLoyaltySession() s: MobileLoyaltySessionData) {
    const db = this.service.db;
    const p = await db.property.findUniqueOrThrow({
      where: { id: s.propertyId },
      select: profileSelect,
    });
    const where = { memberId: s.accountId, propertyId: s.propertyId };
    const account = policyOf(p.collectionPolicy).wallets
      ? await db.collectionAccount.findFirst({
          where: { ...where, status: 'active' },
          select: { name: true, number: true, bank: true },
        })
      : null;
    const summary = await db.walletPosting.aggregate({ where, _sum: { amount: true } });
    return {
      account,
      balance: summary._sum.amount ?? 0,
      entries: await db.walletPosting.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { amount: true, ref: true, createdAt: true },
      }),
    };
  }
}
