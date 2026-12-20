import { ConflictException, ForbiddenException, Injectable, StreamableFile } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { profile, profiles } from '../printer/profiles.js';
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
export const teamSchema = z.enum(teams);
export const setting = z
  .object({
    team: teamSchema,
    minutes: z.number().int().min(1).max(1440),
    members: z.array(z.string().uuid()).max(200),
    paper: z.enum(['58mm', '76mm', '80mm', 'a4', 'a5', 'letter']),
    copies: z.number().int().min(1).max(3),
    automatic: z.boolean(),
    revision: z.number().int().min(0),
  })
  .strict();
export type Policy = z.infer<typeof setting>;
export const leads = ['manager', 'property_admin', 'group_admin'];
export const operators = ['runner', 'waiter', 'front_desk', ...leads];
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
};
@Injectable()
export class Departments {
  constructor(private db: PrismaClient) {}
  async context(oid: string, user: StaffUserData) {
    const outlet = await this.db.outlet.findUniqueOrThrow({
      where: { id: oid },
      select: { propertyId: true, printRoutes: true },
    });
    const lead = manager(user, oid, outlet.propertyId);
    const config = await this.db.$queryRaw<
      Policy[]
    >`select * from service_teams where "outletId"=${oid}`;
    const routes = readRoutes(outlet.printRoutes);
    const list = teams
      .map((team) => {
        const value = config.find((c) => c.team === team) ?? {
          team,
          members: [] as string[],
          minutes: 15,
          paper: '80mm' as const,
          copies: 1,
          automatic: false,
          revision: 0,
        };
        return {
          ...value,
          gateway: routes.enabled && routes.stations.some((s) => s.station === team),
        };
      })
      .filter((t) => lead || !t.members.length || t.members.includes(user.id));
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
  async outcome(c: Context, team: string, action: string, job: string) {
    if (!c.list.some((t) => t.team === team)) throw new ForbiddenException();
    await this.db
      .$executeRaw`insert into service_activity("outletId",team,actor,action,detail) values(${c.oid},${team},${c.user},${'print.' + action},${job})`;
    return { saved: true };
  }
  async crew(c: Context) {
    if (!c.lead) throw new ForbiddenException();
    return this.db.user.findMany({
      where: {
        status: 'active',
        roleAssignments: {
          some: {
            propertyId: c.pid,
            role: { in: operators },
            OR: [{ outletId: null }, { outletId: c.oid }],
          },
        },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }
  async setup(c: Context, v: Policy) {
    const eligible = new Set((await this.crew(c)).map((u) => u.id));
    if (v.members.some((m) => !eligible.has(m)))
      throw new ConflictException('Choose staff assigned to this outlet');
    return this.db.$transaction(async (tx) => {
      const changed =
        v.revision === 0
          ? await tx.$executeRaw`INSERT INTO service_teams ("outletId",team,minutes,members,paper,copies,automatic) VALUES (${c.oid},${v.team},${v.minutes},${v.members}::text[],${v.paper},${v.copies},${v.automatic}) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`update service_teams set minutes=${v.minutes},members=${v.members}::text[],paper=${v.paper},copies=${v.copies},automatic=${v.automatic},revision=revision+1 where "outletId"=${c.oid} and team=${v.team} and revision=${v.revision}`;
      if (!changed) throw new ConflictException('Settings changed. Refresh before saving.');
      await tx.$executeRaw`insert into service_activity("outletId",team,actor,action,detail) values(${c.oid},${v.team},${c.user},'settings',${JSON.stringify(v)})`;
      return { revision: v.revision + 1 };
    });
  }
  async tasks(c: Context, days = 0, id?: string, team?: string) {
    const allowed = c.list.map((t) => t.team).filter((t) => !team || t === team);
    if (!allowed.length) return [];
    return this.db.$queryRaw<
      Task[]
    >`select r.id,r."outletId",r."assignedSection",r."serviceTeam" team,r.type,r.status,r."locationLabel",r.details,r.quantity,r."createdAt",r."requestedFor",r."assignedStaffId",r."escalatedAt",r."completedAt",r."completionNote", COALESCE(t.minutes,15) minutes, i."linePriceMinor"::text total,r."paidItemId" IS NOT NULL paid,
 exists(select 1 from service_activity a where a."requestId"=r.id and action='original') printed
 from service_requests r left join service_teams t on t."outletId"=r."outletId" and t.team=r."serviceTeam"
 left join order_items i on i.id=r."paidItemId"
 where r."outletId"=${c.oid} and r."serviceTeam" in (${Prisma.join(allowed)})
 and ${id ? Prisma.sql`r.id=${id}` : days ? Prisma.sql`r."createdAt">=now()-make_interval(days=>${days}::int) and r.status in ('open','claimed','completed')` : Prisma.sql`r.status in ('open','claimed')`}
 order by r."createdAt",r.id limit 5001`;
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
    if (
      staff &&
      (!(await this.crew(c)).some((u) => u.id === staff) ||
        (team.members.length && !team.members.includes(staff)))
    )
      throw new ForbiddenException('Select an eligible team member');
    return this.db.$transaction(async (tx) => {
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
  async document(c: Context, team: string, id?: string, auto = false, days = 0) {
    const config = c.list.find((t) => t.team === team);
    if (!config) throw new ForbiddenException();
    const tasks = await this.tasks(c, days, id, team);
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
    const rows: SheetRow[] = [];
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
        (copy ? 'COPY · ' : '') + date(new Date()),
        rows,
        false,
        labels(team) + (id ? ' ticket' : ' summary'),
      );
    const pdf = await render(false);
    const original = await this.db
      .$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id ?? null},${team},${c.user},${id ? 'original' : 'summary'}) ON CONFLICT DO NOTHING`;
    if (auto && !original) throw new ConflictException('Already issued');
    if (!original)
      await this.db
        .$executeRaw`insert into service_activity("outletId","requestId",team,actor,action) values(${c.oid},${id!},${team},${c.user},'copy')`;
    return new StreamableFile(original ? pdf : await render(true), {
      type: 'application/pdf',
      disposition: 'inline; filename="service-' + team + '.pdf"',
    });
  }
}
