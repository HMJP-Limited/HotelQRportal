import type { PrismaClient } from '@prisma/client';
import { billPayments, billPaymentState } from '../finance/bill-balance.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';

// Run in the printer worker even when Windows handles physical printing.
export async function acceptPaidKitchen(db: PrismaClient, limit = 100) {
  const jobs = await db.$queryRaw<{ id: string }[]>`
 select q.order_id id from kitchen_payment_events q join orders o on o.id=q.order_id
 where (o."releaseAt" is null or o."releaseAt"<=now() at time zone 'UTC')
 and o.status<>'cart_pending' order by q.queued_at limit ${limit}`;
  for (const { id } of jobs)
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`select id from orders where id=${id} for update`;
      if (!(await tx.$executeRaw`delete from kitchen_payment_events where order_id=${id}`)) return;
      const o = await tx.order.findUnique({ where: { id }, include: billPayments });
      if (
        !o ||
        o.isSynthetic ||
        !['placed', 'accepted', 'preparing'].includes(o.status) ||
        billPaymentState(o) !== 'paid'
      )
        return;
      const [live] = await tx.$queryRaw<
        { id: string }[]
      >`select id from active_orders where id=${id}
    and not exists(select from active_owner_orders where order_id=${id} and state not in ('approved','personal'))
    and not coalesce((select action='kitchen.queue_hidden' from audit_logs where "targetId"=${id}
     and "targetType"='kds_ticket' and action in ('kitchen.queue_hidden','kitchen.queue_restored') order by "createdAt" desc limit 1),false)`;
      if (!live) return;
      const parts = await tx.$queryRaw<
        { id: string }[]
      >`select id from prep_tickets where order_id=${id} for update`;
      if (parts.length) {
        const moved =
          await tx.$executeRaw`update prep_tickets set stage='accepted',accepted_at=now(),updated=now()
    where order_id=${id} and archived_at is null and stage='waiting' and issue is null`;
        if (!moved) return;
      }
      if (o.status !== 'placed') return;
      const changed = await tx.order.update({
        where: { id },
        data: { status: 'accepted', acceptedAt: new Date(), revision: { increment: 1 } },
      });
      await tx.orderEvent.create({
        data: {
          orderId: id,
          fromStatus: 'placed',
          toStatus: 'accepted',
          actorType: 'system',
          revision: changed.revision,
          note: 'Automatically accepted after full payment',
        },
      });
      await enqueueOrderNotification(tx, changed);
    });
}
