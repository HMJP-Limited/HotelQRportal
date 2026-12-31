import { consumeAdminAction } from '../auth/super-admin-action.js';
import { balances } from './settlement.js';
import { itemOffer } from './item-void.js';
import { syncFullVoid } from '../support/completed-void.js';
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
    direct: z.literal(true).optional(),
    order: z.uuid(),
    portion: z.strictObject({ sale: z.uuid(), amount: z.int().positive() }).optional(),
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
  property_id: string;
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
    order: { ...withTime(r.snapshot.order), portion: r.snapshot.portion },
    replacement: r.snapshot.replacement && withTime(r.snapshot.replacement),
    canDecide:
      (!r.snapshot.portion || can(r.snapshot.portion.destination, 'orders.reverse_approve')) &&
      r.state === 'pending' &&
      r.requester !== a.id &&
      can(r.outlet_id, 'orders.reverse_approve'),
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
type Portion = Awaited<ReturnType<typeof completedPortion>>;
type Snapshot = {
  portion?: Portion;
  order: Awaited<ReturnType<typeof bill>>;
  replacement: Awaited<ReturnType<typeof bill>> | null;
};
async function snapshot(
  tx: Tx,
  p: string,
  site: string,
  id: string,
  other: string | null,
  choice?: { sale: string; amount: number },
): Promise<Snapshot> {
  const ids = other ? [id, other] : [id];
  const locked = await tx.$queryRaw<
    { id: string }[]
  >`select id from active_orders where id=any(${ids}::text[]) and "propertyId"=${p} and "outletId"=${site} and not "isSynthetic" order by id for update`;
  if (locked.length !== ids.length) throw conflict();
  await tx.$queryRaw`select id from payments where "orderId"=any(${ids}::text[]) order by id for update`;
  const order = await bill(tx, p, site, id, !choice);
  if (choice) {
    if (other) throw conflict();
    const portion = await completedPortion(tx, p, id, choice.sale);
    if (portion.amount !== choice.amount) throw conflict();
    return { order, portion, replacement: null };
  }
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
        const authority = a.roles.some(
          (r) => r.role === 'director' && r.propertyId === p && !r.outletId,
        )
          ? 'director'
          : 'group_admin';
        if (b.direct) {
          if (
            !b.portion ||
            b.kind !== 'entry_error' ||
            b.replacement ||
            !a.familyId ||
            a.mcpGrantId ||
            a.lockedStation ||
            !a.roles.some((r) => r.propertyId === p && !r.outletId && r.role === authority) ||
            !consumeAdminAction(a) ||
            !(await paidOperators(tx, a.id, p)).some(
              (r) =>
                r.role === authority &&
                !r.outletId &&
                (authority === 'group_admin' || r.scope === 'property'),
            )
          )
            throw new ForbiddenException(
              'Direct void requires a hotel Director or Super Admin and fresh MFA.',
            );
        }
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
        if (b.portion && b.kind !== 'entry_error') throw conflict();
        const snap = await snapshot(tx, p, site, o.id, other?.id ?? null, b.portion);
        if (snap.portion && !can(snap.portion.destination, 'orders.reverse_request'))
          throw new ForbiddenException();
        const id = randomUUID();
        const linked = await tx.$queryRaw<
          unknown[]
        >`select 1 from paid_order_reversals where state<>'rejected' and (replacement_id=${o.id} or order_id=${other?.id ?? null})`;
        if (linked.length)
          throw new ConflictException('The retained order cannot itself be reversed.');
        if (b.direct) {
          const v = snap.portion;
          if (
            !v ||
            !can(site, 'orders.reverse_approve') ||
            !can(v.destination, 'orders.reverse_approve')
          )
            throw new ForbiddenException();
          // Pending dual-control requests can never be converted to direct voids.
          const existing = await tx.$queryRaw<
            unknown[]
          >`select 1 from paid_order_reversals where order_id=${o.id} and state<>'rejected'`;
          if (existing.length)
            throw new ConflictException('A reversal already exists for this order.');
          const correction = await applyPortion(
            tx,
            {
              id,
              order_id: o.id,
              outlet_id: site,
              property_id: p,
              requester: a.id,
              reason: b.reason,
              evidence: b.evidence,
              replacement_id: null,
              state: 'direct',
              snapshot: snap,
            },
            a.id,
            (authority === 'director' ? 'Director' : 'Super Admin') + ' direct void with MFA',
            v,
          );
          await log(o.id, 'direct_void', snap, {
            id,
            correction,
            actor: a.id,
            authority,
            mfaVerified: true,
            reason: b.reason,
            evidence: b.evidence,
            noFunds: true,
            paymentId: snap.order.payment,
            amountVoided: v.amount,
            amountRetained: v.keep,
            portion: v.sale,
            orderStatus: v.keep ? 'completed' : 'voided',
            paymentStatus: v.keep ? 'captured' : 'voided',
            refundIssued: false,
          });
          return {
            id: correction,
            state: 'voided',
            amountVoided: v.amount,
            amountRetained: v.keep,
          };
        }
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
        const snap = await snapshot(tx, p, r.outlet_id, id, r.replacement_id, r.snapshot.portion);
        if (snap.portion) {
          const requester = await permissions(tx, await reloadActor(tx, r.requester), p);
          if (
            !can(snap.portion.destination, 'orders.reverse_approve') ||
            ![r.outlet_id, snap.portion.destination].every((o) =>
              requester(o, 'orders.reverse_request'),
            )
          )
            throw new ForbiddenException();
        }
        const [same] = await tx.$queryRaw<
          unknown[]
        >`select 1 from paid_order_reversals where id=${r.id} and snapshot=${JSON.stringify(snap)}::jsonb`;
        if (!same) throw conflict();
        if (snap.portion) await applyPortion(tx, r, a.id, b.reason, snap.portion);
        else {
          await tx.payment.update({
            where: { id: snap.order.payment },
            data: { status: 'voided' },
          });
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
        status: state === 'approved' && !r.snapshot.portion?.keep ? 'voided' : 'captured',
        ...(r.snapshot.portion && {
          portion: r.snapshot.portion,
          originalAmount: r.snapshot.order.amount,
        }),
        refundIssued: false,
      });
      return { id: r.id, state };
    },
    { isolationLevel: 'Serializable', timeout: 15000 },
  );
}
// This is a financial correction only. Never put served items back into stock.
async function completedPortion(tx: Tx, p: string, id: string, sale: string) {
  const { before: o, protectedReason } = await inspect(tx, { id });
  if (
    protectedReason ||
    o.propertyId !== p ||
    o.status !== 'completed' ||
    o.diningCheckId ||
    o.paymentMethod !== 'manual_pos'
  )
    throw conflict();
  const { offer, parts, o: full } = await itemOffer(tx, id, true);
  const s = parts.find((x) => x.id === sale);
  if (
    !s ||
    !s.active ||
    s.shared ||
    s.net <= 0 ||
    s.net !== s.gross ||
    s.remaining ||
    s.total !== o.totalMinor ||
    full.idempotencyKey?.startsWith('breakfast:') ||
    full.items.some((i) => i.status !== 'delivered') ||
    parts.some((x) => x.credit || x.paid !== x.gross || !x.active || x.source !== o.outletId)
  )
    throw conflict();
  const pay = o.payments.find((x) => x.status === 'captured');
  if (!pay || pay.method !== o.paymentMethod) throw conflict();
  const sites = [o.outletId, s.destination];
  const blocked = await tx.$queryRaw<unknown[]>`select 1 where
 not exists(select from outlets where id=${s.destination} and "propertyId"=${p} and status='active')
 or exists(select from ps_plans where order_id=${id})
 or exists(select from paid_order_outlets where order_id=${id})
 or exists(select from transaction_reviews where "orderId"=${id} and status='pending')
 or exists(select from audit_logs where "targetId"=${id} and (action='pos.amount.requested' or (action='manual.payment.confirmed' and (after ?| array['batchId','offlineShift','verifiedBy']))))
 or (select count(*) from audit_logs where "targetId"=${id} and action='manual.payment.confirmed' and after->>'paymentId'=${pay.id})<>1
 or exists(select from split_receipts where order_id=${id} and (payment_id<>${pay.id} or collector<>${o.outletId} or ${o.totalMinor}::int<>${s.gross}::int))
 or exists(select from business_days b join payments t on t.id=${pay.id} where b."outletId"=any(${sites}::text[]) and b.status<>'open' and b."openedAt"<=coalesce(t."paidAt",t."createdAt") and b."closedAt">=coalesce(t."paidAt",t."createdAt"))
 or exists(select from stock_reservations where "orderId"=${id} and status not in ('fulfilled','released'))
 or exists(select from shift_stock_lines where order_id=${id} and line_id=any(${s.line_ids}::text[]) and deducted<>0)`;
  if (blocked.length) throw conflict();
  const lines = offer.lines.filter((l) => l.sale === sale).map((l) => ({ ...l, before: l.qty }));
  if (
    !lines.length ||
    lines.length !== s.line_ids.length ||
    lines.reduce((v, l) => v + l.amount, 0) !== s.gross
  )
    throw conflict();
  return {
    sale,
    section: s.section,
    destination: s.destination,
    outlet: s.outlet,
    amount: s.gross,
    keep: o.totalMinor - s.gross,
    lines,
    siblings: parts
      .filter((x) => x.id !== sale)
      .map((x) => ({ id: x.id, net: x.net, paid: x.paid, destination: x.destination }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}
export async function completedChoices(db: PrismaClient, a: StaffUserData, p: string, id: string) {
  return db.$transaction(async (tx) => {
    const can = await permissions(tx, a, p);
    const o = await tx.order.findFirst({
      where: { id, propertyId: p, status: 'completed', isSynthetic: false },
    });
    if (!o || !can(o.outletId, 'orders.reverse_request')) throw new ForbiddenException();
    await bill(tx, p, o.outletId, id, false);
    const choices = [];
    for (const part of await balances(tx, [id])) {
      if (!can(part.destination, 'orders.reverse_request')) continue;
      try {
        const { sale, section, outlet, amount, keep, lines } = await completedPortion(
          tx,
          p,
          id,
          part.id,
        );
        choices.push({
          sale,
          section,
          outlet,
          amount,
          keep,
          lines: lines.map(({ qty, name }) => ({ qty, name })),
        });
      } catch (e) {
        if (!(e instanceof ConflictException)) throw e;
      }
    }
    return choices;
  });
}
async function applyPortion(tx: Tx, r: Row, actor: string, decision: string, v: Portion) {
  const id = r.order_id,
    full = v.keep === 0,
    now = new Date();
  const credit = await tx.managerActionRequest.create({
    data: {
      orderId: id,
      propertyId: r.property_id,
      requestedBy: r.requester,
      approvedBy: actor,
      approvalReason: decision,
      decidedAt: now,
      executedAt: now,
      reason: r.reason,
      action: full ? 'void' : 'partial_void',
      amountMinor: v.amount,
      status: 'completed',
      idempotencyKey: 'split-void:' + v.sale,
    },
  });
  await tx.$executeRaw`insert into order_item_voids(action_id,order_id,recorded_by,lines) values(${credit.id},${id},${actor},${JSON.stringify(v.lines)}::jsonb)`;
  if (full) await syncFullVoid(tx, r.property_id, id, actor, credit.id);
  const items = await tx.orderItem.updateMany({
    where: { id: { in: v.lines.map((l) => l.id) }, orderId: id, status: 'delivered' },
    data: { status: 'voided', voidReason: r.reason },
  });
  if (items.count !== v.lines.length) throw conflict();
  const change = await tx.payment.updateMany({
    where: {
      id: r.snapshot.order.payment,
      orderId: id,
      status: 'captured',
      amountMinor: v.keep + v.amount,
    },
    data: full ? { status: 'voided' } : { amountMinor: v.keep },
  });
  if (change.count !== 1) throw conflict();
  await tx.$executeRaw`update prep_tickets set stage='cancelled',change='CANCEL',revision=revision+1,updated=now() where order_id=${id} and section=${v.section} and stage='waiting' and archived_at is null`;
  const updated = await tx.order.update({
    where: { id },
    data: {
      revision: { increment: 1 },
      financialRevision: { increment: 1 },
      ...(full && { status: 'voided', cancelReason: r.reason, cancelledAt: now }),
    },
  });
  await tx.orderEvent.create({
    data: {
      orderId: id,
      actorId: actor,
      actorType: 'staff',
      revision: updated.revision,
      fromStatus: 'completed',
      toStatus: updated.status,
      note: r.reason,
    },
  });
  const after = await balances(tx, [id]);
  if (
    !after.some((x) => x.id === v.sale && x.voided && !x.net) ||
    after.some((x) => x.due || x.remaining) ||
    after.length !== 1 + v.siblings.length ||
    v.siblings.some(
      (b) =>
        !after.some(
          (x) =>
            x.id === b.id &&
            x.net === b.net &&
            x.paid === b.paid &&
            x.destination === b.destination,
        ),
    )
  )
    throw conflict();
  await tx.$executeRaw`update shift_report set detail=jsonb_set(detail-'completion','{correction}',to_jsonb(${r.id}::text)) where property_id=${r.property_id} and (coalesce(detail->'latest',detail)->'bills' @> jsonb_build_array(jsonb_build_object('number',${updated.number}::text)) or coalesce(detail->'latest',detail)->'receipts' @> jsonb_build_array(jsonb_build_object('number',${updated.number}::text)))`;
  return credit.id;
}
