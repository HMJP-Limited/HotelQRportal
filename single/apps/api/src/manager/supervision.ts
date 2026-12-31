import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { balances } from './settlement.js';

type Tx = Prisma.TransactionClient;
type Scope = {
  roles: { role: string; outletId?: string | null }[];
  tasks: { propertyId: string; outletId?: string | null; tasks: readonly string[] }[];
  blind: boolean;
  can: (key: string) => boolean;
};
export function lead(scope: Scope) {
  return scope.roles.some(
    (r) =>
      !r.outletId &&
      ['supervisor', 'hotel_manager', 'group_admin', 'property_admin'].includes(r.role),
  );
}
export async function splitReview(tx: Tx, p: string, s: Scope, search: string, day: string) {
  const sites = [
    ...s.roles.filter((r) =>
      ['supervisor', 'hotel_manager', 'group_admin', 'property_admin'].includes(r.role),
    ),
    ...s.tasks.filter((g) => g.propertyId === p && g.tasks.includes('duty.splits')),
  ];
  if (!sites.length) throw new ForbiddenException();
  const all = sites.some((r) => !r.outletId),
    ids = sites.map((r) => r.outletId).filter(Boolean) as string[];
  if (search.length > 80 || (day && !z.iso.date().safeParse(day).success))
    throw new BadRequestException();
  const orders = await tx.$queryRaw<
    { id: string; delivered: Date | null; creator: string | null }[]
  >`
 select o.id,o."deliveredAt" delivered,u.name creator from active_orders o left join users u on u.id=o."createdByStaff"
 where o."propertyId"=${p} and not o."isSynthetic"
 and exists(select 1 from split_sales s where s.order_id=o.id and s.destination<>o."outletId")
 and (${all} or (o."outletId"=any(${ids}::text[]) and not exists(select 1 from split_sales s where s.order_id=o.id and not(s.destination=any(${ids}::text[])))))
 and (${day}='' or (o."placedAt" at time zone 'UTC' at time zone (select "timeZone" from properties where id=${p}))::date::text=${day})
 and (position(lower(${search}) in lower(o.number))>0 or o."dailyNumber"::text=${search})
 order by o."placedAt" desc,o.id limit 101`;
  const keys = orders.slice(0, 100).map((o) => o.id);
  const parts = await balances(tx, keys);
  const tickets = await tx.$queryRaw<
    {
      order_id: string;
      destination: string;
      section: string;
      stage: string;
      accepted: Date | null;
      ready: Date | null;
      print: string;
    }[]
  >`select order_id,destination,section,stage,accepted_at accepted,ready_at ready,print_state print from prep_tickets where order_id=any(${keys}::text[]) and archived_at is null`;
  return {
    more: orders.length > 100,
    orders: orders.slice(0, 100).flatMap((o) => {
      const rows = parts.filter((x) => x.order_id === o.id);
      const first = rows[0];
      if (!first) return [];
      return [
        {
          number: first.number,
          origin: first.sourceName,
          orderedBy: first.orderedBy || o.creator,
          placed: first.placedAt,
          paid: first.paidAt,
          delivered: o.delivered,
          status: first.status,
          currency: first.currency,
          total: first.total,
          due: first.remaining,
          parts: rows.map((r) => {
            const t = tickets.find(
              (x) =>
                x.order_id === o.id && x.destination === r.destination && x.section === r.section,
            );
            return {
              outlet: r.outlet,
              staff: r.name,
              amount: r.net,
              due: r.due,
              section: r.section,
              items: r.items,
              stage: t?.stage,
              accepted: t?.accepted,
              ready: t?.ready,
              print: t?.print,
            };
          }),
        },
      ];
    }),
  };
}
export const checks = [
  'Attendance and relief',
  'Open handovers',
  'Housekeeping',
  'Room defects',
  'Kitchen hygiene',
  'Safety',
  'Guest complaints',
  'Breakfast register',
  'Unpaid and disputed bills',
  'Stock differences',
  'Terminal sync',
  'Incoming relief acceptance',
] as const;
const common = {
  id: z.uuid(),
  note: z.string().trim().min(4).max(600),
  owner: z.uuid().optional(),
  due: z.iso.datetime().optional(),
};
const schema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common,
    kind: z.literal('round'),
    shift: z.string().min(1).max(80),
    phase: z.enum(['Start', 'Close']),
    check: z.enum(checks),
    result: z.enum(['Pass', 'Fail', 'Not applicable']),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('witness'),
    version: z.string().regex(/^[0-9a-f]{64}$/),
    shift: z.string().min(1).max(80),
    outlet: z.string().min(1).max(80),
    phase: z.enum(['opening', 'closing']),
    observed: z.array(z.number().nonnegative().max(1e9).nullable()).min(1).max(5000),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('exception'),
    reason: z.enum(['Possible duplicate', 'Unpaid balance', 'Delivery delay', 'Payment dispute']),
    order: z.string().trim().min(1).max(72),
    related: z.string().trim().max(72),
  }),
]);
type Count = {
  shift: string;
  outlet: string;
  site: string;
  counter: string;
  staff: string;
  phase: string;
  recorded: Date;
  version: string;
  lines: { name: string; sku: string; quantity: number; expected: number; unit: string }[];
};
async function counts(
  tx: Tx,
  p: string,
  filter?: { shift: string; outlet: string; phase: string },
) {
  const data = await tx.$queryRaw<
    Count[]
  >`select c.shift_id as shift,c.outlet_id as outlet,o."nameI18n"->>'en' site,c.staff_id counter,u.name staff,c.phase,c.recorded_at recorded,c.details->'lines' as lines,c.details::text as version
 from duty_stock_counts c join outlets o on o.id=c.outlet_id and o."propertyId"=c.property_id join users u on u.id=c.staff_id
 where c.property_id=${p} and (${!filter} or (c.shift_id=${filter?.shift ?? ''} and c.outlet_id=${filter?.outlet ?? ''} and c.phase=${filter?.phase ?? ''}))
 order by c.recorded_at desc limit 75 for share of c`;
  return data.map((c) => ({
    ...c,
    version: createHash('sha256').update(JSON.stringify(c)).digest('hex'),
  }));
}
export async function evidence(tx: Tx, p: string, actor: string, s: Scope) {
  if (!lead(s)) throw new ForbiddenException();
  const shifts = await tx.staffShift.findMany({
    where: {
      propertyId: p,
      userId: actor,
      status: { not: 'cancelled' },
      startsAt: { lte: new Date() },
      endsAt: { gte: new Date(Date.now() - 86400000) },
    },
    select: { id: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: 'desc' },
  });
  const stock = s.blind ? [] : await counts(tx, p);
  const versions = stock.map((c) => c.version);
  const log =
    await tx.$queryRaw`select (select jsonb_agg(jsonb_build_object('at',h.at,'action',h.action,'note',h.note,'by',w.name) order by h.revision) from operations_history h join users w on w.id=h.actor where h.issue=e.issue) history,e.kind,e.reference,e.details,e.recorded,u.name as actor,c.subject,c.state,c.due,v.name as handler,e.issue
 from supervisor_evidence e join users u on u.id=e.actor left join operations_cases c on c.id=e.issue left join users v on v.id=c.assignee
 where e.property=${p} and (e.kind<>'witness' or e.reference=any(${versions}::text[]) or (${!s.blind} and c.state not in ('Verified','Rejected')))
 and (e.recorded>now()-interval '7 days' or e.kind='witness' or c.state not in ('Verified','Rejected')) order by e.recorded desc`;
  const responders =
    await tx.$queryRaw`select u.id,u.name,bool_or(r."outletId" is null and r.role in ('manager','hotel_manager','accountant','property_admin','group_admin')) as senior from role_assignments r join users u on u.id=r."userId" where r."propertyId"=${p} and u.id<>${actor} and u.status='active' and not u."isTestAccount" and coalesce(r.scope,'')<>'unassigned' and r.role<>'director' and (${s.can('coordinate')} or (r."outletId" is null and r.role in ('manager','hotel_manager','accountant','property_admin','group_admin'))) group by u.id,u.name order by u.name`;
  return {
    responders,
    shifts,
    stock,
    log,
    checks,
    canAssign: s.can('coordinate'),
    now: new Date(),
  };
}
export async function recordEvidence(tx: Tx, p: string, actor: string, s: Scope, raw: unknown) {
  if (!lead(s)) throw new ForbiddenException();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new BadRequestException('Enter the required evidence and references.');
  const b = parsed.data;
  const [already] = await tx.$queryRaw<
    { identical: boolean }[]
  >`select property=${p} and actor=${actor} and details->'input'=${JSON.stringify(b)}::jsonb identical from supervisor_evidence where id=${b.id}`;
  if (already) {
    if (!already.identical) throw new ConflictException();
    return { id: b.id };
  }
  let reference: string,
    subject: string,
    category = 'Service',
    failed: boolean;
  let proof: unknown;
  if (b.kind === 'round') {
    const shift = await tx.staffShift.findFirst({
      where: {
        id: b.shift,
        propertyId: p,
        userId: actor,
        status: { not: 'cancelled' },
        startsAt: { lte: new Date() },
        endsAt: { gte: new Date(Date.now() - 86400000) },
      },
    });
    if (!shift) throw new ForbiddenException();
    reference = shift.id + '/' + b.phase + '/' + b.check;
    failed = b.result === 'Fail';
    subject = b.phase + ' · ' + b.check;
    if (b.check === 'Incoming relief acceptance' || b.check === 'Open handovers')
      category = 'Handover';
    if (b.check === 'Housekeeping' || b.check === 'Room defects') category = 'Rooms';
    if (b.check === 'Terminal sync') category = 'Equipment';
    if (b.check === 'Stock differences') category = 'Stock';
    proof = { startsAt: shift.startsAt, endsAt: shift.endsAt };
  } else if (b.kind === 'witness') {
    if (s.blind) throw new ForbiddenException();
    const [c] = await counts(tx, p, b);
    if (!c || b.version !== c.version || b.observed.length !== c.lines.length)
      throw new ConflictException('Count changed. Reopen the current count.');
    if (c.counter === actor) throw new ForbiddenException('A separate witness is required.');
    reference = c.version;
    category = 'Stock';
    subject = 'Physical stock · ' + c.site + ' · ' + c.phase;
    failed = c.lines.some((l, i) => b.observed[i] !== l.quantity || l.quantity !== l.expected);
    proof = c;
  } else {
    const pair = b.reason === 'Possible duplicate';
    const numbers = pair ? [b.order, b.related].sort() : [b.order];
    const orders = await tx.order.findMany({
      where: { propertyId: p, number: { in: numbers }, isSynthetic: false, retiredBatchId: null },
      select: { id: true, number: true, revision: true, totalMinor: true, status: true },
    });
    if (orders.length !== numbers.length || new Set(numbers).size !== numbers.length)
      throw new BadRequestException('Check the original order number and any related order.');
    reference = b.reason + '/' + numbers.join('/');
    subject = b.reason + ' · ' + numbers.join(' / ');
    category = b.reason === 'Delivery delay' ? 'Service' : 'Settlement';
    failed = true;
    proof = orders;
  }
  let issue: string | null = null;
  if (failed) {
    if (!b.owner || !b.due || Date.parse(b.due) <= Date.now() || actor === b.owner)
      throw new BadRequestException('Select a different responder and a future deadline.');
    const [eligible] =
      (await tx.$queryRaw`select 1 from role_assignments r join users u on u.id=r."userId" where r."propertyId"=${p} and r."userId"=${b.owner} and u.status='active' and not u."isTestAccount" and coalesce(r.scope,'')<>'unassigned' and r.role<>'director' and (${s.can('coordinate') && category !== 'Settlement'} or (r."outletId" is null and r.role in ('manager','hotel_manager','accountant','property_admin','group_admin')))`) as unknown[];
    if (!eligible) throw new ForbiddenException('Choose an eligible responder for this issue.');
    issue = randomUUID();
    const inserted =
      await tx.$executeRaw`insert into operations_cases(id,property,subject,source,category,author,assignee,due) values(${issue},${p},${subject},${'review/' + reference},${category},${actor},${b.owner},${new Date(b.due)}) on conflict do nothing`;
    if (!inserted) throw new ConflictException('Already assigned. Check follow-ups.');
    await tx.$executeRaw`insert into operations_history(issue,revision,actor,action,note,assigned,due) select id,revision,${actor},'Open',${b.note},assignee,due from operations_cases where id=${issue}`;
  }
  const inserted =
    await tx.$executeRaw`insert into supervisor_evidence(id,property,actor,kind,reference,details,issue) values(${b.id},${p},${actor},${b.kind},${reference},${JSON.stringify({ input: b, proof, failed })}::jsonb,${issue}) on conflict do nothing`;
  if (!inserted) throw new ConflictException('Already recorded. Refresh first.');
  return { id: b.id, issue };
}
