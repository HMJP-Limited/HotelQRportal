import { finishBalanced } from './shift-completion.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import { BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import type { PrismaClient, StaffShift } from '@prisma/client';
import { z } from 'zod';
import { directorScope } from '../manager/director-policy.js';
import { summary, outletSelect } from '../finance/pos-summary.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import type { ReportMail } from './report-mail.js';
import { Temporal } from '@js-temporal/polyfill';

export const preferences = z
  .object({
    employee: z.boolean(),
    recipients: z.array(z.string().uuid()).max(100),
    revision: z.int().nonnegative(),
  })
  .strict();
type Settings = z.infer<typeof preferences>;
const leads = ['group_admin', 'property_admin', 'manager'];
type Role = { role: string; outletId: string | null };
const visible = { roleAssignments: { none: { role: 'group_admin' } } };
async function access(db: PrismaClient, p: string, u: string, email = false) {
  const roles = await db.roleAssignment.findMany({
    where: { propertyId: p, userId: u },
    select: { role: true, outletId: true },
  });
  if (!roles.length) throw new ForbiddenException();
  const admin = roles.some((r) => !r.outletId && leads.slice(0, 2).includes(r.role));
  let managers: Role[] = roles.filter(
    (r) => leads.includes(r.role) || (!email && ['accountant', 'hotel_manager'].includes(r.role)),
  );
  if (!email && roles.some((r) => r.role === 'supervisor')) {
    const grants = await db.$queryRaw<
      { outlet: string | null }[]
    >`select g.outlet_id as outlet from staff_effective_grants g join role_assignments a on a.id=g.assignment_id and g.role=a.role and g.user_id=a."userId" and g.property_id=a."propertyId" and g.outlet_id is not distinct from a."outletId" join users u on u.id=a."userId" where (a."outletId" is null or exists(select 1 from outlets where id=a."outletId" and status='active' and "propertyId"=${p})) and u.status='active' and a."propertyId"=${p} and a."userId"=${u} and a.role='supervisor' and coalesce(a.scope,'')<>'unassigned' and 'shifts.history'=ANY(g.tasks)`;
    managers.push(...grants.map((g) => ({ role: 'supervisor', outletId: g.outlet })));
  }
  if (roles.some((r) => r.role === 'director')) {
    const { config } = await directorScope(db, p, u);
    if (
      !config.grants.includes('ranking') ||
      !config.grants.includes('finance') ||
      (email && !config.grants.includes('email'))
    )
      throw new ForbiddenException('Director staff performance and financial access required.');
    managers = roles;
  }
  return {
    admin,
    roles,
    managers,
    all: managers.some((r) => !r.outletId),
    ids: managers.flatMap((r) => r.outletId ?? []),
  };
}
async function settings(db: PrismaClient, p: string) {
  const [row] = await db.$queryRaw<
    Settings[]
  >`select employee,recipients,revision from shift_mail_policy where property_id=${p}`;
  return row ?? { employee: false, recipients: [], revision: 0 };
}
const people = (db: PrismaClient, p: string) =>
  db.user.findMany({
    where: {
      status: 'active',
      roleAssignments: { some: { propertyId: p, role: { in: [...leads, 'director'] } } },
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
export async function configure(db: PrismaClient, p: string, u: string, b: Settings) {
  const rights = await access(db, p, u);
  if (!rights.admin) throw new ForbiddenException();
  const valid = await people(db, p);
  if (!b.recipients.every((id) => valid.some((a) => a.id === id)))
    throw new BadRequestException('Select authorised staff.');
  await db.$transaction(async (tx) => {
    const n =
      b.revision === 0
        ? await tx.$executeRaw`insert into shift_mail_policy(property_id,employee,recipients) values(${p},${b.employee},${b.recipients}::text[]) on conflict do nothing`
        : await tx.$executeRaw`update shift_mail_policy set employee=${b.employee},recipients=${b.recipients}::text[],revision=revision+1,changed=now() where property_id=${p} and revision=${b.revision}`;
    if (!n) throw new ConflictException('Settings changed. Refresh first.');
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorId: u,
        actorType: 'staff',
        action: 'shift.email.settings',
        targetId: p,
        targetType: 'property',
        after: b,
      },
    });
  });
  return settings(db, p);
}
const member = { id: true, name: true } as const;
export async function shiftHistory(db: PrismaClient, p: string, u: string, query: unknown) {
  const parsed = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      from: z.string().date().optional(),
      to: z.string().date().optional(),
      employee: z.string().uuid().optional(),
      outlet: z.string().uuid().optional(),
    })
    .safeParse(query);
  if (!parsed.success) throw new BadRequestException();
  const { employee, page, from, to, outlet } = parsed.data;
  const rights = await access(db, p, u);
  const { timeZone } = await db.property.findUniqueOrThrow({
    where: { id: p },
    select: { timeZone: true },
  });
  const midnight = (v: string, days: number) =>
    new Date(Temporal.PlainDate.from(v).add({ days }).toZonedDateTime(timeZone).epochMilliseconds);
  const where = {
    propertyId: p,
    status: { not: 'cancelled' },
    user: visible,
    startsAt: {
      gte: from ? midnight(from, 0) : undefined,
      lt: to ? midnight(to, 1) : undefined,
      lte: new Date(),
    },
    ...(!rights.all && { OR: [{ userId: u }, { outletId: { in: rights.ids } }] }),
    ...(employee && { userId: employee }),
    ...(outlet && { outletId: outlet }),
  };
  const [rows, count, team] = await Promise.all([
    db.staffShift.findMany({
      where,
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      take: 30,
      skip: (page - 1) * 30,
      select: {
        id: true,
        user: { select: member },
        role: true,
        startsAt: true,
        endsAt: true,
        status: true,
        outlet: { select: { nameI18n: true } },
        extensions: { select: { status: true } },
      },
    }),
    db.staffShift.count({ where }),
    db.staffShift.findMany({
      where: { ...where, userId: undefined },
      distinct: ['userId'],
      select: { user: { select: member } },
    }),
  ]);
  const runs = rows.length
    ? await db.$queryRaw<{ id: string; firstRun: Date; lastRun: Date; outstanding: number }[]>`
    select s.id,r.issued as "firstRun",coalesce((r.detail->'latest'->>'issued')::timestamptz,r.issued) as "lastRun",
    (coalesce(r.detail->'latest',r.detail)->'totals'->>'outstanding')::double precision as outstanding
    from shift_report r join staff_shifts s on s.id=r.shift_id and s."propertyId"=r.property_id
      and s."userId"=r.staff_id and s."startsAt"=r.starts and s."endsAt"=r.ends and coalesce(s."outletId",'*')=r.scope
    where r.property_id=${p} and s.id=any(${rows.map((row) => row.id)}::text[])`
    : [];
  const byShift = new Map(runs.map((run) => [run.id, run]));
  return {
    rows: rows.map((row) => ({ ...row, ...byShift.get(row.id) })),
    count,
    team: team.map((t) => t.user),
    timeZone,
    ...(rights.admin && { settings: await settings(db, p), people: await people(db, p) }),
  };
}
async function compute(db: PrismaClient, s: StaffShift, end = s.endsAt) {
  return db.$transaction((tx) => closingSnapshot(tx, s, end), {
    isolationLevel: 'RepeatableRead',
    timeout: 45000,
  });
}
export async function closingSnapshot(
  db: import('@prisma/client').Prisma.TransactionClient,
  s: StaffShift,
  end = s.endsAt,
) {
  const sites = await db.outlet.findMany({
    where: { propertyId: s.propertyId, ...(s.outletId && { id: s.outletId }) },
    select: outletSelect,
  });
  if (!sites.length) throw new ForbiddenException();
  const data = await summary(db, sites, {
    start: s.startsAt,
    end,
    operator: s.userId,
    staffShiftId: s.id,
    scope: 'mine_all',
    timed: true,
  });
  const { property, operator, zone, currency, totals, items, issued } = data;
  return {
    property,
    operator,
    zone,
    currency,
    totals,
    items,
    issued,
    bills: data.bills.map(
      ({
        number,
        at,
        paidAt,
        postedAt,
        clockState,
        status,
        due,
        amount,
        outlet,
        method,
        dailyNumber,
        destination,
        split,
        splitSource,
        splitSourceId,
      }) => ({
        split,
        splitSource,
        splitSourceId,
        dailyNumber,
        destination,
        number,
        at,
        paidAt,
        postedAt,
        clockState,
        status,
        due,
        amount,
        outlet,
        method,
      }),
    ),
    receipts: data.receipts.map(({ number, at, method, amount }) => ({
      number,
      at,
      method,
      amount,
    })),
  };
}
export async function detail(
  db: PrismaClient,
  p: string,
  u: string,
  id: string,
  mail = false,
  preview = false,
) {
  const [s, r] = await Promise.all([
    db.staffShift.findFirst({
      where: { id, propertyId: p, user: visible, status: { not: 'cancelled' } },
    }),
    access(db, p, u, mail),
  ]);
  if (!s || !(r.all || s.userId === u || (s.outletId && r.ids.includes(s.outletId))))
    throw new ForbiddenException();
  if (
    s.userId === u &&
    !r.roles.some((a) => !a.outletId || a.outletId === s.outletId) &&
    s.outletId
  )
    throw new ForbiddenException();
  const now = Date.now();
  if (+s.startsAt > now) throw new ForbiddenException();
  const early =
    +s.endsAt + 3600000 > now &&
    (+s.endsAt > now ||
      !(await db.auditLog.count({
        where: {
          propertyId: p,
          targetId: s.id,
          action: 'staff_shift.ended_now',
          after: { path: ['endsAt'], equals: s.endsAt.toISOString() },
        },
      })));
  if (early && (!preview || mail))
    throw new ConflictException('Report available one hour after shift end.');
  const scope = s.outletId ?? '*';
  type Snapshot = Awaited<ReturnType<typeof compute>>;
  const get = async () =>
    (
      await db.$queryRaw<
        {
          firstRun: Date;
          detail: Snapshot;
          completion: { completed: number; remaining: number; checked: string } | null;
          correction: string | null;
          lastRun: Date;
        }[]
      >`
    select detail->'completion' as completion,detail->>'correction' as correction,issued as "firstRun",coalesce(detail->'latest',detail) as detail,
      coalesce((detail->'latest'->>'issued')::timestamptz,issued) as "lastRun"
    from shift_report where property_id=${p} and shift_id=${id} and staff_id=${s.userId}
      and starts=${s.startsAt} and ends=${s.endsAt} and scope=${scope}`
    )[0];
  let stored = early ? undefined : await get();
  if (!early && !stored) {
    const snapshot = await compute(db, s);
    await db.$executeRaw`insert into shift_report(property_id,shift_id,staff_id,starts,ends,scope,detail)
      values(${p},${id},${s.userId},${s.startsAt},${s.endsAt},${scope},${JSON.stringify(snapshot)}::jsonb) on conflict do nothing`;
    stored = await get();
  } else if (
    stored &&
    (stored.correction || (stored.detail.totals.outstanding > 0 && +stored.lastRun <= now - 30000))
  ) {
    // Keep the issued snapshot unchanged, replace just the rolling result. A slower
    // worker must not overwrite a later run or reopen a balanced report.
    const fresh = await compute(db, s);
    await db.$executeRaw`update shift_report set detail=jsonb_set(detail-'correction'-'completion','{latest}',${JSON.stringify(fresh)}::jsonb)
      where property_id=${p} and shift_id=${id} and staff_id=${s.userId} and scope=${scope}
      and starts=${s.startsAt} and ends=${s.endsAt}
      and (detail->>'correction') is not distinct from ${stored.correction}::text
      and date_trunc('milliseconds',coalesce((detail->'latest'->>'issued')::timestamptz,issued))=${stored.lastRun}`;
    stored = await get();
  }
  const data = early ? await compute(db, s, new Date(Math.min(now, +s.endsAt))) : stored?.detail;
  if (
    !data ||
    !(await db.staffShift.count({
      where: {
        id,
        propertyId: p,
        userId: s.userId,
        updatedAt: s.updatedAt,
        status: { not: 'cancelled' },
      },
    }))
  )
    throw new ConflictException('Shift changed. Refresh first.');
  const deliveries = r.admin
    ? await db.$queryRaw<
        { name: string; state: string }[]
      >`select u.name,m.state from shift_report_mail m join users u on u.id=m.recipient where m.property_id=${p} and m.shift_id=${id} and m.ends=${s.endsAt}`
    : [];
  // Keep issued snapshots immutable. Load names only for whole-property reviewers,
  // for this report's orders, never for an employee or an email digest.
  const numbers =
    r.all && !mail
      ? Array.from(new Set([...data.bills, ...data.receipts].map((x) => x.number)))
      : [];
  const parties = numbers.length
    ? await db.$queryRaw<{ number: string; sellers: string[]; collectors: string[] }[]>`
    select o.number,
      array(select distinct u.name from users u where u.id in (
        select x.staff_id from split_sales x where x.order_id=o.id
          and exists (select from order_items i where i."orderId"=o.id and i.id=any(x.line_ids) and i.status<>'voided')
        union all
        select coalesce(a."staffId",e."actorId") from order_events e
          left join order_attributions a on a."orderId"=o.id and a."propertyId"=o."propertyId"
          where e."orderId"=o.id and e.revision=1 and e."actorType"='staff'
            and not exists(select from split_sales x where x.order_id=o.id)
      ) and not exists(select from role_assignments ra where ra."userId"=u.id and ra.role='group_admin')
      order by u.name) as sellers,
      array(select distinct u.name from users u where u.id in (
        select l."actorId" from audit_logs l join payments t on t."orderId"=o.id and t.id=l.after->>'paymentId'
        where l."targetId"=o.id and l."targetType"='order' and l."propertyId"=o."propertyId"
          and l.action='manual.payment.confirmed' and t.status='captured' and l."createdAt"<=${new Date(data.issued)}
        union all select c."collectorId" from cash_collections c where c."orderId"=o.id and c."collectedAt"<=${new Date(data.issued)}
      ) and not exists(select from role_assignments ra where ra."userId"=u.id and ra.role='group_admin')
      order by u.name) as collectors
    from active_orders o where o."propertyId"=${p} and not o."isSynthetic" and o.number=any(${numbers}::text[])`
    : [];
  return {
    ...data,
    parties,
    completion: stored?.completion,
    losses: await db.$queryRaw<
      {
        at: Date;
        outlet: string;
        name: string;
        sku: string;
        quantity: number;
        unit: string;
        reason: string;
        actor: string;
        deducted: boolean;
      }[]
    >`
    select l.recorded_at as at, o."nameI18n"->>'en' as outlet,l.name,l.sku,l.quantity,l.unit,l.reason,u.name as actor,l.movement_id is not null as deducted
    from duty_stock_losses l join users u on u.id=l.recorded_by join outlets o on o.id=l.outlet_id
    where l.property_id=${p} and l.shift_id=${id} and l.staff_id=${s.userId} and (${r.all || s.userId === u} or l.outlet_id=any(${r.ids}::text[])) order by l.recorded_at desc`,
    live: early,
    firstRun: stored?.firstRun ?? null,
    lastRun: stored?.lastRun ?? null,
    starts: s.startsAt,
    ends: s.endsAt,
    deliveries,
  };
}
// Never send historical mail on opt-in. Claim each delivery once, including uncertain responses.
export async function shiftDigests(
  db: PrismaClient,
  mail: Pick<ReportMail, 'send'>,
  now: Date,
  loyalty?: Pick<LoyaltyService, 'awardOrder'>,
) {
  const due = new Date(+now - 3600000);
  const rows = await db.$queryRaw<
    { id: string; p: string; userId: string; endsAt: Date; outletId: string | null }[]
  >`select s.id,s."propertyId" p,s."userId",s."endsAt",s."outletId" from staff_shifts s join users u on u.id=s."userId"
 where s.status<>'cancelled' and s."endsAt"<=${due}
 and not exists(select from role_assignments a where a."userId"=s."userId" and a.role='group_admin')
 and exists(select from role_assignments a where a."userId"=s."userId" and a."propertyId"=s."propertyId" and (s."outletId" is null or a."outletId" is null or a."outletId"=s."outletId"))
 and not exists(select from shift_report r where r.property_id=s."propertyId" and r.shift_id=s.id and r.ends=s."endsAt" and r.starts=s."startsAt" and r.staff_id=s."userId" and r.scope=coalesce(s."outletId",'*'))
 order by s."endsAt" limit 25`;
  for (const row of rows)
    await runWithTenantScope([row.p], async () => {
      try {
        await detail(db, row.p, row.userId, row.id);
      } catch {
        /* A former employee may no longer have a reporting role. */
      }
    });
  // This queue is independent of the 24-hour mail window. Match the exact
  // shift revision so an extension cannot settle the earlier cutoff.
  const open = await db.$queryRaw<{ p: string; id: string; userId: string }[]>`
    select r.property_id p,s.id,s."userId" from shift_report r join staff_shifts s
      on r.property_id=s."propertyId" and s.id=r.shift_id and s."userId"=r.staff_id
      and s."startsAt"=r.starts and s."endsAt"=r.ends and coalesce(s."outletId",'*')=r.scope
    where s.status<>'cancelled' and r.ends<=${due}
      and (r.detail ? 'correction' or (coalesce(r.detail->'latest',r.detail)->'totals'->>'outstanding')::numeric>0)
      and coalesce((r.detail->'latest'->>'issued')::timestamptz,r.issued)<=${new Date(+now - 60000)}
      and not exists(select from role_assignments a where a."userId"=s."userId" and a.role='group_admin')
      and exists(select from role_assignments a where a."userId"=s."userId" and a."propertyId"=s."propertyId" and (s."outletId" is null or a."outletId" is null or a."outletId"=s."outletId"))
    order by coalesce((r.detail->'latest'->>'issued')::timestamptz,r.issued) limit 25`;
  for (const row of open)
    await runWithTenantScope([row.p], async () => {
      try {
        await detail(db, row.p, row.userId, row.id);
      } catch {
        /* Retry after transient errors. */
      }
    });
  await finishBalanced(db, due, loyalty);
  const queue = await db.$queryRaw<
    {
      p: string;
      id: string;
      ends: Date;
      staff: string;
      recipient: string;
      scope: string;
      revision: number;
    }[]
  >`select r.property_id p,r.shift_id id,r.ends,r.staff_id staff,a.recipient,r.scope,c.revision
 from shift_report r join shift_mail_policy c using(property_id) join staff_shifts s on s.id=r.shift_id and s."endsAt"=r.ends and s."startsAt"=r.starts and s."userId"=r.staff_id and coalesce(s."outletId",'*')=r.scope
 cross join lateral unnest(case when c.employee then array_append(c.recipients,r.staff_id) else c.recipients end) a(recipient)
 where s.status<>'cancelled' and r.ends<=${due} and r.ends>${new Date(+due - 86400000)} and c.changed at time zone 'UTC' <=r.ends+interval '1 hour'
 and not exists(select from shift_report_mail m where m.property_id=r.property_id and m.shift_id=r.shift_id and m.ends=r.ends and m.recipient=a.recipient) limit 50`;
  for (const { p, id, ends, recipient, scope, revision } of queue)
    await runWithTenantScope([p], async () => {
      const claim =
        await db.$executeRaw`insert into shift_report_mail(property_id,shift_id,ends,recipient,state) values(${p},${id},${ends},${recipient},'Checking') on conflict do nothing`;
      if (!claim) return;
      let state = 'Blocked';
      try {
        const person = await db.user.findFirst({
          where: { id: recipient, status: 'active' },
          select: { email: true },
        });
        const preference = await db.reportRecipient.findUnique({
          where: { propertyId_userId: { propertyId: p, userId: recipient } },
        });
        const channel = await db.reportEmailChannel.findUnique({ where: { propertyId: p } });
        if (
          !channel?.enabled ||
          !channel.testedAt ||
          channel.testedRevision !== channel.revision ||
          !person ||
          !preference?.emailEnabled ||
          !preference.emailVerifiedAt ||
          preference.revokedAt ||
          preference.suppressedReason ||
          preference.verifiedEmail !== person.email ||
          (preference.outletIds.length && !preference.outletIds.includes(scope))
        )
          return;
        const d = await detail(db, p, recipient, id, true);
        if (+d.ends !== +ends || (await settings(db, p)).revision !== revision) return;
        const when = (date: Date) => date.toLocaleString('en-GB', { timeZone: d.zone });
        const body = [
          d.property,
          'Shift report · ' + d.operator,
          when(d.starts) + ' – ' + when(ends) + ' · ' + d.zone,
          'Reference ' + id,
          'Orders ' + d.totals.orders,
          'Cancelled ' + d.totals.cancelled,
          ...Object.entries(d.totals)
            .filter(([k]) => !['orders', 'cancelled'].includes(k))
            .map(([k, v]) => k.toUpperCase() + ' · ' + d.currency + ' ' + (v / 100).toFixed(2)),
          'Sign in to Shift reports for order, item and collection details.',
        ];
        state = 'Unconfirmed';
        await mail.send(
          channel,
          person.email,
          'Shift report · ' + when(ends),
          body.join('\n'),
          '<hotelqr-report-shift-' +
            id +
            '-' +
            +ends +
            '-' +
            recipient +
            '@' +
            channel.fromEmail.split('@')[1] +
            '>',
        );
        state = 'Accepted';
      } catch {
        /* Preserve uncertain provider outcomes for review. */
      } finally {
        await db.$executeRaw`update shift_report_mail set state=${state},updated=now() where property_id=${p} and shift_id=${id} and ends=${ends} and recipient=${recipient}`;
      }
    });
}
