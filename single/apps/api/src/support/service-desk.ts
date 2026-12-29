import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ownsProperty } from '../manager/order-deletion.js';
import { StaffAiService } from './staff-ai.service.js';
import { supportReply } from './support-guide.js';

const text = z.string().trim().min(1).max(1500);
export const ticketInput = z.strictObject({
  id: z.uuid(),
  subject: z.string().trim().min(3).max(120),
  message: text,
  outlet: z.uuid().nullable(),
  category: z.enum(['Service', 'Stock', 'Payments', 'Technical']),
  priority: z.enum(['Normal', 'Urgent']),
  mode: z.enum(['assistant', 'human']),
});
export const ticketAction = z.strictObject({
  revision: z.int().positive(),
  action: z.enum([
    'reply',
    'claim',
    'transfer',
    'handoff',
    'resolve',
    'close',
    'reopen',
    'escalate',
  ]),
  message: text.optional(),
  target: z.uuid().optional(),
});
export const routingInput = z.strictObject({ staff: z.uuid(), supervisor: z.uuid().nullable() });
type Tx = Prisma.TransactionClient;
type Actor = StaffUserData;
type Ticket = {
  id: string;
  number: string;
  subject: string;
  priority: string;
  category: string;
  requester: string;
  assignee: string | null;
  revision: number;
  state: string;
  outlet: string | null;
  updated: Date;
  customer: string;
  handler: string | null;
};
const managers = ['group_admin', 'property_admin', 'hotel_manager'];
const leads = [...managers, 'supervisor'];
const eligible = (category: string, escalated: boolean) =>
  escalated
    ? managers
    : [
        ...leads,
        ...(category === 'Stock'
          ? ['stock_keeper']
          : category === 'Payments'
            ? ['accountant']
            : []),
      ];
const columns = Prisma.sql`t.id,t.number::text,t.subject,t.priority,t.category,t.requester,t.assignee,t.revision,t.state,t.outlet,t.updated,u.name customer,h.name handler,(select e.author from service_events e where e.ticket=t.id order by e.seq desc limit 1) latest`;
const from = Prisma.sql`from service_tickets t join users u on u.id=t.requester left join users h on h.id=t.assignee`;
function visibility(p: string, user: Actor, owner: boolean) {
  const roles = user.roles.filter((r) => r.propertyId === p);
  const scopes = (allowed: string[]) => {
    const match = roles.filter((r) => allowed.includes(r.role));
    if (owner || match.some((r) => !r.outletId)) return Prisma.sql`true`;
    return match.length
      ? Prisma.sql`t.outlet in (${Prisma.join(match.map((r) => r.outletId!))})`
      : Prisma.sql`false`;
  };
  return Prisma.sql`t.property=${p} and (t.requester=${user.id} or (exists(select 1 from service_events ev where ev.ticket=t.id and ev.kind in ('queued','escalate','reopen')) and
 (${scopes(managers)} or (t.state<>'escalated' and
 (t.assignee is null or t.assignee=${user.id}) and
 (${scopes(['supervisor'])} or (t.category='Stock' and ${scopes(['stock_keeper'])}) or
 (t.category='Payments' and ${scopes(['accountant'])}))))) )`;
}
async function event(tx: Tx, ticket: string, author: string | null, kind: string, message: string) {
  await tx.$executeRaw`insert into service_events(ticket,author,kind,message) values(${ticket},${author},${kind},${message})`;
}
async function agents(
  tx: Tx,
  p: string,
  t: Pick<Ticket, 'outlet' | 'requester' | 'category' | 'state'>,
) {
  const rows = await tx.$queryRaw<
    { id: string; name: string; role: string; preferred: boolean; present: boolean }[]
  >`
 select distinct u.id,u.name,r.role,(s.supervisor is not null) preferred,exists(select from staff_shifts h where h."propertyId"=r."propertyId" and h."userId"=u.id and (h."outletId" is null or h."outletId"=${t.outlet}) and h.status<>'cancelled' and now()>=h."startsAt" and now()<h."endsAt") as present from role_assignments r join users u on u.id=r."userId"
 left join service_routes s on s.property=r."propertyId" and s.staff=${t.requester} and s.supervisor=u.id
 where r."propertyId"=${p} and u.status='active' and coalesce(r.scope,'')<>'unassigned'
 and (r."outletId" is null or r."outletId"=${t.outlet}) and u.id<>${t.requester} and r.role in (${Prisma.join(eligible(t.category, t.state === 'escalated'))}) order by present desc,preferred desc,u.name,u.id`;
  const relief =
    rows.find((r) => r.present && r.preferred) ??
    rows.find(
      (r) => r.present && r.role === (t.category === 'Stock' ? 'stock_keeper' : 'supervisor'),
    );
  if (relief) for (const r of rows) r.preferred = r.id === relief.id;
  return rows.filter((r, i) => rows.findIndex((a) => a.id === r.id) === i);
}
@Injectable()
export class ServiceDesk {
  constructor(
    private db: PrismaClient,
    private ai: StaffAiService,
  ) {}
  async scope(p: string, actor: Actor) {
    if (actor.lockedStation || actor.mcpGrantId || actor.id.startsWith('assist_'))
      throw new ForbiddenException();
    const owner = await ownsProperty(this.db, actor, p);
    const active = await this.db.roleAssignment.findMany({
      where: {
        propertyId: p,
        userId: actor.id,
        user: { status: 'active' },
        OR: [{ scope: null }, { scope: { not: 'unassigned' } }],
      },
    });
    const roles = actor.roles.filter(
      (r) =>
        r.propertyId === p &&
        active.some((a) => a.role === r.role && a.outletId === (r.outletId ?? null)),
    );
    if (!owner && !roles.length) throw new ForbiddenException();
    return { owner, roles, where: visibility(p, { ...actor, roles }, owner) };
  }
  async inbox(p: string, actor: Actor) {
    const { where, roles, owner } = await this.scope(p, actor);
    const outlets = await this.db.outlet.findMany({
      where: {
        propertyId: p,
        status: 'active',
        ...(!owner && roles.every((r) => !!r.outletId)
          ? { id: { in: roles.map((r) => r.outletId!) } }
          : {}),
      },
      select: { id: true, nameI18n: true },
    });
    const tickets = await this.db.$queryRaw<
      Ticket[]
    >`select ${columns} ${from} where ${where} order by (t.state in ('closed','resolved')),t.priority desc,t.updated desc`;
    return {
      tickets,
      owner,
      propertyWide: owner || roles.some((r) => !r.outletId),
      outlets: outlets.map((o) => ({
        id: o.id,
        name: (o.nameI18n as { en?: string }).en || 'Outlet',
      })),
    };
  }
  async detail(p: string, actor: Actor, id: string) {
    const { where } = await this.scope(p, actor);
    const [ticket] = await this.db.$queryRaw<
      Ticket[]
    >`select ${columns} ${from} where ${where} and t.id=${id}`;
    if (!ticket) throw new ForbiddenException();
    const messages = await this.db
      .$queryRaw`select e.seq::text,e.author,e.kind,e.message,e.sent,u.name from service_events e left join users u on u.id=e.author where ticket=${id} order by e.seq`;
    return {
      ticket,
      messages,
      agents: ticket.requester === actor.id ? [] : await agents(this.db, p, ticket),
    };
  }
  async routes(p: string, actor: Actor, input?: z.infer<typeof routingInput>) {
    if (!(await this.scope(p, actor)).owner) throw new ForbiddenException();
    const people = await this.db.$queryRaw<
      { id: string; name: string; lead: boolean; supervisor: string | null }[]
    >`
 select u.id,u.name,bool_or(r.role in (${Prisma.join(leads)})) lead,s.supervisor from users u join role_assignments r on u.id=r."userId"
 left join service_routes s on s.property=r."propertyId" and s.staff=u.id
 where r."propertyId"=${p} and coalesce(r.scope,'')<>'unassigned' and u.status='active' group by u.id,u.name,s.supervisor order by u.name`;
    if (!input) return people;
    const { staff, supervisor } = input;
    if (
      staff === supervisor ||
      !people.some((x) => x.id === staff) ||
      (supervisor && !people.some((x) => x.id === supervisor && x.lead))
    )
      throw new BadRequestException();
    await this.db.$transaction(async (tx) => {
      if (supervisor)
        await tx.$executeRaw`insert into service_routes(property,staff,supervisor) values(${p},${staff},${supervisor}) on conflict(property,staff) do update set supervisor=excluded.supervisor`;
      else await tx.$executeRaw`delete from service_routes where property=${p} and staff=${staff}`;
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorType: 'staff',
          actorId: actor.id,
          action: 'support.routing',
          targetId: staff,
          targetType: 'staff',
          after: { supervisor },
        },
      });
    });
    return { saved: true };
  }
  async create(p: string, actor: Actor, input: z.infer<typeof ticketInput>) {
    const { roles, owner } = await this.scope(p, actor);
    const { id, outlet, subject, priority, category, message } = input;
    if (!owner && !roles.some((r) => !r.outletId || r.outletId === outlet))
      throw new ForbiddenException();
    if (
      outlet &&
      !(await this.db.outlet.count({ where: { propertyId: p, id: outlet, status: 'active' } }))
    )
      throw new ForbiddenException();
    const previous = await this.db.$queryRaw<
      { requester: string }[]
    >`select requester from service_tickets where id=${id} and property=${p}`;
    if (previous.length) {
      if (previous[0]!.requester !== actor.id) throw new ConflictException();
      return { id };
    }
    const reply =
      input.mode === 'assistant' && priority !== 'Urgent' ? await this.guide(p, message) : null;
    const state = reply?.topic ? 'assistant' : 'queued';
    await this.db.$transaction(async (tx) => {
      const agent =
        state === 'queued'
          ? (await agents(tx, p, { requester: actor.id, outlet, category, state })).find(
              (a) => a.preferred,
            )
          : null;
      const inserted =
        await tx.$executeRaw`insert into service_tickets(id,property,outlet,subject,priority,category,requester,assignee,state) values(${id},${p},${outlet},${subject},${priority},${category},${actor.id},${agent?.id ?? null},${state}) on conflict do nothing`;
      if (!inserted) throw new ConflictException();
      await event(tx, id, actor.id, 'opened', message);
      if (reply?.topic) await event(tx, id, null, reply.source, reply.answer);
      else
        await event(
          tx,
          id,
          null,
          'queued',
          agent ? 'Sent to ' + agent.name : 'Sent to the support queue',
        );
    });
    return { id };
  }
  private async guide(p: string, message: string) {
    if (
      /\b(human|supervisor|manager|agent|escalate|urgent|emergency|fraud|unresolved)\b/i.test(
        message,
      )
    )
      return null;
    return supportReply(message, (topic, terms, signal) => this.ai.answer(p, topic, terms, signal));
  }
  async change(p: string, actor: Actor, id: string, input: z.infer<typeof ticketAction>) {
    const { where } = await this.scope(p, actor);
    const { action, message, target } = input;
    if (['resolve', 'reply', 'escalate', 'transfer', 'reopen'].includes(action) && !message)
      throw new BadRequestException('Please add a message.');
    const [snapshot] = await this.db.$queryRaw<
      Ticket[]
    >`select ${columns} ${from} where ${where} and t.id=${id}`;
    if (!snapshot) throw new ForbiddenException();
    const assistant = action === 'reply' && snapshot.state === 'assistant';
    const reply = assistant ? await this.guide(p, message!) : null;
    return this.db.$transaction(async (tx) => {
      const [t] = await tx.$queryRaw<
        Ticket[]
      >`select ${columns} ${from} where ${where} and t.id=${id} for update of t`;
      if (!t) throw new ForbiddenException();
      if (t.revision !== input.revision)
        throw new ConflictException(
          'This conversation changed. Review the latest reply and retry.',
        );
      const mine = t.requester === actor.id;
      let { state, assignee } = t;
      const done = ['closed', 'resolved'].includes(state);
      if (done && action !== 'reopen' && !(action === 'close' && state === 'resolved'))
        throw new ConflictException();
      if (!mine && state === 'assistant') throw new ForbiddenException();
      let note = message || '';
      if (action === 'reopen') {
        if (!done) throw new ConflictException();
        const [prior] = await tx.$queryRaw<
          { escalated: boolean }[]
        >`select exists(select 1 from service_events where ticket=${id} and kind='escalate') escalated`;
        state = prior?.escalated ? 'escalated' : 'queued';
        assignee = prior?.escalated
          ? null
          : ((await agents(tx, p, t)).find((a) => a.preferred)?.id ?? null);
      } else if (action === 'close') {
        if (!mine && state !== 'resolved') throw new ForbiddenException();
        state = 'closed';
      } else if (action === 'escalate') {
        if (state === 'escalated') throw new ConflictException();
        state = 'escalated';
        assignee = null;
      } else if (action === 'handoff' || (assistant && !reply?.topic)) {
        if (!mine || state !== 'assistant') throw new ForbiddenException();
        state = 'queued';
        assignee = (await agents(tx, p, t)).find((a) => a.preferred)?.id ?? null;
      } else if (action === 'transfer') {
        if (mine) throw new ForbiddenException();
        const agent = (await agents(tx, p, t)).find((a) => a.id === target);
        if (!agent) throw new ForbiddenException();
        assignee = agent.id;
        note = 'To ' + agent.name + ' · ' + note;
        if (state !== 'escalated') state = 'queued';
      } else if (action === 'claim' || action === 'resolve' || (action === 'reply' && !mine)) {
        if (mine) throw new ForbiddenException();
        if (assignee && assignee !== actor.id)
          throw new ConflictException('Transfer this ticket first.');
        assignee = actor.id;
        if (action === 'resolve') state = 'resolved';
        else if (state !== 'escalated') state = 'active';
      }
      await tx.$executeRaw`update service_tickets set state=${state},assignee=${assignee},revision=revision+1,updated=now() where id=${id}`;
      await event(tx, id, actor.id, action, note);
      if (reply?.topic) await event(tx, id, null, reply.source, reply.answer);
      if (state === 'queued' && t.state === 'assistant')
        await event(tx, id, null, 'queued', 'Sent to a supervisor for review.');
      return { id };
    });
  }
}
