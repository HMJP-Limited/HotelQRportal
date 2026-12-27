import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Headers,
  Header,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { CollectionsService } from './collections.service.js';
import { active, context, event, poolSignature, type Version } from './distribution-ledger.js';
import {
  register,
  sync,
  payout,
  verifyBank,
  verifyPool,
  type Bank,
} from './distribution-provider.js';
import {
  schema,
  validate,
  calculate,
  selectProfile,
  requireValid,
  sample,
  staticShares,
  type Policy,
} from './distribution.js';
const reason = z.string().trim().min(5).max(250);
const version = z.int().nonnegative();
const ref = z.string().min(1).max(150);
const actions = z.discriminatedUnion('type', [
  z.object({ type: z.literal('propose'), config: schema, version, note: reason }),
  z.object({ type: z.literal('pause'), note: reason }),
  z.object({ type: z.enum(['approve', 'reject']), version, note: reason }),
  z.object({
    type: z.literal('bank'),
    bank: z.string().regex(/^\d{2,10}$/),
    code: z
      .string()
      .regex(/^ACCT_[a-zA-Z0-9]+$/)
      .optional(),
    number: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    name: z.string().trim().min(2).max(100).optional(),
  }),
  z.object({ type: z.literal('sync') }),
  z.object({ type: z.literal('schedule'), ref, to: ref, note: reason, due: z.string().datetime() }),
  z.object({ type: z.literal('poolCode'), config: schema, profile: ref }),
  z.object({
    type: z.enum(['request', 'release', 'hold', 'resolve', 'acknowledge', 'withdraw']),
    ref,
    to: ref,
    note: reason,
    amount: z.int().nonnegative().optional(),
  }),
]);
async function team(db: Prisma.TransactionClient, p: string) {
  return db.user.findMany({
    where: {
      status: 'active',
      roleAssignments: {
        some: {
          propertyId: p,
          outletId: null,
          role: { in: ['group_admin', 'property_admin', 'accountant'] },
        },
      },
    },
    select: { id: true, name: true },
  });
}
async function check(db: PrismaClient, p: string, c: Policy) {
  validate(c);
  const sites = await db.outlet.findMany({ where: { propertyId: p }, select: { id: true } });
  const users = await team(db, p);
  if (c.enabled)
    for (const profile of c.profiles) {
      if (profile.pool === 'dedicated')
        requireValid(
          c.pools.some((a) => a.profile === profile.id),
          'Bind at least one dedicated account before activation.',
        );
      const ids = [profile.remainder, ...profile.rules.filter((r) => r.enabled).map((r) => r.to)];
      requireValid(
        ids.every(
          (id) => id === 'hotel' || c.members.some((m) => m.id === id && m.status === 'active'),
        ),
        'Remove suspended beneficiaries from active rules.',
      );
    }
  requireValid(
    [...c.approvers, ...c.operators].every((id) => users.some((u) => u.id === id)),
    'Choose active hotel-wide finance administrators.',
  );
  requireValid(
    [...c.mappings.map((m) => m.outlet), ...c.members.flatMap((m) => m.outlets)].every(
      (id) => id === '*' || sites.some((o) => o.id === id),
    ),
    'Select outlets belonging to this hotel.',
  );
  const banks = await db.$queryRaw<
    { code: string; details: Bank }[]
  >`select * from ps_banks where property_id=${p}`;
  requireValid(
    c.members.every(
      (m) =>
        !m.bank ||
        banks.some(
          (b) => b.code === m.bank && (!c.enabled || m.status !== 'active' || b.details.verified),
        ),
    ),
    'Verify active bank destinations before enabling.',
  );
  return banks;
}
export async function distributionReport(
  db: Prisma.TransactionClient,
  p: string,
  ids: string[],
  start: Date,
  end: Date,
) {
  return db.$queryRaw<
    {
      day: string;
      recipient: string;
      outlet: string;
      state: string;
      net: number;
      gross: number;
      fee: number;
      volume: number;
      issue: boolean;
      route: string;
      transfer: number;
    }[]
  >`select to_char(d.paid at time zone h."timeZone",'YYYY-MM-DD') as day,e->>'name' recipient,o."nameI18n"->>'en' outlet,l.state, d.plan->>'route' as route,d.issue is not null issue,
 sum(l.amount)::float8 net,sum((d.plan->'amounts'->>l.recipient)::int)::float8 gross,sum((d.plan->'charges'->>l.recipient)::int)::float8 fee,count(*)::int volume,sum(coalesce(l.transfer_fee,0))::float8 transfer
 from ps_plans d join ps_lines l using(ref) join properties h on h.id=d.property_id join outlets o on o.id=d.outlet
 cross join lateral (select x e from jsonb_array_elements(d.plan->'entries') x where x->>'id'=l.recipient limit 1) a
 where d.property_id=${p} and d.outlet=any(${ids}::text[]) and d.paid>=${start} and d.paid<${end}
 group by 1,2,3,4,5,6 order by 1 desc,2`;
}
@Controller('api/v1/admin/properties/:id/distribution')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin', 'property_admin', 'accountant')
export class DistributionController {
  constructor(
    private db: PrismaClient,
    private service: CollectionsService,
    private auth: AuthService,
  ) {}
  private async access(p: string, a: StaffUserData) {
    const v = await active(this.db, p);
    const roles = a.roles.filter((r) => r.propertyId === p && !r.outletId);
    const owner = roles.some((r) => r.role === 'group_admin');
    const operator = owner || !!v?.config.operators.includes(a.id),
      approver = owner || !!v?.config.approvers.includes(a.id);
    if (
      a.lockedStation ||
      !roles.length ||
      !(operator || approver) ||
      !(await team(this.db, p)).some((u) => u.id === a.id)
    )
      throw new ForbiddenException();
    return { v, owner, operator, approver };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async dashboard(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    const access = await this.access(p, a);
    const { timeZone } = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    const offset = Math.trunc(Math.max(0, Math.min(100000, Number(page) || 0))) * 100;
    const end = to ? new Date(to) : new Date(),
      start = from ? new Date(from) : new Date(+end - 30 * 86400000);
    requireValid(+end > +start && +end - +start <= 370 * 86400000, 'Choose up to 370 days');
    const outlets = await this.db.outlet.findMany({
      where: { propertyId: p },
      select: { id: true, nameI18n: true },
    });
    const banks = await this.db
      .$queryRaw`select code,details-'hash'-'recipient' details from ps_banks where property_id=${p} order by created desc`;
    const accounts = await this.db
      .$queryRaw`select c.id,c.status,c.bank,right(c.number,4) as last,b.code from collection_accounts c left join ps_bindings b on b.account_id=c.id where c."propertyId"=${p} and c."memberId" is null`;
    const versions = await this.db.$queryRaw<
      Version[]
    >`select * from ps_policies where property_id=${p} order by version desc limit 40`;
    const history = await this.db
      .$queryRaw`select id::text,actor,action,subject,note,created from ps_events where property_id=${p} order by id desc limit 300`;
    const rows = await this.db
      .$queryRaw`select d.ref,d.amount,d.fee,d.channel,d.plan,d.paid,d.version,d.issue,d.recovered,d.created,o.number,t."providerRef" as reference,
 (select json_agg(l) from ps_lines l where l.ref=d.ref) as lines from ps_plans d join orders o on d.order_id=o.id left join payments t on t.id=d.payment_id where d.property_id=${p} and coalesce(d.paid,d.created)>=${start} and coalesce(d.paid,d.created)<${end} order by coalesce(d.paid,d.created) desc,d.ref limit 101 offset ${offset}`;
    return {
      ...access,
      user: a.id,
      timeZone,
      versions,
      history,
      banks,
      accounts,
      outlets,
      users: await team(this.db, p),
      rows,
      report: await distributionReport(
        this.db,
        p,
        outlets.map((r) => r.id),
        start,
        end,
      ),
    };
  }
  @Post('preview')
  async preview(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body() body: unknown,
  ) {
    await this.access(p, a);
    const data = z
      .object({
        config: schema,
        input: sample,
        history: z.object({ from: z.iso.datetime(), to: z.iso.datetime() }).optional(),
      })
      .safeParse(body);
    requireValid(data.success, 'Check simulator values and configuration.');
    const { config, input, history } = data.data;
    validate(config);
    const { timeZone } = await this.db.property.findUniqueOrThrow({
      where: { id: p },
      select: { timeZone: true },
    });
    if (!history) {
      const profile = selectProfile(config, input.outlet);
      requireValid(profile, 'Map this outlet to a profile first.');
      return calculate(config, profile, input, timeZone);
    }
    const from = new Date(history.from),
      to = new Date(history.to);
    requireValid(+to > +from && +to - +from <= 370 * 86400000, 'Select up to 370 days.');
    const results: Record<string, number> = {},
      usage: Record<string, number> = {};
    let count = 0,
      failed = 0,
      unmapped = 0;
    const orders = await this.db.order.findMany({
      where: {
        propertyId: p,
        currency: 'NGN',
        outletId: input.outlet,
        isSynthetic: false,
        status: { notIn: ['cancelled', 'voided', 'refunded', 'cart_pending', 'expired'] },
        paymentMethod: { notIn: ['owner_internal', 'room_charge'] },
        totalMinor: { gt: 0 },
        placedAt: { gte: from, lt: to },
      },
      select: { placedAt: true, id: true, totalMinor: true },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
      take: 1001,
    });
    requireValid(orders.length <= 1000, 'Limit the simulation to 1,000 orders at a time.');
    for (const o of orders) {
      const { x } = await context(this.db, p, o.id, o.totalMinor, input.channel, input.surface);
      const profile = selectProfile(config, x.outlet);
      if (!profile) {
        unmapped++;
        continue;
      }
      try {
        const plan = calculate(
          config,
          profile,
          { ...x, date: o.placedAt.toISOString() },
          timeZone,
          usage,
        );
        for (const e of plan.entries) {
          results[e.id] = (results[e.id] ?? 0) + e.amount;
          for (const k of [e.ruleKey, e.memberKey]) if (k) usage[k] = (usage[k] ?? 0) + e.amount;
        }
        count++;
      } catch {
        failed++;
      }
    }
    return { count, failed, unmapped, results };
  }
  private async nomination(p: string, a: StaffUserData) {
    if (a.lockedStation || !(await team(this.db, p)).some((u) => u.id === a.id)) return;
    const [proposal] = await this.db.$queryRaw<
      Version[]
    >`select * from ps_policies where property_id=${p} and status='pending'`;
    if (
      proposal?.author !== a.id &&
      proposal?.config.approvers.includes(a.id) &&
      (await this.db.roleAssignment.count({
        where: { propertyId: p, userId: proposal.author, role: 'group_admin', outletId: null },
      }))
    )
      return proposal;
  }
  @Get('review')
  @Header('Cache-Control', 'private, no-store')
  async reviews(@Param('id', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    const nominated = await this.nomination(p, a);
    if (nominated) return { pending: nominated, operator: false, approver: true, requests: [] };
    const { operator, approver } = await this.access(p, a);
    const [pending] = await this.db.$queryRaw<
      Version[]
    >`select * from ps_policies where property_id=${p} and status='pending'`;
    const requests = await this.db
      .$queryRaw`select l.ref,l.state,l.amount,l.recipient,l.maker,b.details->>'name' as name,b.details->>'last' as last,o.number from ps_lines l join ps_plans d using(ref) join orders o on o.id=d.order_id join ps_banks b on b.property_id=d.property_id and b.code=(select e->>'bank' from jsonb_array_elements(d.plan->'entries') e where e->>'id'=l.recipient limit 1) where d.property_id=${p} and d.issue is null and l.state in ('due','requested') order by l.updated limit 300`;
    return { pending, requests, operator, approver };
  }

  @Post()
  async action(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body() body: unknown,
  ) {
    const requested = actions.safeParse(body);
    const nominee =
      requested.success && ['approve', 'reject'].includes(requested.data.type)
        ? await this.nomination(p, a)
        : undefined;
    const { v, owner, operator, approver } = nominee
      ? { v: await active(this.db, p), owner: false, operator: false, approver: true }
      : await this.access(p, a);
    if (
      nominee &&
      (!requested.success ||
        !('version' in requested.data) ||
        requested.data.version !== nominee.version)
    )
      throw new ForbiddenException();
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm distribution changes with MFA.' },
      });
    const data = requested;
    if (!data.success)
      throw new BadRequestException(data.error.issues[0]?.message ?? 'Check settings');
    const b = data.data;
    if (
      ['approve', 'reject', 'release', 'resolve', 'schedule'].includes(b.type)
        ? !approver
        : !operator
    )
      throw new ForbiddenException();
    const gateway = () => this.service.gateway(p);
    if (b.type === 'bank')
      return register(this.db, await gateway(), p, a.id, b.bank, b.code, b.number, b.name);
    if (b.type === 'sync') {
      await sync(this.db, p, await gateway());
      await event(this.db, p, a.id, 'sync', p, 'Manual reconciliation');
      return { ok: true };
    }
    if (b.type === 'poolCode') {
      await check(this.db, p, b.config);
      const profile = b.config.profiles.find((q) => q.id === b.profile);
      requireValid(profile, 'Select a profile');
      const gw = await gateway();
      const code = z.object({ split_code: z.string(), active: z.literal(true) }).parse(
        await gw.call('split', {
          name: profile.name + ' ' + Date.now(),
          currency: 'NGN',
          type: 'percentage',
          bearer_type: 'account',
          subaccounts: staticShares(b.config, profile),
        }),
      );
      await event(this.db, p, a.id, 'created code', code.split_code, profile.name);
      return code;
    }
    if (b.type === 'schedule') {
      const due = new Date(b.due);
      requireValid(
        v?.config.enabled && +due > Date.now() + 60000 && +due < Date.now() + 30 * 86400000,
        'Choose a time in the next 30 days with distribution enabled.',
      );
      await this.db.$transaction(async (tx) => {
        const n =
          await tx.$executeRaw`update ps_lines l set state='scheduled',checker=${a.id},updated=now() from ps_plans d where d.ref=l.ref and d.property_id=${p} and d.issue is null and d.recovered=0 and l.ref=${b.ref} and l.recipient=${b.to} and l.state='requested' and l.maker<>${a.id}`;
        requireValid(n === 1, 'Check the payout and independent approval.');
        await tx.$executeRaw`insert into ps_payout_queue(property_id,ref,recipient,actor,due,state,version) values(${p},${b.ref},${b.to},${a.id},${due},'scheduled',${v.version}) on conflict(property_id,ref,recipient) do update set actor=excluded.actor,version=excluded.version,due=excluded.due,state='scheduled',updated=now()`;
        await event(tx, p, a.id, 'payout scheduled', b.ref, b.to + ' ' + b.due + ' ' + b.note);
      });
      return { ok: true };
    }
    if (b.type === 'release') {
      await payout(this.db, await gateway(), p, a.id, b.ref, b.to, b.note, v?.version);
      return { ok: true };
    }
    if (b.type === 'propose') {
      await check(this.db, p, b.config);
      if (
        !owner &&
        JSON.stringify([b.config.operators, b.config.approvers]) !==
          JSON.stringify([v?.config.operators, v?.config.approvers])
      )
        throw new ForbiddenException();
    }
    if (b.type === 'approve') {
      const [draft] = await this.db.$queryRaw<
        Version[]
      >`select * from ps_policies where property_id=${p} and version=${b.version} and status='pending'`;
      requireValid(
        draft && draft.author !== a.id,
        'A second authorised person must approve this version.',
      );
      const c = draft.config;
      const banks = await check(this.db, p, c);
      if (c.enabled) {
        const gw = await gateway();
        for (const m of c.members)
          if (m.bank && m.status === 'active')
            await verifyBank(gw, m.bank, banks.find((q) => q.code === m.bank)!.details);
        await verifyPool(this.db, gw, p, c);
      }
    }
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`select 1 from properties where id=${p} for update`;
      const [latest] = await tx.$queryRaw<
        Version[]
      >`select * from ps_policies where property_id=${p} order by version desc limit 1`;
      if ((await active(tx, p))?.version !== v?.version)
        throw new BadRequestException('Configuration changed. Refresh.');
      if (b.type === 'propose' || b.type === 'pause') {
        if (b.type === 'propose')
          requireValid(
            b.version === (latest?.version ?? 0) && latest?.status !== 'pending',
            'Refresh and review the pending version first.',
          );
        const n = (latest?.version ?? 0) + 1;
        const pause = b.type === 'pause';
        const c = pause ? { ...schema.parse(v?.config ?? {}), enabled: false } : b.config;
        if (pause)
          await tx.$executeRaw`update ps_policies set status='suspended' where property_id=${p} and status in ('pending','active')`;
        await tx.$executeRaw`insert into ps_policies(property_id,version,config,author,status) values(${p},${n},${JSON.stringify(c)}::jsonb,${a.id},${pause ? 'active' : 'pending'})`;
        await event(tx, p, a.id, b.type, String(n), b.note);
      } else if (b.type === 'approve' || b.type === 'reject') {
        requireValid(
          latest?.status === 'pending' && latest.version === b.version,
          'Version already reviewed.',
        );
        if (b.type === 'approve') {
          if (latest.config.enabled)
            for (const r of latest.config.pools) {
              const signature = poolSignature(latest.config, r.profile);
              await tx.$queryRaw`select id from collection_accounts where id=${r.account} and "propertyId"=${p} for update`;
              const ok =
                await tx.$executeRaw`insert into ps_bindings(property_id,account_id,signature,code)
 select ${p},id,${signature},${r.code} from collection_accounts c where c."propertyId"=${p} and c.id=${r.account} and c."memberId" is null and not exists(select from collection_allocations a where a."accountId"=c.id)
 on conflict(account_id) do update set signature=excluded.signature,code=excluded.code where ps_bindings.signature='pending' and ps_bindings.property_id=excluded.property_id`;
              if (!ok) {
                const [found] =
                  (await tx.$queryRaw`select 1 from ps_bindings where property_id=${p} and account_id=${r.account} and signature=${signature} and code=${r.code}`) as unknown[];
                requireValid(
                  found,
                  'Existing accounts cannot be repurposed. Bind a fresh dedicated account.',
                );
              }
            }
          await tx.$executeRaw`update ps_policies set status='retired' where property_id=${p} and status='active'`;
        }
        await tx.$executeRaw`update ps_policies set status=${b.type === 'approve' ? 'active' : 'rejected'},reviewer=${a.id},decided=now() where property_id=${p} and version=${b.version}`;
        await event(tx, p, a.id, b.type, String(b.version), b.note);
      } else if ('ref' in b) {
        let n = 0;
        if (b.type === 'withdraw') {
          await tx.$executeRaw`update ps_payout_queue set state='cancelled',updated=now() where property_id=${p} and ref=${b.ref} and recipient=${b.to} and state in ('scheduled','blocked')`;
          await tx.$executeRaw`update ps_lines l set state='requested' from ps_plans d where d.ref=l.ref and d.property_id=${p} and l.ref=${b.ref} and l.recipient=${b.to} and l.state='scheduled'`;
        }
        if (b.type === 'request' || b.type === 'withdraw') {
          n =
            await tx.$executeRaw`update ps_lines l set state=${b.type === 'request' ? 'requested' : 'due'},maker=${a.id},updated=now() from ps_plans d where d.ref=l.ref and d.property_id=${p} and d.issue is null and d.recovered=0 and l.ref=${b.ref} and l.recipient=${b.to} and l.state=${b.type === 'request' ? 'due' : 'requested'}`;
        } else if (b.type === 'hold') {
          n =
            await tx.$executeRaw`update ps_plans set issue=${'Hold by ' + a.id + ' ' + b.note} where property_id=${p} and ref=${b.ref} and issue is null`;
        } else if (b.type === 'resolve') {
          n =
            await tx.$executeRaw`update ps_plans set issue=case when issue like 'Hold by %' or issue like 'charge.dispute%' then null else 'Recovery recorded • payout blocked' end,recovered=${b.amount ?? 0} where property_id=${p} and ref=${b.ref} and issue is not null and ${b.amount ?? 0}<=amount and issue not like 'Recovery recorded%' and issue not like 'Processing fee%' and issue not like 'Fee allocation%'`;
        } else if (b.type === 'acknowledge') {
          n =
            await tx.$executeRaw`update ps_lines l set state='reviewed',evidence=${b.note} from ps_plans d where l.ref=d.ref and d.property_id=${p} and l.ref=${b.ref} and l.recipient=${b.to} and l.state in ('failed','variance')`;
        }
        requireValid(n, 'Refresh this transaction before continuing.');
        await event(tx, p, a.id, b.type, b.ref, b.to + ' ' + b.note + ' ' + (b.amount ?? ''));
      }
      return { ok: true };
    });
  }
}
