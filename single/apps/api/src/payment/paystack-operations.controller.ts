import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Header,
  Headers,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { CollectionsService, audit } from './collections.service.js';
import { policyOf } from './collections-policy.js';
import { resolution, decision, propose, decide } from './credit-cases.js';
import { readiness, diagnostics, inventory } from './paystack-health.js';
import { syncSettlements } from './collection-settlements.js';
const terminal = z.string().regex(/^TERM_[a-zA-Z0-9_-]{1,80}$/);
const action = z.union([
  resolution,
  decision,
  z.object({ type: z.enum(['diagnose', 'ping']) }),
  z.object({ type: z.literal('inventory'), page: z.int().min(1).max(500) }),
  z.object({
    type: z.literal('import'),
    ids: z
      .array(z.string().regex(/^\d{1,20}$/))
      .min(1)
      .max(50),
  }),
  z.object({ type: z.literal('replay'), id: z.string().max(80) }),
  z.object({ type: z.literal('presence'), terminal }),
  z.object({ type: z.literal('delivery'), ref: z.string().regex(/^HQ[A-F0-9]{18}$/) }),
  z.object({ type: z.literal('history'), days: z.int().min(1).max(365) }),
  z.object({ type: z.literal('reserveCheck'), customer: z.string().regex(/^CUS_[a-zA-Z0-9]+$/) }),
  z.object({ type: z.literal('availability'), amount: z.int().positive() }),
  z.object({ type: z.literal('preference'), terminal, outlet: z.string().uuid() }),
]);
@Controller('api/v1/admin/properties/:id/paystack-ops')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class PaystackOperations {
  constructor(
    private db: PrismaClient,
    private service: CollectionsService,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async summary(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() user: StaffUserData,
    @Query('days') days?: string,
  ) {
    const db = this.db;
    const period = Math.min(365, Math.max(1, Math.trunc(Number(days) || 30)));
    const since = new Date(Date.now() - period * 86400000);
    const policy = policyOf(
      (
        await db.property.findUniqueOrThrow({
          where: { id: p },
          select: { collectionPolicy: true },
        })
      ).collectionPolicy,
    );
    const health = await readiness(db, p);
    const [
      inbox,
      cases,
      incidents,
      terminals,
      statements,
      credits,
      reserves,
      activity,
      preferences,
      scheduled,
    ] = await Promise.all([
      db.$queryRaw`select id,kind,payload->'data'->>'reference' ref,received,updated,attempts,duplicates,state,error from ps_inbox where property_id=${p} order by (state='failed') desc,received desc limit 200`,
      db.$queryRaw`select x.id,c.ref,x.maker=${user.id} as mine,x.state,x.created,x.note,x.plan-'snapshots' plan,x.refund,x.evidence,c.amount,u.name maker,v.name checker from ps_cases x join collection_credits c on c.id=x.credit left join users u on u.id=x.maker left join users v on v.id=x.checker where x.property_id=${p} order by (x.state in ('proposed','refund_pending','refund_failed')) desc,x.updated desc limit 250`,
      db.$queryRaw`select kind,ref,status,external_id,amount,updated from ps_incidents where property_id=${p} order by updated desc limit 200`,
      db.$queryRaw`select d.terminal,d.ref,d.status,d.updated,u.name cashier,o.number,a.amount from ps_delivery d join collection_allocations a on a.ref=d.ref join orders o on o.id=a."orderId" left join users u on u.id=d.actor where d.property_id=${p} and d.updated>=${since} order by d.updated desc limit 250`,
      db.$queryRaw`select coalesce(e.name,l.recipient) beneficiary,l.recipient,l.state,d.plan->>'route' route,count(*)::int payments,sum(l.amount)::float8 net,sum(coalesce(l.transfer_fee,0))::float8 fees,min(d.paid) oldest,count(*) filter(where d.issue is not null)::int holds from ps_plans d join ps_lines l using(ref) left join lateral (select value->>'name' name from jsonb_array_elements(d.plan->'entries') where value->>'id'=l.recipient limit 1)e on true where d.property_id=${p} and d.paid>=${since} group by 1,2,3,4 order by 1,3`,
      db.$queryRaw`select channel,state,count(*)::int n,sum(amount)::float8 gross,sum(coalesce(fee,0))::float8 fees,count(*) filter(where fee is null)::int unpriced from collection_credits where "propertyId"=${p} and "paidAt">=${since} group by 1,2`,
      db.$queryRaw`select customer,state,updated from collection_reserve where property_id=${p} order by updated desc limit 1000`,
      db.$queryRaw`select a.action,a."createdAt" as at,u.name actor,a."targetId" as subject from audit_logs a left join users u on u.id=a."actorId" where a."propertyId"=${p} and a.action like 'paystack.%' order by a."createdAt" desc limit 100`,
      db.$queryRaw`select outlet,terminal from ps_preferences where property_id=${p} and station='*'`,
      db.$queryRaw`select ref,recipient,due,state from ps_payout_queue where property_id=${p} order by updated desc limit 100`,
    ]);
    const alerts: string[] = [];
    if (health.counts.failures) alerts.push('Webhook delivery needs review');
    if (policy.enabled && policy.mode === 'pool' && health.counts.ready < policy.low)
      alerts.push(
        health.counts.ready <= policy.critical ? 'Critical pool capacity' : 'Low pool capacity',
      );
    if (health.counts.unavailable) alerts.push('Some orders could not reserve an account');
    const [failures] = await db.$queryRaw<
      { reviews: number; refunds: number; payouts: number; stale: boolean }[]
    >`select
 (select count(*)::int from collection_credits where "propertyId"=${p} and state in ('review','proposed')) reviews,
 (select count(*)::int from ps_cases where property_id=${p} and (state='refund_failed' or state='refund_pending' and updated<now()-interval '1 day')) refunds,
 (select count(*)::int from ps_lines join ps_plans using(ref) where property_id=${p} and (state in ('variance','failed') or state in ('expected','processing','due') and paid<now()-interval '2 days')) payouts,
 not exists(select from collection_health where property_id=${p} and not failed and last_verified>now()-interval '35 minutes') stale`;
    if (failures?.reviews) alerts.push(failures.reviews + ' credits awaiting review');
    if (failures?.refunds) alerts.push(failures.refunds + ' failed or ageing refunds');
    if (failures?.payouts) alerts.push(failures.payouts + ' payout or settlement exceptions');
    if (policy.enabled && failures?.stale) alerts.push('Reconciliation is overdue');
    return {
      health,
      alerts,
      inbox,
      cases,
      incidents,
      terminals,
      statements,
      credits,
      reserves,
      activity,
      preferences,
      scheduled,
    };
  }
  @Post()
  async act(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body() input: unknown,
  ) {
    if (!this.auth.verifyStepUp(token, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm Paystack action with MFA.' },
      });
    const result = action.safeParse(input);
    if (!result.success) throw new BadRequestException('Check the Paystack action fields.');
    const b = result.data,
      db = this.db,
      actor = user.id;
    await audit(db, p, actor, 'ops.' + b.type, p);
    if (b.type === 'propose') return propose(db, p, actor, b);
    if (b.type === 'approve' || b.type === 'reject' || b.type === 'checkRefund')
      return decide(this.service, p, actor, b);
    if (b.type === 'replay') {
      const n =
        await db.$executeRaw`update ps_inbox set state='queued',attempts=0,due=now(),updated=now() where property_id=${p} and id=${b.id} and state='failed'`;
      if (!n) throw new ConflictException('Only failed events can be replayed.');
      await audit(db, p, actor, 'event.replayed', b.id);
      return { ok: true };
    }
    const policy = policyOf(
      (
        await db.property.findUniqueOrThrow({
          where: { id: p },
          select: { collectionPolicy: true },
        })
      ).collectionPolicy,
    );
    if (b.type === 'availability') {
      const [row] = await db.$queryRaw<
        { count: number }[]
      >`select count(*)::int from collection_accounts c where c."propertyId"=${p} and c.status='active' and c."memberId" is null and c."availableAt"<=now() and not exists(select from ps_bindings b where b.account_id=c.id) and not exists(select from collection_allocations a where a."accountId"=c.id and (a.state in ('active','starting') or (a.amount=${b.amount} and a."closedAt">=now()-${policy.same}*interval '1 minute')))`;
      return { message: row!.count + ' free general accounts for this amount' };
    }
    if (b.type === 'preference') {
      if (!policy.terminals.some((t) => t.terminal === b.terminal && t.outlet === b.outlet))
        throw new BadRequestException('Map the terminal first.');
      await db.$executeRaw`insert into ps_preferences(property_id,outlet,station,terminal) values(${p},${b.outlet},'*',${b.terminal}) on conflict(property_id,outlet,station) do update set terminal=excluded.terminal`;
      return { ok: true };
    }
    const gw = await this.service.gateway(p);
    if (b.type === 'diagnose' || b.type === 'ping')
      return diagnostics(db, gw, p, b.type === 'ping');
    if (b.type === 'history') return syncSettlements(db, gw, p, actor, b.days);
    if (b.type === 'inventory') return { items: await inventory(gw, b.page) };
    if (b.type === 'import') {
      const failed: string[] = [];
      for (const id of new Set(b.ids))
        try {
          await this.service.importAccount(p, actor, id);
        } catch {
          failed.push(id);
        }
      return {
        message: failed.length
          ? 'Review provider IDs ' + failed.join(', ')
          : 'All accounts imported',
      };
    }
    if (b.type === 'reserveCheck') {
      if (await db.collectionAccount.count({ where: { propertyId: p, customer: b.customer } })) {
        await db.$executeRaw`update collection_reserve set state='done',updated=now() where property_id=${p} and customer=${b.customer}`;
        return { ok: true };
      }
      throw new ConflictException(
        'Import the verified account first. Do not resubmit an uncertain creation.',
      );
    }
    if (b.type === 'delivery') {
      const a = await db.collectionAllocation.findFirstOrThrow({
        where: { propertyId: p, ref: b.ref, mode: 'terminal' },
      });
      const info = z.object({ terminal, event: z.string().min(1) }).safeParse(a.details);
      if (!info.success)
        throw new ConflictException('Waiting for event ID. Check the terminal before retrying.');
      const d = z
        .object({ delivered: z.boolean() })
        .parse(
          await gw.call(
            'terminal/' + info.data.terminal + '/event/' + encodeURIComponent(info.data.event),
          ),
        );
      if (d.delivered)
        await db.$executeRaw`update ps_delivery set status='delivered',updated=now() where property_id=${p} and ref=${b.ref} and status='sent'`;
      return {
        message: d.delivered
          ? 'Delivered to terminal. Await payment confirmation.'
          : 'Delivery not confirmed',
      };
    }
    if (b.type === 'presence') {
      const d = z
        .object({ online: z.boolean(), available: z.boolean() })
        .parse(await gw.call('terminal/' + b.terminal + '/presence'));
      return {
        message:
          b.terminal +
          ' · ' +
          (d.online ? 'Online' : 'Offline') +
          ' · ' +
          (d.available ? 'Available' : 'Unavailable'),
      };
    }
    throw new BadRequestException();
  }
}
