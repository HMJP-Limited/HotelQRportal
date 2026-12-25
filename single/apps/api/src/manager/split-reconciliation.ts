import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { allowed, balances, policy, registerSales } from './settlement.js';
type Tx = Prisma.TransactionClient;
type Candidate = {
  id: string;
  number: string;
  total: number;
  revision: number;
  currency: string;
  source: string;
  destinations: string[];
  missing: boolean;
  open: boolean;
  canArchive: boolean;
  sections: string[];
  stamp: string;
  placed: Date;
};
export const correction = z.strictObject({
  id: z.uuid(),
  stamp: z.string().min(1).max(2000),
  mode: z.enum(['archive', 'allocate']),
  reason: z.string().trim().min(5).max(200),
  verified: z.literal(true),
});

export async function review(tx: Tx, p: string, a: StaffUserData, only?: string) {
  if (
    a.lockedStation ||
    !a.roles.some(
      (r) => r.propertyId === p && ['group_admin', 'property_admin', 'manager'].includes(r.role),
    )
  )
    throw new ForbiddenException();
  const candidates = await tx.$queryRaw<Candidate[]>`
 select o.id,o.number,o."totalMinor" as total,o."financialRevision" as revision,o.currency,o."placedAt" placed,
 o."outletId" as source,array_agg(distinct t.destination) destinations,
 array_agg(distinct (d."nameI18n"->>'en')||' · '||t.section) sections,
 concat(o."financialRevision",':',o.revision,':',string_agg(concat(t.id,'/',t.revision,'/',t.stage,'/',t.print_state,'/',t.archived_at),',' order by t.id)) stamp,
 not exists(select from split_sales where order_id=o.id) as missing,
 bool_and(t.stage='waiting' and t.print_state not in ('printing','claimed') and t.archived_at is null) and o."placedAt" < (now() at time zone 'UTC')-interval '30 minutes' as "canArchive",
 bool_and(not exists(select from business_days b where b."propertyId"=o."propertyId" and b."outletId" in (o."outletId",t.destination)
 and b.status<>'open' and b."openedAt"<=o."placedAt" and (b."closedAt" is null or b."closedAt">=o."placedAt"))) as open
 from orders o join prep_tickets t on t.order_id=o.id join outlets d on d.id=t.destination
 where o."retiredBatchId" is null and o."propertyId"=${p} and not o."isSynthetic" and (${only ?? null}::text is null or o.id=${only ?? null})
 and o."diningCheckId" is null and o."paymentMethod" in ('manual_pos','manual_transfer')
 and o.status in ('placed','accepted','preparing','ready','delivered','completed')
 and t.stage<>'cancelled' and o."totalMinor">0
 and not exists(select from payments where "orderId"=o.id and (status<>'captured' or coalesce("refundedAmountMinor",0)>0))
 and (select sum("amountMinor") from payments where "orderId"=o.id)=o."totalMinor"
 and (not exists(select from split_sales where order_id=o.id) or exists(select from prep_tickets where order_id=o.id and stage='waiting' and archived_at is null))
 group by o.id having bool_or(t.destination<>o."outletId") order by o."placedAt" desc`;
  return candidates.filter(
    (r) =>
      (r.canArchive || r.missing) &&
      [r.source, ...r.destinations].every((id) => allowed(a, p, id, 'manage')),
  );
}
export async function reconcile(
  tx: Tx,
  p: string,
  a: StaffUserData,
  input: z.infer<typeof correction>,
) {
  const { id, stamp, mode, reason } = input;
  await tx.$queryRaw`select id from active_orders where id=${id} and "propertyId"=${p} for update`;
  const [c] = await review(tx, p, a, id);
  if (!c || c.stamp !== stamp)
    throw new ConflictException('Order changed or outside your scope. Refresh the review.');
  if (mode === 'archive') {
    if (!c.canArchive)
      throw new ConflictException(
        'Only untouched waiting tickets on settled orders can be archived.',
      );
    await tx.$executeRaw`update prep_tickets set archived_at=now() where order_id=${id} and stage='waiting'`;
  } else {
    if (!c.missing || !c.open || !(await policy(tx, p)).enabled)
      throw new ConflictException(
        'Allocation unavailable. Review settlement settings and closed days.',
      );
    await registerSales(tx, id, undefined, true);
    const parts = await balances(tx, [id]);
    if (
      !parts.length ||
      parts.some((v) => v.due !== 0) ||
      parts.reduce((n, v) => v.net + n, 0) !== c.total
    )
      throw new ConflictException('Amounts do not reconcile. Review with Finance.');
  }
  const parts = await balances(tx, [id]);
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: a.id,
      actorType: 'staff',
      action: 'split.reconcile.' + mode,
      targetType: 'order',
      targetId: id,
      reason,
      before: { stamp, total: c.total, missing: c.missing, sections: c.sections },
      after: {
        mode,
        parts: parts.map((v) => ({
          id: v.id,
          staff: v.staff_id,
          destination: v.destination,
          net: v.net,
          due: v.due,
        })),
      },
    },
  });
  return { ok: true };
}
