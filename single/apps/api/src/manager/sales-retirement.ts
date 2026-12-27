import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

type Tx = Prisma.TransactionClient;
const local = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const reason = z.string().trim().min(8).max(300);
export const criteria = z.strictObject({
  state: z.enum(['active', 'archive', 'all']),
  from: local.optional(),
  until: local.optional(),
  batch: z.uuid().optional(),
  outlet: z.uuid().optional(),
  staff: z.uuid().optional(),
  status: z.enum(['paid', 'due', 'executive', 'inactive']).optional(),
  origin: z.enum(['test', 'regular']).optional(),
  tester: z.uuid().optional(),
  search: z.string().trim().max(80).optional(),
});
type Filter = z.infer<typeof criteria>;
export const preferences = z.strictObject({
  start: local.nullable(),
  days: z.int().min(1).max(36500),
  adminRead: z.boolean(),
  version: z.int().nonnegative(),
  reason,
});
export const decision = z.strictObject({
  mode: z.enum(['retire', 'restore']),
  label: z.string().trim().min(3).max(100),
  reason,
  criteria,
  reviewed: z.literal(true),
  exceptions: z.boolean(),
  rows: z
    .array(z.strictObject({ id: z.uuid(), stamp: z.string().length(64) }))
    .min(1)
    .max(1000),
});
type Decision = z.infer<typeof decision>;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function instant(s: string | undefined, zone: string) {
  if (!s) return null;
  try {
    return new Date(
      Temporal.PlainDateTime.from(s).toZonedDateTime(zone, { disambiguation: 'reject' })
        .epochMilliseconds,
    );
  } catch {
    throw new BadRequestException('Choose a valid hotel date and time.');
  }
}
export async function access(db: Tx, p: string, a: StaffUserData, write = false) {
  const owner = a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'group_admin');
  if (
    a.lockedStation ||
    (!owner &&
      (write ||
        !a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === 'property_admin')))
  )
    throw new ForbiddenException();
  const [hotel] = await db.$queryRaw<
    {
      name: string;
      zone: string;
      start: string | null;
      days: number;
      adminRead: boolean;
      version: number;
    }[]
  >`
 SELECT h.name,h."timeZone" AS zone,s.start_local AS start,coalesce(s.review_days,365) AS days,
 coalesce(s.allow_admin_read,false) AS "adminRead",coalesce(s.version,0) AS version
 FROM properties h LEFT JOIN sales_retirement_settings s ON s.property_id=h.id WHERE h.id=${p}`;
  if (!hotel || (!owner && !hotel.adminRead))
    throw new ForbiddenException('Sales archive access is restricted.');
  return { ...hotel, owner };
}
export async function archiveInfo(db: Tx, p: string, a: StaffUserData) {
  const hotel = await access(db, p, a);
  const batches =
    await db.$queryRaw`SELECT b.id,b.label,b.created,b.reason,b.count,b.total::float8 AS total,
 u.name AS actor,(select count(*)::int from orders o where o."propertyId"=${p} and o."retiredBatchId"=b.id) AS remaining,
 b.created+make_interval(days=>${hotel.days}::int) AS review
 FROM sales_retirement_batches b left join users u on u.id=b.actor where b.property_id=${p} order by b.created desc`;
  const history =
    await db.$queryRaw`SELECT a."createdAt" AS at,u.name AS actor,a.action,a.reason,a.after AS details,a."targetId" AS ref FROM audit_logs a
 LEFT JOIN users u ON u.id=a."actorId" WHERE a."propertyId"=${p} AND a.action IN ('sales.retire','sales.restore','sales.settings') ORDER BY a."createdAt" DESC`;
  const outlets =
    await db.$queryRaw`select id,"nameI18n"->>'en' AS name from outlets where "propertyId"=${p} order by name`;
  const staff = await db.$queryRaw`select distinct u.id,u.name from orders o
 left join order_attributions a on a."orderId"=o.id join users u on u.id=coalesce(a."staffId",(select "actorId" from order_events where "orderId"=o.id and "actorType"='staff' and revision=1),o."createdByStaff")
 where o."propertyId"=${p} and not o."isSynthetic" order by u.name`;
  return { ...hotel, batches, history, outlets, staff };
}
type Sale = {
  id: string;
  number: string;
  record: string;
  outlet: string;
  staff: string;
  placed: Date;
  entered: Date | null;
  batch: string | null;
  currency: string;
  gross: number;
  discount: number;
  paid: number;
  due: number;
  status: string;
  tax: number;
  service: number;
  method: string;
  revision: number;
  financial: number;
  breakfast: boolean;
  split: boolean;
  checking: boolean;
  blocked: boolean;
  test: boolean;
  tester: string | null;
  testerName: string | null;
  items: unknown;
  payments: unknown;
  actor: string;
  outletId: string;
  stage: string;
};
export async function selectSales(tx: Tx, p: string, zone: string, f: Filter, ids?: string[]) {
  const from = instant(f.from, zone),
    until = instant(f.until, zone);
  if (from && until && from >= until)
    throw new BadRequestException('The end must follow the start.');
  const match = ids ? Prisma.sql`AND o.id IN (${Prisma.join(ids)})` : Prisma.empty;
  const scope =
    f.state === 'active'
      ? Prisma.sql`AND o."retiredBatchId" IS NULL`
      : f.state === 'archive'
        ? Prisma.sql`AND o."retiredBatchId" IS NOT NULL`
        : Prisma.empty;
  const rows = await tx.$queryRaw<Sale[]>`WITH bills AS (
 SELECT o.id,o.number,o."dailyNumber" as record,o.status stage,o."retiredBatchId" batch,o."placedAt" placed,
 o."paymentMethod" AS method,o.currency,o.revision,o."financialRevision" financial,
 o."totalMinor" gross,o."taxMinor" tax,o."serviceChargeMinor" service,
 loc."nameI18n"->>'en' outlet,loc.id "outletId",u.name staff,u.id actor,(lt.order_id IS NOT NULL) test,lt.operator_id tester,tu.name AS "testerName",
 coalesce('Room '||rm.number,'Table '||tb.label,'Pickup') destination,
 (select min("createdAt") from order_events where "orderId"=o.id) entered,
 exists(select from breakfast_actions where "orderId"=o.id) breakfast,
 exists(select from prep_tickets where order_id=o.id and destination<>o."outletId") split,
 exists(select from dining_checks where id=o."diningCheckId" and "closedAt" is null) checking,
 (exists(select from payments where "orderId"=o.id and status not in ('captured','failed','cancelled','refunded','expired'))
 or exists(select from collection_allocations where "orderId"=o.id and "closedAt" is null and expires>now())
 or exists(select from manager_action_requests where "orderId"=o.id and status in ('pending','approved','executing'))
 or exists(select from prep_tickets where order_id=o.id and print_state in ('printing','claimed'))
 or exists(select from pms_postings where "orderId"=o.id and status not in ('posted','failed'))
 or exists(select from transaction_reviews where "orderId"=o.id and status='pending')
 or exists(select from staff_support_requests where order_id=o.id and state='open')
 or exists(select from service_requests sr join order_items si on si.id=sr."paidItemId" where si."orderId"=o.id and sr.status in ('open','claimed'))
 or o.status in ('cart_pending','accepted','preparing','out_for_delivery')) blocked,
 (select coalesce(sum("amountMinor"),0)::int from manager_action_requests where "orderId"=o.id and status='completed') discount,
 ((select coalesce(sum("amountMinor"-coalesce("refundedAmountMinor",0)),0) from payments where "orderId"=o.id and status in ('captured','refunded'))
 +(select coalesce(sum("amountMinor"),0) from cash_collections where "orderId"=o.id)
 -(select coalesce(sum("amountMinor"),0) from cash_payouts where "orderId"=o.id)
 +(select coalesce(sum("amountMinor"),0) from pms_postings where "orderId"=o.id and status='posted'))::int paid,
 (select jsonb_agg(jsonb_build_object('name',i."menuItemSnapshot"->>'name','qty',i.quantity,'value',i."linePriceMinor",'status',i.status) order by i.id) from order_items i where i."orderId"=o.id) items,
 (select jsonb_agg(jsonb_build_object('method',v.method,'amount',v."amountMinor",'status',v.status,'captured',v."capturedAt",'refund',v."refundedAmountMinor") order by v.id) from payments v where v."orderId"=o.id) payments
 FROM orders o left join paid_order_outlets po on po.order_id=o.id join outlets loc on loc.id=coalesce(po.outlet_id,o."outletId")
 left join live_test_orders lt on lt.order_id=o.id and lt.property_id=o."propertyId"
 left join users tu on tu.id=lt.operator_id
 left join rooms rm on rm.id=o."roomId" left join tables tb on tb.id=o."tableId"
 left join order_attributions a on a."orderId"=o.id left join users u on u.id=coalesce(a."staffId",(select "actorId" from order_events where "orderId"=o.id and revision=1 and "actorType"='staff'),o."createdByStaff")
 where o."propertyId"=${p} and not o."isSynthetic" and o.status<>'cart_pending' ${match} ${scope}
 ${from ? Prisma.sql`AND o."placedAt">=${from}` : Prisma.empty}
 ${until ? Prisma.sql`AND o."placedAt"<${until}` : Prisma.empty}
 ${f.batch ? Prisma.sql`AND o."retiredBatchId"=${f.batch}` : Prisma.empty}
 ${f.outlet ? Prisma.sql`AND loc.id=${f.outlet}` : Prisma.empty}
 ${f.origin === 'test' ? Prisma.sql`AND lt.order_id IS NOT NULL` : f.origin === 'regular' ? Prisma.sql`AND lt.order_id IS NULL` : Prisma.empty}
 ${f.tester ? Prisma.sql`AND lt.operator_id=${f.tester}` : Prisma.empty}
 ${f.staff ? Prisma.sql`AND u.id=${f.staff}` : Prisma.empty}
 ${f.search ? Prisma.sql`AND position(lower(${f.search}) in lower(concat_ws(' ',o.number,o."dailyNumber",u.name,rm.number,tb.label)))>0` : Prisma.empty}
 ), balances AS (select *,case when method='owner_internal' or stage in ('voided','cancelled','expired','refunded') then 0 else greatest(0,gross-discount-paid) end due from bills),
 result AS (select *,case when stage in ('voided','cancelled','expired','refunded') then 'inactive' when method='owner_internal' then 'executive' when due>0 then 'due' else 'paid' end status from balances)
 select * from result ${f.status ? Prisma.sql`WHERE status=${f.status}` : Prisma.empty} order by placed desc,id limit 1001`;
  return rows.map((r) => ({
    ...r,
    stamp: digest(r),
    backdated:
      !!r.entered &&
      ((!!until && r.entered >= until) || r.entered.getTime() - r.placed.getTime() > 60000),
  }));
}

async function lock(tx: Tx, p: string, a: StaffUserData) {
  await tx.$queryRaw`SELECT id FROM properties WHERE id=${p} FOR UPDATE`;
  const roles = await tx.$queryRaw<
    unknown[]
  >`SELECT id FROM role_assignments WHERE "userId"=${a.id} AND "propertyId"=${p} AND "outletId" IS NULL AND role='group_admin' FOR SHARE`;
  if (!roles.length) throw new ForbiddenException();
  return access(tx, p, a, true);
}
export async function savePrefs(
  tx: Tx,
  p: string,
  a: StaffUserData,
  b: z.infer<typeof preferences>,
) {
  const hotel = await lock(tx, p, a);
  if (hotel.version !== b.version)
    throw new ConflictException('Settings changed. Refresh and try again.');
  instant(b.start ?? undefined, hotel.zone);
  await tx.$executeRaw`INSERT INTO sales_retirement_settings VALUES (${p},${b.start},${b.days},${b.adminRead},${b.version + 1})
 ON CONFLICT(property_id) DO UPDATE SET start_local=excluded.start_local,review_days=excluded.review_days,
 allow_admin_read=excluded.allow_admin_read,version=excluded.version`;
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: a.id,
      action: 'sales.settings',
      targetType: 'property',
      targetId: p,
      reason: b.reason,
      before: hotel,
      after: b,
    },
  });
  return { version: b.version + 1 };
}
export async function commit(tx: Tx, p: string, a: StaffUserData, b: Decision) {
  const hotel = await lock(tx, p, a);
  const retiring = b.mode === 'retire',
    f = b.criteria,
    ids = b.rows.map((r) => r.id);
  const cutoff = instant(f.until, hotel.zone);
  if (
    new Set(ids).size !== ids.length ||
    f.state !== (retiring ? 'active' : 'archive') ||
    (retiring && (!cutoff || cutoff > new Date()))
  )
    throw new BadRequestException('Check selection and use a past end time for retirement.');
  await tx.$queryRaw`select id from orders where "propertyId"=${p} and id in (${Prisma.join(ids)}) order by id for update`;
  const rows = await selectSales(tx, p, hotel.zone, f, ids);
  const stamps = new Map(b.rows.map((r) => [r.id, r.stamp]));
  if (rows.length !== ids.length || rows.some((r) => r.stamp !== stamps.get(r.id)))
    throw new ConflictException('Selection changed. Refresh and review again.');
  if (retiring && rows.some((r) => r.checking || r.blocked))
    throw new ConflictException('Resolve open checks and in-progress activity first.');
  if (
    retiring &&
    !b.exceptions &&
    rows.some((r) => r.split || r.status === 'due' || r.status === 'executive' || r.backdated)
  )
    throw new BadRequestException('Review exceptions first.');
  const id = randomUUID(),
    total = rows.reduce((s, r) => s + r.gross, 0),
    count = rows.length;
  if (retiring) {
    await tx.$executeRaw`insert into sales_retirement_batches(id,property_id,label,reason,actor,criteria,count,total,digest)
 values(${id},${p},${b.label},${b.reason},${a.id},${JSON.stringify(f)}::jsonb,${count},${total},${digest(rows)})`;
    const saved =
      await tx.$executeRaw`insert into sales_retirement_snapshots(batch_id,order_id,snapshot,digest)
 select ${id},s->>'id',s,s->>'stamp' from jsonb_array_elements(${JSON.stringify(rows)}::jsonb) s`;
    if (saved !== count) throw new ConflictException('Backup failed.');
  }
  const changed =
    await tx.$executeRaw`update orders set "retiredBatchId"=${retiring ? id : null} where "propertyId"=${p} and id in (${Prisma.join(ids)})`;
  if (changed !== count) throw new ConflictException('Selection changed.');
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: a.id,
      action: 'sales.' + b.mode,
      targetType: 'sales_batch',
      targetId: id,
      reason: b.reason,
      after: {
        label: b.label,
        count,
        total,
        orders: rows.map((r) => ({ number: r.number, id: r.id, batch: r.batch ?? id })),
        exceptions: b.exceptions,
      },
    },
  });
  return { id, count, total };
}
