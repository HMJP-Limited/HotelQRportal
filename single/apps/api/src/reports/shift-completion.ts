import type { PrismaClient, StaffShift } from '@prisma/client';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import { summary, outletSelect } from '../finance/pos-summary.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { Logger } from '@nestjs/common';

// Only the scheduler may close a bill. A preview, export or report GET is never a command.
export async function finishBalanced(
  db: PrismaClient,
  due: Date,
  loyalty?: Pick<LoyaltyService, 'awardOrder'>,
) {
  const jobs = await db.$queryRaw<{ p: string; id: string }[]>`
 select r.property_id p,s.id from shift_report r join staff_shifts s
 on r.property_id=s."propertyId" and s.id=r.shift_id and s."userId"=r.staff_id
 and s."startsAt"=r.starts and s."endsAt"=r.ends and coalesce(s."outletId",'*')=r.scope
 where s.status<>'cancelled' and r.ends<=${due} and not(r.detail ? 'correction')
 and (coalesce(r.detail->'latest',r.detail)->'totals'->>'outstanding')::numeric=0
 and (r.detail->'completion' is null or (r.detail->'completion'->>'remaining')::int>0
 and (r.detail->'completion'->>'checked')::timestamptz<now()-interval '5 minutes')
 order by r.detail->'completion'->>'checked' nulls first, r.ends limit 20`;
  for (const { p, id } of jobs)
    await runWithTenantScope([p], async () => {
      try {
        await db.$transaction(
          async (tx) => {
            const [s] = await tx.$queryRaw<(StaffShift & { previous: number })[]>`
 select s.*,coalesce((r.detail->'completion'->>'completed')::int,0) as previous
 from staff_shifts s join shift_report r on r.property_id=s."propertyId" and s.id=r.shift_id and s."userId"=r.staff_id
 and s."startsAt"=r.starts and s."endsAt"=r.ends and coalesce(s."outletId",'*')=r.scope
 where s."propertyId"=${p} and s.id=${id} and s.status<>'cancelled' and s."endsAt"<=${due} and not(r.detail ? 'correction')
 and (coalesce(r.detail->'latest',r.detail)->'totals'->>'outstanding')::numeric=0
 for update of s,r skip locked`;
            if (!s) return;
            const sites = await tx.outlet.findMany({
              where: { propertyId: p, ...(s.outletId && { id: s.outletId }) },
              select: outletSelect,
            });
            if (!sites.length) return;
            const ids: string[] = [];
            const live = await summary(tx, sites, {
              start: s.startsAt,
              end: s.endsAt,
              operator: s.userId,
              scope: 'mine_all',
              timed: true,
              shiftReport: true,
              completionIds: ids,
            });
            if (live.totals.outstanding !== 0) {
              await tx.$executeRaw`update shift_report set detail=jsonb_set(detail-'completion','{correction}','"balance changed"'::jsonb) where property_id=${p} and shift_id=${id} and starts=${s.startsAt} and ends=${s.endsAt} and staff_id=${s.userId} and scope=${s.outletId ?? '*'}`;
              return;
            }
            // Re-check the entire guest check, not a rounded split share. Do not invent proof of delivery.
            const orders = ids.length
              ? await tx.$queryRaw<
                  {
                    id: string;
                    number: string;
                    revision: number;
                    status: string;
                    deliveredAt: Date | null;
                    loyaltyAccountId: string | null;
                  }[]
                >`
 select o.id,o.number,o.revision,o.status,o."deliveredAt",o."loyaltyAccountId" from orders o
 join order_financial_checks f on f.id=o.id and f."propertyId"=o."propertyId"
 where o.id=any(${ids}::text[]) and o."propertyId"=${p} and not o."isSynthetic" and o."retiredBatchId" is null
 and o.status in ('placed','accepted','preparing','ready','delivered') and f.net_total>0 and f.due=0 and cardinality(f.issues)=0
 and (o."scheduledFor" is null or o."scheduledFor"<=now() at time zone 'UTC')
 and not exists(select from staff_support_requests a where a.order_id=o.id and a.state='open')
 and not exists(select from transaction_reviews a where a."orderId"=o.id and a.status='pending')
 and not exists(select from manager_action_requests a where a."orderId"=o.id and a.status not in ('completed','rejected','superseded','cancelled'))
 and not exists(select from payments a where a."orderId"=o.id and a.status not in ('captured','cancelled','failed'))
 and not exists(select from delivery_exceptions a where a."orderId"=o.id and a.status in ('pending','failed'))
 and not exists(select from delivery_proofs a where a."orderId"=o.id and a.status='pending')
 and not exists(select from prep_tickets a where a.order_id=o.id and a.stage='issue')
 and not exists(select from store_periods22 a where a.property_id=${p} and a.opened_by is null and a.through_day>=(o."placedAt" at time zone 'UTC' at time zone ${live.zone})::date)
 order by o.id for update of o`
              : [];
            const closed = new Set<string>();
            const now = new Date();
            for (const o of orders) {
              if (o.loyaltyAccountId && !loyalty) continue;
              await tx.order.update({
                where: { id: o.id, revision: o.revision },
                data: {
                  status: 'completed',
                  deliveredAt: o.deliveredAt ?? now,
                  revision: { increment: 1 },
                },
              });
              await tx.orderItem.updateMany({
                where: { orderId: o.id, status: { in: ['pending', 'preparing', 'done', 'ready'] } },
                data: { status: 'delivered' },
              });
              await settleOrderStock(tx, o.id, 'fulfill');
              if (o.loyaltyAccountId) await loyalty!.awardOrder(tx, o.id);
              await tx.$executeRaw`update prep_tickets set archived_at=now(),updated=now(),revision=revision+1 where order_id=${o.id} and archived_at is null and stage<>'cancelled'`;
              await tx.orderEvent.create({
                data: {
                  orderId: o.id,
                  actorType: 'system',
                  fromStatus: o.status,
                  toStatus: 'completed',
                  revision: o.revision + 1,
                  note: 'Automatic close · balanced shift ' + id,
                },
              });
              await tx.auditLog.create({
                data: {
                  propertyId: p,
                  actorType: 'system',
                  action: 'shift.balanced.completed',
                  targetType: 'order',
                  targetId: o.id,
                  before: { status: o.status, revision: o.revision },
                  after: {
                    shift: id,
                    staff: s.userId,
                    end: s.endsAt.toISOString(),
                    status: 'completed',
                    revision: o.revision + 1,
                  },
                },
              });
              closed.add(o.number);
            }
            const completion = {
              checked: now.toISOString(),
              completed: s.previous + closed.size,
              remaining: ids.length - closed.size,
            };
            // Retain first issue, recompute the rolling view including changed attribution and subsequent adjustments.
            const latest = {
              property: live.property,
              operator: live.operator,
              zone: live.zone,
              currency: live.currency,
              totals: live.totals,
              items: live.items,
              issued: live.issued,
              bills: live.bills.map(
                ({
                  number,
                  at,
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
                  number,
                  at,
                  status: closed.has(number) ? 'completed' : status,
                  due,
                  amount,
                  outlet,
                  method,
                  dailyNumber,
                  destination,
                  split,
                  splitSource,
                  splitSourceId,
                }),
              ),
              receipts: live.receipts.map(({ number, at, method, amount }) => ({
                number,
                at,
                method,
                amount,
              })),
            };
            await tx.$executeRaw`update shift_report set detail=detail||${JSON.stringify({ completion, latest })}::jsonb where property_id=${p} and shift_id=${id} and starts=${s.startsAt} and ends=${s.endsAt} and staff_id=${s.userId} and scope=${s.outletId ?? '*'}`;
          },
          { isolationLevel: 'Serializable', timeout: 45000 },
        );
      } catch (e) {
        Logger.warn(
          'Balanced shift close will retry ' + id + ' ' + (e instanceof Error ? e.name : 'error'),
          'Reports',
        );
      }
    });
}
