import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { myTasks } from '../staff/tasks.js';
import { paidOperators, reloadActor } from './transaction-policy.js';
import { inspect } from './order-deletion.js';
import { settleOrderStock } from '../catalog/catalog-inventory.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';

const reason = z.string().trim().min(5).max(240);
export const reversalInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('request'),
    order: z.uuid(),
    amount: z.int().positive(),
    revision: z.int().nonnegative(),
    kind: z.enum(['duplicate', 'entry_error']),
    replacement: z.string().trim().max(80).optional(),
    reason,
    evidence: z.string().trim().min(8).max(400),
    noFunds: z.literal(true),
  }),
  z.strictObject({ action: z.literal('approve'), id: z.uuid(), reason, verified: z.literal(true) }),
  z.strictObject({ action: z.literal('reject'), id: z.uuid(), reason }),
]);
type Tx = Prisma.TransactionClient;
type Input = z.infer<typeof reversalInput>;
async function permissions(tx: Tx, a: StaffUserData, p: string) {
  if (a.lockedStation || !a.roles.some((r) => r.propertyId === p)) throw new ForbiddenException();
  const user = await reloadActor(tx, a.id);
  const operators = await paidOperators(tx, a.id, p);
  const grants = await myTasks(tx, user);
  return (o: string, task: 'orders.reverse_request' | 'orders.reverse_approve') =>
    operators.some((r) => !r.outletId || r.outletId === o) ||
    grants.some(
      (g) => g.propertyId === p && (!g.outletId || g.outletId === o) && g.tasks.includes(task),
    );
}
type Row = {
  id: string;
  order_id: string;
  replacement_id: string | null;
  outlet_id: string;
  requester: string;
  reason: string;
  evidence: string;
  state: string;
  snapshot: Snapshot;
};
export async function reversalList(db: PrismaClient, a: StaffUserData, p: string) {
  const can = await permissions(db, a, p);
  const sites = await db.outlet.findMany({
    where: { propertyId: p, status: 'active' },
    select: { id: true },
  });
  const ids = sites
    .map((s) => s.id)
    .filter((o) => can(o, 'orders.reverse_approve') || can(o, 'orders.reverse_request'));
  if (!ids.length) throw new ForbiddenException();
  const rows = await db.$queryRaw<
    (Row & {
      name: string;
      outlet: string;
      requested_at: Date;
      decision: string | null;
      decided_at: Date | null;
      reviewedBy: string | null;
    })[]
  >`
 select r.*,u.name,o."nameI18n"->>'en' outlet,v.name "reviewedBy" from paid_order_reversals r join users u on u.id=r.requester join outlets o on o.id=r.outlet_id left join users v on v.id=r.reviewer
 where r.property_id=${p} and r.outlet_id=any(${ids}::text[]) and (r.state='pending' or r.decided_at>=now()-interval '30 days') order by (r.state='pending') desc,r.requested_at desc`;
  const visible = rows.filter(
    (r) => r.requester === a.id || can(r.outlet_id, 'orders.reverse_approve'),
  );
  const times = new Map(
    (
      await db.payment.findMany({
        where: {
          id: {
            in: visible.flatMap((r) =>
              r.snapshot.replacement
                ? [r.snapshot.order.payment, r.snapshot.replacement.payment]
                : [r.snapshot.order.payment],
            ),
          },
          order: { propertyId: p },
        },
        select: { id: true, paidAt: true, capturedAt: true, provider: true, createdAt: true },
      })
    ).map((t) => [
      t.id,
      t.paidAt ?? t.capturedAt ?? (t.provider === 'hotel_manual' ? t.createdAt : null),
    ]),
  );
  const withTime = (b: Snapshot['order']) => ({ ...b, paidAt: times.get(b.payment) ?? null });
  return visible.map((r) => ({
    id: r.id,
    staff: r.name,
    reviewedBy: r.reviewedBy,
    decision: r.decision,
    at: r.requested_at,
    outlet: r.outlet,
    state: r.state,
    reason: r.reason,
    evidence: r.evidence,
    order: withTime(r.snapshot.order),
    replacement: r.snapshot.replacement && withTime(r.snapshot.replacement),
    canDecide:
      r.state === 'pending' && r.requester !== a.id && can(r.outlet_id, 'orders.reverse_approve'),
  }));
}
const conflict = () =>
  new ConflictException(
    'Bill changed, protected or already settled. Refresh and refer genuine refunds to Finance.',
  );
async function bill(tx: Tx, p: string, site: string, id: string, source: boolean) {
  const { before: o, protectedReason } = await inspect(tx, { id });
  if (o.propertyId !== p || o.outletId !== site) throw new ForbiddenException();
  const paid = o.payments.filter((t) => t.status !== 'failed');
  const t = paid[0];
  if (
    !t ||
    paid.length !== 1 ||
    t.status !== 'captured' ||
    t.provider !== 'hotel_manual' ||
    !['manual_pos', 'manual_transfer'].includes(t.method) ||
    t.amountMinor !== o.totalMinor ||
    t.refundedAmountMinor ||
    o.cashCollections.length ||
    o.cashPayouts.length ||
    o.managerActions.length ||
    ['voided', 'cancelled', 'expired', 'refunded'].includes(o.status)
  )
    throw conflict();
  if (source) {
    if (protectedReason || o.status !== 'placed' || o.diningCheckId) throw conflict();
    const linked =
      await tx.$queryRaw`select 1 where exists(select from split_sales where order_id=${id})
 or exists(select from ps_plans where order_id=${id})
 or exists(select from paid_order_outlets where order_id=${id})
 or exists(select from transaction_reviews where "orderId"=${id} and status='pending')
 or exists(select from prep_tickets where order_id=${id} and (destination<>${site} or stage not in ('waiting','pending','queued','cancelled')))
 or exists(select from order_items where "orderId"=${id} and status<>'pending')
 or exists(select from audit_logs where "targetId"=${id} and (action='pos.amount.requested' or (action='manual.payment.confirmed' and (after->>'batchId' is not null or after->>'offlineShift' is not null or after->>'allocation' is not null))))
 or exists(select from stock_reservations where "orderId"=${id} and status='fulfilled')
 or exists(select from business_days b join payments t on t.id=${t.id} where b."outletId"=${site} and b.status<>'open' and b."openedAt"<=coalesce(t."paidAt",t."createdAt") and b."closedAt">=coalesce(t."paidAt",t."createdAt"))`;
    if ((linked as unknown[]).length) throw conflict();
  }
  const items = await tx.$queryRaw<
    { sku: string; name: string; quantity: number; price: number }[]
  >`select m.sku,m."baseNameI18n"->>'en' as name,sum(i.quantity)::int quantity,i."unitPriceMinor" price from order_items i join outlet_menu_items x on x.id=i."outletMenuItemId" join menu_items m on m.id=x."menuItemId" where i."orderId"=${id} and i.status not in ('cancelled','voided') group by m.id,i."unitPriceMinor" order by m.id,i."unitPriceMinor"`;
  const credit = await tx.orderAttribution.findUnique({ where: { orderId: id } });
  return {
    id,
    number: o.number,
    daily: o.dailyNumber,
    placed: o.placedAt,
    amount: o.totalMinor,
    currency: o.currency,
    method: t.method,
    payment: t.id,
    reference: t.providerRef,
    revision: o.revision,
    financialRevision: o.financialRevision,
    items,
    credit: credit?.version ?? 0,
  };
}
type Snapshot = {
  order: Awaited<ReturnType<typeof bill>>;
  replacement: Awaited<ReturnType<typeof bill>> | null;
};
async function snapshot(
  tx: Tx,
  p: string,
  site: string,
  id: string,
  other: string | null,
): Promise<Snapshot> {
  const ids = other ? [id, other] : [id];
  const locked = await tx.$queryRaw<
    { id: string }[]
  >`select id from active_orders where id=any(${ids}::text[]) and "propertyId"=${p} and "outletId"=${site} and not "isSynthetic" order by id for update`;
  if (locked.length !== ids.length) throw conflict();
  await tx.$queryRaw`select id from payments where "orderId"=any(${ids}::text[]) order by id for update`;
  const order = await bill(tx, p, site, id, true);
  const replacement = other ? await bill(tx, p, site, other, false) : null;
  if (
    replacement &&
    (!order.items.length ||
      order.currency !== replacement.currency ||
      order.amount !== replacement.amount ||
      JSON.stringify(order.items) !== JSON.stringify(replacement.items))
  )
    throw new ConflictException(
      'The retained order must match the outlet, items, quantities, prices and total.',
    );
  return { order, replacement };
}
export async function reversePaid(db: PrismaClient, a: StaffUserData, p: string, b: Input) {
  return db.$transaction(
    async (tx) => {
      const can = await permissions(tx, a, p);
      const log = async (id: string, action: string, before: object, after: object) =>
        tx.auditLog.create({
          data: {
            propertyId: p,
            actorType: 'staff',
            actorId: a.id,
            targetType: 'order',
            targetId: id,
            action: 'order.reversal_' + action,
            reason: b.reason,
            before: JSON.parse(JSON.stringify(before)),
            after: JSON.parse(JSON.stringify(after)),
          },
        });
      if (b.action === 'request') {
        const o = await tx.order.findFirst({
          where: { id: b.order, propertyId: p, isSynthetic: false, outlet: { status: 'active' } },
        });
        if (!o || !can(o.outletId, 'orders.reverse_request')) throw new ForbiddenException();
        if (o.financialRevision !== b.revision || o.totalMinor !== b.amount) throw conflict();
        const site = o.outletId;
        if ((b.kind === 'duplicate') !== !!b.replacement)
          throw new BadRequestException('Supply the full retained order number for a duplicate.');
        const other = b.replacement
          ? await tx.order.findFirst({
              where: { propertyId: p, outletId: site, number: b.replacement, isSynthetic: false },
            })
          : null;
        if (b.replacement && (!other || other.id === o.id))
          throw new BadRequestException('Choose a different retained bill at this outlet.');
        const snap = await snapshot(tx, p, site, o.id, other?.id ?? null);
        const id = randomUUID();
        const linked = await tx.$queryRaw<
          unknown[]
        >`select 1 from paid_order_reversals where state<>'rejected' and (replacement_id=${o.id} or order_id=${other?.id ?? null})`;
        if (linked.length)
          throw new ConflictException('The retained order cannot itself be reversed.');
        const n =
          await tx.$executeRaw`insert into paid_order_reversals(id,property_id,outlet_id,order_id,replacement_id,requester,reason,evidence,snapshot) values(${id},${p},${site},${o.id},${other?.id ?? null},${a.id},${b.reason},${b.evidence},${JSON.stringify(snap)}::jsonb) on conflict do nothing`;
        if (!n) throw new ConflictException('A reversal already exists for this order.');
        await log(o.id, 'requested', snap, {
          id,
          kind: b.kind,
          evidence: b.evidence,
          noFunds: true,
          requester: a.id,
          replacementId: other?.id ?? null,
        });
        return { id, state: 'pending' };
      }
      const [r] = await tx.$queryRaw<
        Row[]
      >`select * from paid_order_reversals where id=${b.id} and property_id=${p} for update`;
      if (!r || r.requester === a.id || !can(r.outlet_id, 'orders.reverse_approve'))
        throw new ForbiddenException('A different authorised reviewer is required.');
      if (r.state !== 'pending') throw conflict();
      const state = b.action === 'approve' ? 'approved' : 'rejected';
      const id = r.order_id;
      if (b.action === 'approve') {
        const snap = await snapshot(tx, p, r.outlet_id, id, r.replacement_id);
        const [same] = await tx.$queryRaw<
          unknown[]
        >`select 1 from paid_order_reversals where id=${r.id} and snapshot=${JSON.stringify(snap)}::jsonb`;
        if (!same) throw conflict();
        await tx.payment.update({ where: { id: snap.order.payment }, data: { status: 'voided' } });
        const changed = await tx.order.update({
          where: { id },
          data: {
            status: 'voided',
            cancelReason: r.reason,
            cancelledAt: new Date(),
            revision: { increment: 1 },
            financialRevision: { increment: 1 },
          },
        });
        await tx.orderEvent.create({
          data: {
            orderId: id,
            actorType: 'staff',
            actorId: a.id,
            fromStatus: 'placed',
            toStatus: 'voided',
            revision: changed.revision,
            note: b.reason,
          },
        });
        await tx.$executeRaw`update prep_tickets set stage='cancelled',change='CANCEL',revision=revision+1,print_state='pending',printed_by=null,updated=now() where order_id=${id} and stage<>'cancelled'`;
        await settleOrderStock(tx, id, 'release', a.id);
        await enqueueOrderNotification(tx, changed);
        await tx.$executeRaw`update shift_report set detail=jsonb_set(detail-'completion','{correction}',to_jsonb(${r.id}::text)) where property_id=${p} and ((starts<=${changed.placedAt} and ends>${changed.placedAt}) or shift_id in(select shift_id from order_shift_credit where order_id=${id}))`;
      }
      await tx.$executeRaw`update paid_order_reversals set state=${state},reviewer=${a.id},decision=${b.reason},decided_at=now() where id=${r.id}`;
      await log(id, state, r.snapshot, {
        id: r.id,
        requester: r.requester,
        reviewer: a.id,
        evidence: r.evidence,
        requestReason: r.reason,
        replacementId: r.replacement_id,
        paymentId: r.snapshot.order.payment,
        status: state === 'approved' ? 'voided' : 'captured',
        refundIssued: false,
      });
      return { id: r.id, state };
    },
    { isolationLevel: 'Serializable', timeout: 15000 },
  );
}
