import { ConflictException, ForbiddenException, Injectable, StreamableFile } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { profile, profiles } from '../printer/profiles.js';
import { reportDay, reportPrintDates } from '../reports/print-dates.js';
import { letterhead, sheet, type SheetRow } from '../printer/sheet.js';
import { readRoutes } from '../printer/routes.js';

export const teams = [
  'housekeeping',
  'laundry',
  'maintenance',
  'reception',
  'cashier',
  'spa',
  'service',
] as const;
export const teamSchema = z.union([
  z.enum(teams),
  z.string().regex(/^custom-[a-z][a-z0-9-]{1,28}$/),
]);
export function eligible(role: string, team: string) {
  return role === 'cashier' ? team === 'cashier' : operators.includes(role);
}
export const setting = z
  .object({
    team: teamSchema,
    minutes: z.number().int().min(1).max(1440),
    members: z.array(z.string().uuid()).max(200),
    paper: z.enum(['58mm', '76mm', '80mm', 'a4', 'a5', 'letter']),
    copies: z.number().int().min(1).max(3),
    automatic: z.boolean(),
    approval: z.boolean().optional(),
    retentionDays: z.number().int().min(1).max(30).optional(),
    repeatMinutes: z.number().int().min(2).max(120).optional(),
    exclusive: z.array(z.string().uuid()).max(200).optional(),
    revision: z.number().int().min(0),
  })
  .strict();
export type Policy = z.infer<typeof setting>;
export const leads = ['manager', 'property_admin', 'group_admin'];
export const operators = ['runner', 'waiter', 'front_desk', 'cashier', ...leads];
export function manager(actor: StaffUserData, oid: string, pid: string) {
  return actor.roles.some(
    (r) =>
      leads.includes(r.role) &&
      (!r.outletId || r.outletId === oid) &&
      (r.propertyId === pid || (r.role === 'group_admin' && !r.outletId)),
  );
}
export const labels = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export type Context = Awaited<ReturnType<Departments['context']>>;
type Task = {
  id: string;
  team: string;
  status: string;
  locationLabel: string;
  details: string | null;
  quantity: number | null;
  createdAt: Date;
  requestedFor: Date | null;
  assignedStaffId: string | null;
  escalatedAt: Date | null;
  completedAt: Date | null;
  completionNote: string | null;
  type: string;
  minutes: number;
  total: string | null;
  paid: boolean;
  printed: boolean;
  reviewAt?: Date;
  receivedAt?: Date;
  hasPhoto?: boolean;
};
@Injectable()
export class Departments {
  constructor(private db: PrismaClient) {}
  async context(oid: string, user: StaffUserData, dispatchProperty?: string) {
    const outlet = await this.db.outlet.findUniqueOrThrow({
      where: { id: oid },
      select: { propertyId: true, printRoutes: true },
    });
    const lead =
      manager(user, oid, outlet.propertyId) ||
      (dispatchProperty === outlet.propertyId &&
        (user.roles.some(
          (r) =>
            r.role === 'front_desk' &&
            r.propertyId === outlet.propertyId &&
            (!r.outletId || r.outletId === oid),
        ) ||
          !!user.grants?.some(
            (g) =>
              g.propertyId === outlet.propertyId &&
              (!g.outletId || g.outletId === oid) &&
              g.tasks.includes('dispatch.manage'),
          )));
    const config = await this.db.$queryRaw<
      Policy[]
    >`select * from service_teams where "outletId"=${oid}`;
    const routes = readRoutes(outlet.printRoutes);
    const local = user.roles.filter(
      (r) => r.propertyId === outlet.propertyId && (!r.outletId || r.outletId === oid),
    );
    const exclusive = config.some((t) => t.exclusive?.includes(user.id));
    const list = Array.from(new Set<string>([...teams, ...config.map((t) => t.team)]))
      .map((team) => {
        const value = config.find((c) => c.team === team) ?? {
          team,
          members: [] as string[],
          minutes: 15,
          paper: '80mm' as const,
          copies: 1,
          automatic: false,
          revision: 0,
          approval: false,
          retentionDays: 7,
          repeatMinutes: 15,
          exclusive: [] as string[],
        };
        return {
          ...value,
          gateway: routes.enabled && routes.stations.some((s) => s.station === team),
        };
      })
      .filter(
        (t) =>
          lead ||
          (local.some((r) => eligible(r.role, t.team)) &&
            (exclusive
              ? t.exclusive?.includes(user.id)
              : (!t.members.length && !t.team.startsWith('custom-')) ||
                t.members.includes(user.id))),
      );
    return { oid, pid: outlet.propertyId, lead, list, user: user.id };
  }
  async addProduct(
    c: Context,
    type: 'maintenance' | 'laundry',
    name: string,
    price: number,
    sku: string,
  ) {
    if (!c.lead) throw new ForbiddenException();
    const hotel = await this.db.property.findUniqueOrThrow({
      where: { id: c.pid },
      select: { baseCurrency: true },
    });
    if (await this.db.menuItem.findFirst({ where: { propertyId: c.pid, sku } }))
      throw new ConflictException('Choose a unique SKU');
    const product = await this.db.menuItem.create({
      data: {
        sku,
        propertyId: c.pid,
        baseNameI18n: { en: name },
        baseDescI18n: { en: name },
        allergenTags: [],
        dietaryTags: [],
        catalogManaged: true,
        catalogOutletId: c.oid,
        catalogAssignmentMode: 'selected',
        catalogOutletIds: [c.oid],
        basePriceMinor: price,
        sourceData: { hotelService: type },
        outletMenuItems: {
          create: {
            outletId: c.oid,
            priceMinor: price,
            priceSource: 'default',
            currency: hotel.baseCurrency,
          },
        },
      },
      select: { id: true },
    });
    return product;
  }
  async opened(c: Context, id: string) {
    const r = await this.one(c, id);
    await this.db
      .$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id},${r.team},${c.user},'alert.opened') on conflict do nothing`;
    return { saved: true };
  }
  async jobs(c: Context, page: number) {
    if (!c.list.length) return [];
    return this.db
      .$queryRaw`select j.job,j."requestId",j.station,j.team,j.original,j.ordinal,j.created,j.changed,j.state, (j.actor=${c.user} or ${c.lead}) as "canReview"
    from service_print_jobs j where j."outletId"=${c.oid} and j.team in (${Prisma.join(c.list.map((t) => t.team))})
    order by j.created desc,j.job limit 25 offset ${(page - 1) * 25}`;
  }
  async ledger(c: Context, days: number, page: number) {
    if (!c.lead) throw new ForbiddenException();
    // Money belongs to the entire order. Do not assign it arbitrarily to individual lines.
    return this.db
      .$queryRaw`with lines as (select i."orderId" as sale,sum(i."linePriceMinor")::text as services,
    string_agg(distinct coalesce(r.routed,r."serviceTeam"),', ') as teams
    from service_requests r join order_items i on i.id=r."paidItemId"
    where r."outletId"=${c.oid} and r.status in ('open','claimed','completed') and r."createdAt">=now()-make_interval(days=>${days}::int)
    group by i."orderId"), batch as (select o.id,o.number,o.currency,o."totalMinor" as total,o."placedAt",l.services,l.teams
    from lines l join active_orders o on o.id=l.sale where o."outletId"=${c.oid}
    order by o."placedAt" desc,o.id limit 25 offset ${(page - 1) * 25})
    select b.*,coalesce(p.gross,0)::text as captured,coalesce(p.refunded,0)::text as refunds,
    coalesce((select sum("amountMinor") from cash_collections where "orderId"=b.id),0)::text as cash,
    coalesce((select sum("amountMinor") from cash_payouts where "orderId"=b.id),0)::text as payouts,
    (select string_agg(status||' '||"amountMinor"::text,', ' order by "createdAt") from pms_postings where "orderId"=b.id) as postings
    from batch b left join lateral(select sum("amountMinor") gross,sum("refundedAmountMinor") refunded from payments where "orderId"=b.id and currency=b.currency and status in ('captured','refunded')) p on true order by b."placedAt" desc,b.id`;
  }
  async outcome(c: Context, team: string, action: string, job: string, request?: string) {
    if (request) {
      if (!c.list.some((t) => t.team === team)) throw new ForbiddenException();
      return this.db.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<
          { state: string; actor: string }[]
        >`select state,actor from service_print_jobs where job=${job}::uuid and "requestId"=${request} and team=${team} and "outletId"=${c.oid} for update`;
        const manual = action === 'confirmed' || action === 'missing';
        if (!row || (row.actor !== c.user && !(c.lead && manual))) throw new ForbiddenException();
        if (
          row.state === action ||
          ['confirmed', 'missing'].includes(row.state) ||
          (!manual && row.state !== 'issued')
        )
          return { saved: true, state: row.state };
        await tx.$executeRaw`update service_print_jobs set state=${action},changed=now() where job=${job}::uuid`;
        await tx.$executeRaw`insert into service_activity("outletId","requestId",team,actor,action,detail) values(${c.oid},${request},${team},${c.user},${'print.' + action},${job})`;
        return { saved: true, state: action };
      });
    }
    if (!c.list.some((t) => t.team === team)) throw new ForbiddenException();
    await this.db
      .$executeRaw`insert into service_activity("outletId",team,actor,action,detail) values(${c.oid},${team},${c.user},${'print.' + action},${job})`;
    return { saved: true };
  }
  async crew(c: Context) {
    if (!c.lead) throw new ForbiddenException();
    return this.db.user.findMany({
      where: { isTestAccount: false,
        status: 'active',
        roleAssignments: {
          some: {
            propertyId: c.pid,
            role: { in: operators },
            OR: [{ outletId: null }, { outletId: c.oid }],
          },
        },
      },
      select: {
        id: true,
        name: true,
        roleAssignments: {
          where: {
            propertyId: c.pid,
            role: { in: operators },
            OR: [{ outletId: null }, { outletId: c.oid }],
          },
          select: { role: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }
  async setup(c: Context, v: Policy) {
    if (!c.lead) throw new ForbiddenException();
    const allowedCrew = new Set(
      (await this.crew(c))
        .filter((u) => u.roleAssignments.some((a) => eligible(a.role, v.team)))
        .map((u) => u.id),
    );
    const exclusive = v.exclusive ?? c.list.find((t) => t.team === v.team)?.exclusive ?? [];
    if (v.team.startsWith('custom-') && !v.members.length)
      throw new ConflictException('Select staff for this custom team');
    if (exclusive.some((id) => !v.members.includes(id)))
      throw new ConflictException('Select dedicated staff as members too');
    if (v.members.some((m) => !allowedCrew.has(m)))
      throw new ConflictException('Choose staff assigned to this outlet');
    return this.db.$transaction(async (tx) => {
      const changed =
        v.revision === 0
          ? await tx.$executeRaw`INSERT INTO service_teams ("outletId",team,minutes,members,paper,copies,automatic) VALUES (${c.oid},${v.team},${v.minutes},${v.members}::text[],${v.paper},${v.copies},${v.automatic}) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`update service_teams set minutes=${v.minutes},members=${v.members}::text[],paper=${v.paper},copies=${v.copies},automatic=${v.automatic},revision=revision+1 where "outletId"=${c.oid} and team=${v.team} and revision=${v.revision}`;
      if (!changed) throw new ConflictException('Settings changed. Refresh before saving.');
      await tx.$executeRaw`update service_teams set "retentionDays"=coalesce(${v.retentionDays ?? null}::int,"retentionDays"),"repeatMinutes"=coalesce(${v.repeatMinutes ?? null}::int,"repeatMinutes"), approval=coalesce(${v.approval ?? null}::boolean,approval),exclusive=${exclusive}::text[] where "outletId"=${c.oid} and team=${v.team}`;
      await tx.$executeRaw`insert into service_activity("outletId",team,actor,action,detail) values(${c.oid},${v.team},${c.user},'settings',${JSON.stringify(v)})`;
      return { revision: v.revision + 1 };
    });
  }
  async tasks(c: Context, days = 0, id?: string, team?: string, page?: number) {
    const allowed = c.list.map((t) => t.team).filter((t) => !team || t === team);
    if (!allowed.length) return [];
    return this.db.$queryRaw<
      Task[]
    >`select r.id,r."reviewAt",r."receivedAt",exists(select 1 from service_photos f where f.request=r.id and created>now()-make_interval(days=>coalesce(t."retentionDays",7))) "hasPhoto",r."outletId",r."assignedSection",coalesce(r.routed,r."serviceTeam") team,r.type,r.status,r."locationLabel",r.details,r.quantity,r."createdAt",r."requestedFor",r."assignedStaffId",r."escalatedAt",r."completedAt",r."completionNote", COALESCE(t.minutes,15) minutes, i."linePriceMinor"::text total,r."paidItemId" IS NOT NULL paid,
 exists(select 1 from service_activity a where a."requestId"=r.id and action='original') printed
 from service_requests r left join service_teams t on t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam")
 left join order_items i on i.id=r."paidItemId"
 where r."outletId"=${c.oid} and coalesce(r.routed,r."serviceTeam") in (${Prisma.join(allowed)})
 and ${id ? Prisma.sql`r.id=${id}` : days ? Prisma.sql`r."createdAt">=now()-make_interval(days=>${days}::int) and r.status in ('open','claimed','completed')` : Prisma.sql`r.status in ('open','claimed')`}
 order by r."createdAt" ${days ? Prisma.sql`desc` : Prisma.sql`asc`},r.id limit ${page ? 500 : 5001} offset ${page ? (page - 1) * 500 : 0}`;
  }
  async one(c: Context, id: string) {
    const [row] = await this.tasks(c, 0, id);
    if (!row) throw new ForbiddenException('Request unavailable');
    return row;
  }
  async access(id: string, user: StaffUserData) {
    const r = await this.db.serviceRequest.findUniqueOrThrow({
      where: { id },
      select: { outletId: true },
    });
    const c = await this.context(r.outletId, user);
    await this.one(c, id);
    return c;
  }
  async assign(c: Context, id: string, staff: string | null, previous: string | null) {
    const row = await this.one(c, id);
    if (!c.lead) throw new ForbiddenException();
    const team = c.list.find((t) => t.team === row.team)!;
    if (staff) {
      const member = await this.db.user.findUniqueOrThrow({
        where: { id: staff },
        select: { roleAssignments: true },
      });
      if (
        !(
          await this.context(c.oid, {
            id: staff,
            roles: member.roleAssignments,
          } as unknown as StaffUserData)
        ).list.some((t) => t.team === team.team)
      )
        throw new ForbiddenException('Select a team member');
    }
    if (
      staff &&
      (!(await this.crew(c)).some((u) => u.id === staff) ||
        (team.members.length && !team.members.includes(staff)))
    )
      throw new ForbiddenException('Select an eligible team member');
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        unknown[]
      >`select id from service_requests where id=${id} and coalesce(routed,"serviceTeam")=${row.team} and "reviewAt" is null for update`;
      if (!locked.length) throw new ConflictException('Review or refresh this request first');
      const result = await tx.serviceRequest.updateMany({
        where: {
          id,
          outletId: c.oid,
          status: { in: ['open', 'claimed'] },
          assignedStaffId: previous,
        },
        data: {
          assignedStaffId: staff,
          status: staff ? 'claimed' : 'open',
          claimedAt: staff ? new Date() : null,
        },
      });
      if (!result.count) throw new ConflictException('Assignment changed. Refresh the queue.');
      await tx.$executeRaw`insert into service_activity("outletId","requestId",team,actor,action,detail) values(${c.oid},${id},${row.team},${c.user},'assigned',${staff})`;
      return { assignedStaffId: staff };
    });
  }
  async pulse(c: Context, v: { station: string; team: string; state: string }) {
    if (!c.list.some((t) => t.team === v.team)) throw new ForbiddenException();
    await this.db
      .$executeRaw`insert into service_printer_pulses("outletId",team,station,state,actor) values(${c.oid},${v.team},${v.station},${v.state},${c.user}) on conflict("outletId",team,station) do update set checked=now(),state=excluded.state,actor=excluded.actor`;
    return { ok: true };
  }
  async dashboard(c: Context, days: number) {
    if (!c.lead) throw new ForbiddenException();
    const fleet = await this.db
      .$queryRaw`select team,station,checked,case when checked<now()-interval '3 minutes' then 'stale' else state end state from service_printer_pulses where "outletId"=${c.oid} and checked>now()-interval '7 days' order by team,station`;
    const revenue = await this.db.$queryRaw`with sales as (
    select distinct o.id,o.currency,o."totalMinor",coalesce((select sum(p."amountMinor"-coalesce(p."refundedAmountMinor",0)) from payments p where p."orderId"=o.id and p.status='captured' and p.currency=o.currency),0)+coalesce((select sum("amountMinor") from cash_collections where "orderId"=o.id),0)-coalesce((select sum("amountMinor") from cash_payouts where "orderId"=o.id),0) net
    from service_requests r join order_items i on i.id=r."paidItemId" join active_orders o on o.id=i."orderId" where r."outletId"=${c.oid} and r.status in ('open','claimed','completed') and r."createdAt">=now()-make_interval(days=>${days}::int))
    select coalesce(r.routed,r."serviceTeam") team,s.currency,sum(i."linePriceMinor")::text ordered,coalesce(sum(i."linePriceMinor") filter(where s.net=s."totalMinor" and s.net>0),0)::text covered,count(*) filter(where s.net<>s."totalMinor" or s.net<=0)::int unresolved
    from sales s join order_items i on i."orderId"=s.id join service_requests r on r."paidItemId"=i.id where r."outletId"=${c.oid} and r.status in ('open','claimed','completed') and r."createdAt">=now()-make_interval(days=>${days}::int) group by 1,2`;
    return { fleet, revenue };
  }
  async history(c: Context, id: string) {
    const task = await this.one(c, id);
    const events = await this.db
      .$queryRaw`select a.action,a.created as "createdAt",u.name from service_activity a left join users u on u.id=a.actor where a."outletId"=${c.oid} and a."requestId"=${id} and a.team=${task.team} order by a.id limit 100`;
    const [pic] =
      c.lead || task.assignedStaffId === c.user
        ? await this.db.$queryRaw<
            { jpeg: Buffer }[]
          >`select jpeg from service_photos where request=${id} and created>now()-make_interval(days=>${c.list.find((t) => t.team === task.team)?.retentionDays ?? 7}::int)`
        : [];
    return { events, photo: pic ? Buffer.from(pic.jpeg).toString('base64') : null };
  }
  async decision(c: Context, id: string, action: string, target?: string) {
    if (!c.lead) throw new ForbiddenException();
    const task = await this.one(c, id);
    if (
      action === 'route' &&
      (target === task.team ||
        !target ||
        !c.list.some((t) => t.team === target) ||
        task.paid ||
        task.type === 'bill' ||
        target === 'cashier')
    )
      throw new ConflictException('Choose a valid team for a complimentary service.');
    return this.db.$transaction(async (tx) => {
      // Share the row lock with ticket reservation. Check the original after acquiring it.
      if (action === 'route')
        await tx.$queryRaw`select id from service_requests where id=${id} for update`;
      const n =
        action === 'route'
          ? await tx.$executeRaw`update service_requests set routed=${target!},"updatedAt"=now() where id=${id} and status='open' and coalesce(routed,"serviceTeam")=${task.team} and not exists(select 1 from service_activity where "requestId"=${id} and action='original')`
          : await tx.$executeRaw`update service_requests set "reviewAt"=null,status=case when ${action}='approve' then 'completed' else 'claimed' end,"completedAt"=case when ${action}='approve' then now() else null end,"updatedAt"=now() where id=${id} and date_trunc('milliseconds',"reviewAt")=${task.reviewAt ?? null} and "assignedStaffId"<>${c.user} and status='claimed'`;
      if (!n)
        throw new ConflictException(
          'Refresh the request. Printed tickets cannot move and approvals need another supervisor.',
        );
      await tx.$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id},${action === 'route' ? target! : task.team},${c.user},${action})`;
      if (action !== 'approve')
        await tx.$executeRaw`insert into service_alerts(request,kind) values(${id},${action === 'route' ? 'opened' : 'assigned'})`;
      return { ok: true };
    });
  }
  async report(c: Context, days: number) {
    const rows = await this.tasks(c, days);
    if (rows.length > 5000) throw new ConflictException('Choose a shorter reporting period');
    const counts = new Map<
      string,
      {
        department: string;
        operator: string | null;
        total: number;
        completed: number;
        escalated: number;
        duration: number;
        orderedMinor: number;
      }
    >();
    for (const t of rows) {
      const key = t.team + ':' + (t.assignedStaffId ?? '');
      const stats = counts.get(key) ?? {
        department: labels(t.team),
        operator: t.assignedStaffId,
        total: 0,
        completed: 0,
        escalated: 0,
        duration: 0,
        orderedMinor: 0,
      };
      stats.total++;
      stats.orderedMinor += Number(t.total ?? 0);
      if (t.escalatedAt) stats.escalated++;
      if (t.completedAt) {
        stats.completed++;
        stats.duration += (+t.completedAt - +t.createdAt) / 60000;
      }
      counts.set(key, stats);
    }
    return [...counts.values()].map((x) => ({
      ...x,
      minutes: x.completed ? Math.round(x.duration / x.completed) : null,
    }));
  }
  async document(
    c: Context,
    team: string,
    id?: string,
    auto = false,
    days = 0,
    jobs?: string[],
    station = 'Staff',
    page = 1,
    preview = false,
  ) {
    if (preview && (!id || auto || jobs))
      throw new ConflictException('Preview a single ticket without a job.');
    const config = c.list.find((t) => t.team === team);
    if (!config) throw new ForbiddenException();
    if (jobs && (!id || new Set(jobs).size !== jobs.length || jobs.length > config.copies))
      throw new ConflictException('Check copy settings');
    const tasks = await this.tasks(c, days, id, team, id ? undefined : page);
    if (!tasks.length || tasks.length > 500) throw new ConflictException('Select 1–500 requests.');
    const r = tasks[0]!;
    if (
      auto &&
      (!id ||
        !config.automatic ||
        (r.paid && config.gateway) ||
        !['open', 'claimed'].includes(r.status) ||
        Date.now() - +r.createdAt > 8 * 3600000)
    )
      throw new ConflictException('Not eligible for automatic printing');
    const head = await letterhead(this.db, c.pid);
    const printedAt = new Date();
    const reportStart = days
      ? new Date(+printedAt - days * 86400000)
      : Math.min(...tasks.map((task) => +task.createdAt));
    const rows: SheetRow[] = id
      ? []
      : reportPrintDates({
          zone: head.zone,
          day: reportDay(reportStart, head.zone),
          through: reportDay(printedAt, head.zone),
          printedAt,
        });
    const date = (d: Date) => d.toLocaleString('en-GB', { timeZone: head.zone });
    for (const t of tasks) {
      rows.push(
        [labels(t.type), t.locationLabel, 'heading'],
        [t.id.slice(0, 8), labels(t.status)],
        [date(t.createdAt), t.paid ? 'Billable' : 'Complimentary'],
      );
      if (t.details) rows.push([t.details]);
      if (t.quantity && !t.paid) rows.push(['Quantity', String(t.quantity)]);
      if (t.requestedFor) rows.push(['Requested', date(t.requestedFor)]);
      if (t.completionNote) rows.push([t.completionNote]);
    }
    const style = { ...profile(await profiles(this.db, c.pid), 'dispatch'), paper: config.paper };
    const render = (copy: boolean) =>
      sheet(
        head,
        'dispatch',
        style,
        (preview ? 'PREVIEW · ' : copy ? 'COPY · ' : '') + date(new Date()),
        rows,
        false,
        (preview ? 'PREVIEW · ' : '') + labels(team) + (id ? ' ticket' : ' summary'),
      );
    const pdf = await render(false);
    if (preview)
      return new StreamableFile(pdf, {
        type: 'application/pdf',
        disposition: 'inline; filename="preview.pdf"',
      });
    const original = await this.db.$transaction(async (tx) => {
      if (id) {
        const current = await tx.$queryRaw<
          { status: string; team: string }[]
        >`select status,coalesce(routed,"serviceTeam") team from service_requests where id=${id} and "outletId"=${c.oid} for update`;
        if (current[0]?.team !== team || (auto && !['open', 'claimed'].includes(current[0].status)))
          throw new ConflictException(
            auto ? 'Not eligible for automatic printing' : 'Department changed. Refresh and retry.',
          );
      }
      const first =
        await tx.$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id ?? null},${team},${c.user},${id ? 'original' : 'summary'}) ON CONFLICT DO NOTHING`;
      if (auto && !first) throw new ConflictException('Already issued');
      if (id && jobs)
        for (const [i, job] of jobs.entries()) {
          const recorded =
            await tx.$executeRaw`insert into service_print_jobs(job,"outletId","requestId",team,actor,station,ordinal,original)
        values(${job}::uuid,${c.oid},${id},${team},${c.user},${station},${i + 1},${!!first && i === 0}) on conflict do nothing`;
          if (!recorded) throw new ConflictException('Already issued');
        }
      return first;
    });
    if (!original)
      await this.db
        .$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id!},${team},${c.user},'copy')`;
    return new StreamableFile(original ? pdf : await render(true), {
      type: 'application/pdf',
      disposition: 'inline; filename="service-' + team + '.pdf"',
    });
  }
}
