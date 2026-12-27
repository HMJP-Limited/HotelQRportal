import { syncFullVoid } from '../support/completed-void.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { settleStockReservation } from '../catalog/catalog-inventory.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { enqueueOrderNotification } from '../notification/notification-outbox.js';
import { balances, divide } from './settlement.js';
import { authorize, decide, queue, type Decision } from './transaction-policy.js';
import { ownsProperty } from './order-deletion.js';
import { voidAllocations, type VoidedLine } from './void-lines.js';

type Tx = Prisma.TransactionClient;
const itemSelection = z.strictObject({ id: z.uuid(), qty: z.int().positive() });
export const itemVoidRequest = z.strictObject({
  orderId: z.uuid(),
  revision: z.int().positive(),
  orderRevision: z.int().positive(),
  action: z.enum(['partial_void', 'void']),
  amountMinor: z.int().positive(),
  reason: z.string().trim().min(5).max(200),
  assign: z.uuid().optional(),
  items: z.array(itemSelection).min(1).max(500),
});
type Input = z.infer<typeof itemVoidRequest>;
const stale = () =>
  new ConflictException('The bill or its preparation has changed. Refresh and review the items.');
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export async function itemOffer(tx: Tx, id: string, includeNames: boolean) {
  const o = await tx.order.findFirstOrThrow({
    where: { id, isSynthetic: false },
    include: {
      items: { orderBy: { id: 'asc' } },
      outlet: { select: { nameI18n: true } },
      attribution: true,
      managerActions: { where: { status: { notIn: ['superseded', 'rejected'] } } },
      events: { where: { revision: 1, actorType: 'staff' }, take: 1 },
      _count: {
        select: {
          cashCollections: true,
          cashPayouts: true,
          cashMovements: true,
          firsRecords: true,
          pmsPostings: true,
          loyaltyEntries: true,
        },
      },
      payments: { where: { status: { notIn: ['failed', 'voided'] } }, select: { id: true } },
      promoRedemption: true,
    },
  });
  const records = (await voidAllocations(tx, [id]))(id);
  const previous = records.flatMap((r) => r.lines);
  // Allocate the original credit against pre-void values, never against a prorated preview.
  const parts = await balances(tx, [id], 'assign-void');
  const legacy = o.managerActions.filter(
    (a) =>
      ['void', 'partial_void'].includes(a.action) &&
      a.status === 'completed' &&
      !a.idempotencyKey.startsWith('split-void:') &&
      !records.some((r) => r.action_id === a.id),
  );
  const blocked =
    o.diningCheckId ||
    o.paymentMethod === 'owner_internal' ||
    o.idempotencyKey?.startsWith('breakfast:') ||
    o.payments.length ||
    o.promoRedemption ||
    Object.values(o._count).some(Boolean) ||
    o.managerActions.some(
      (a) => a.status !== 'completed' || !['void', 'partial_void'].includes(a.action),
    ) ||
    legacy.length > 1;
  const remaining = o.totalMinor - sum(o.managerActions.map((a) => a.amountMinor));
  const attribution = o.attribution?.staffId ?? o.events[0]?.actorId ?? null;
  const name =
    includeNames && !parts.length && attribution
      ? (await tx.user.findUnique({ where: { id: attribution }, select: { name: true } }))?.name
      : null;
  const removed = (key: 'tax' | 'tip' | 'sub' | 'service') => sum(previous.map((l) => l[key]));
  const groups = parts.length
    ? parts.filter((p) => !p.voided)
    : [
        {
          id: null,
          code: o.dailyNumber ?? o.number,
          outlet: (o.outlet.nameI18n as { en: string }).en,
          staff_id: attribution,
          name,
          line_ids: o.items.map((i) => i.id),
          gross: remaining + sum(legacy.map((a) => a.amountMinor)),
          itemCredit: 0,
          tax: o.taxMinor - removed('tax'),
          service: o.serviceChargeMinor - removed('service'),
          tip: (o.tipMinor ?? 0) - removed('tip'),
          sub: o.subtotalMinor - removed('sub'),
        },
      ];
  const lines = groups.flatMap((s) => {
    const items = o.items.filter((i) => s.line_ids.includes(i.id) && i.status !== 'voided');
    const weights = items.map((i) => i.linePriceMinor);
    const amount = divide(s.gross - s.itemCredit, weights),
      tax = divide(s.tax, weights),
      service = divide(s.service, weights),
      tip = divide(s.tip, weights),
      sub = divide(s.sub, weights);
    return items.map((i, n) => ({
      id: i.id,
      name: String((i.menuItemSnapshot as { name?: string })?.name ?? 'Item'),
      qty: i.quantity,
      original: previous.find((l) => l.id === i.id)?.original ?? i.linePriceMinor,
      list: i.linePriceMinor,
      amount: amount[n]!,
      tax: tax[n]!,
      service: service[n]!,
      tip: tip[n]!,
      sub: sub[n]!,
      code: s.code,
      outlet: s.outlet,
      sale: s.id,
      staffId: includeNames ? s.staff_id : null,
      staff: includeNames ? (s.name ?? null) : null,
    }));
  });
  const assign = legacy[0] ? { id: legacy[0].id, amount: legacy[0].amountMinor } : null;
  const eligible =
    !blocked &&
    ['placed', 'partial_void'].includes(o.status) &&
    remaining > 0 &&
    o.items.every(
      (i) => i.status === 'voided' || (i.status === 'pending' && lines.some((l) => l.id === i.id)),
    ) &&
    lines.length > 0 &&
    sum(lines.map((l) => l.amount)) === remaining + (assign?.amount ?? 0);
  return { o, parts, offer: { eligible, lines, remaining, assign, orderRevision: o.revision } };
}

// Allocate in integer minor units, leaving any rounding remainder on the open units.
function selection(lines: Awaited<ReturnType<typeof itemOffer>>['offer']['lines'], b: Input) {
  const selected = new Map(b.items.map((i) => [i.id, i.qty]));
  if (selected.size !== b.items.length) throw stale();
  const result: VoidedLine[] = [];
  for (const l of lines) {
    const qty = selected.get(l.id);
    if (qty === undefined) continue;
    if (qty > l.qty) throw stale();
    const share = (v: number) =>
      Number((BigInt(v) * BigInt(qty) + BigInt(Math.floor(l.qty / 2))) / BigInt(l.qty));
    result.push({
      ...l,
      qty,
      before: l.qty,
      list: share(l.list),
      amount: share(l.amount),
      sub: share(l.sub),
      tax: share(l.tax),
      tip: share(l.tip),
      service: share(l.service),
    });
  }
  if (result.length !== selected.size) throw stale();
  return result;
}

async function release(tx: Tx, l: VoidedLine, actor: string, reason: string, event: string) {
  if (l.qty === l.before) return settleStockReservation(tx, l.id, 'release', actor, reason);
  const reservations = await tx.stockReservation.findMany({
    where: { OR: [{ orderItemId: l.id }, { orderItemId: { startsWith: l.id + '#ingredient#' } }] },
    orderBy: { balanceId: 'asc' },
  });
  for (const r of reservations) {
    const quantity = (r.quantity * l.qty) / l.before;
    if (r.status !== 'reserved' || !Number.isSafeInteger(quantity) || quantity < 1)
      throw new ConflictException(
        'This stock reservation cannot be split. Void the complete item or contact Stores.',
      );
    const change = await tx.stockReservation.updateMany({
      where: { id: r.id, quantity: r.quantity, status: 'reserved' },
      data: { quantity: { decrement: quantity } },
    });
    if (!change.count) throw stale();
    const stock = await tx.stockBalance.updateMany({
      where: { id: r.balanceId, reserved: { gte: quantity } },
      data: { reserved: { decrement: quantity }, revision: { increment: 1 } },
    });
    if (!stock.count) throw stale();
    await tx.stockMovement.create({
      data: {
        propertyId: r.propertyId,
        balanceId: r.balanceId,
        kind: 'release',
        quantity: 0,
        reservedDelta: -quantity,
        reason,
        actorId: actor,
        eventKey: 'void-release:' + event + ':' + r.id,
      },
    });
  }
}

async function revisePrep(tx: Tx, id: string, lines: VoidedLine[]) {
  type Prep = { id: string; stage: string; lines: { id: string; qty: number; amount: number }[] };
  const tickets = await tx.$queryRaw<
    Prep[]
  >`select id,stage,lines from prep_tickets where order_id=${id} and archived_at is null for update`;
  for (const t of tickets) {
    if (!t.lines.some((i) => lines.some((l) => l.id === i.id))) continue;
    if (t.stage !== 'waiting')
      throw new ConflictException(
        'A selected item has left the waiting queue. Review preparation before adjusting it.',
      );
    const next = t.lines.flatMap((i) => {
      const l = lines.find((v) => v.id === i.id);
      if (!l) return [i];
      if (i.qty !== l.before) throw stale();
      return l.qty === i.qty ? [] : [{ ...i, qty: i.qty - l.qty, amount: i.amount - l.list }];
    });
    await tx.$executeRaw`update prep_tickets set stage=${next.length ? 'waiting' : 'cancelled'},change=${next.length ? 'REVISED • REPLACES PRIOR TICKET' : 'CANCEL'},lines=${JSON.stringify(next.length ? next : t.lines)}::jsonb,revision=revision+1,print_state='pending',printed_by=null,updated=now() where id=${t.id}`;
  }
  if (lines.some((l) => l.sale && !tickets.some((t) => t.lines.some((i) => i.id === l.id))))
    throw stale();
}

export async function voidItems(
  db: PrismaClient,
  b: Input,
  key: string,
  u: StaffUserData,
  stepUp: boolean,
  threshold: number,
  review?: Decision,
) {
  if (!key || key.length > 150 || u.lockedStation) throw new ForbiddenException();
  const id = b.orderId;
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${id}))`;
      await tx.$queryRaw`select id from active_orders where id=${id} for update`;
      await tx.$queryRaw`select id from split_sales where order_id=${id} order by id for update`;
      await tx.$queryRaw`select id from payments where "orderId"=${id} for update`;
      const { o, parts, offer } = await itemOffer(tx, id, true);
      const p = o.propertyId;
      const permission = await authorize(tx, u, o, b.action, b.amountMinor);
      if (!offer.eligible || b.revision !== o.financialRevision || b.orderRevision !== o.revision)
        throw stale();
      const lines = selection(offer.lines, b);
      const amount = sum(lines.map((l) => l.amount));
      const full = offer.lines.every((l) => lines.some((s) => s.id === l.id && s.qty === l.qty));
      if (
        !amount ||
        full !== (b.action === 'void') ||
        amount !== b.amountMinor ||
        (!full && amount >= sum(offer.lines.map((l) => l.amount)))
      )
        throw stale();
      if (offer.assign || b.assign) {
        if (!u.mfaAt || review || !(await ownsProperty(db, u, p))) throw new ForbiddenException();
        if (!offer.assign || b.assign !== offer.assign.id || offer.assign.amount !== amount || full)
          throw new ConflictException(
            'Select items matching the earlier void exactly. The total credit cannot change.',
          );
      }
      const cumulative = o.totalMinor - offer.remaining + (b.assign ? 0 : amount);
      if (permission.limit !== null && cumulative > permission.limit)
        throw new ForbiddenException('Cumulative adjustments exceed your limit.');
      if (
        !review &&
        (b.assign ||
          cumulative >= threshold ||
          u.roles.some((r) => r.role === 'group_admin' && !r.outletId)) &&
        !stepUp
      )
        throw new ForbiddenException({
          error: { code: 'STEP_UP_REQUIRED', message: 'Fresh MFA verification is required' },
        });
      const [link] = await tx.$queryRaw<
        { blocked: boolean }[]
      >`select exists(select from ps_plans where order_id=${id})
      or exists(select from audit_logs where "targetType"='order' and "targetId"=${id} and action='pos.amount.requested')
      or exists(select from transaction_reviews where "orderId"=${id} and status='pending' and id is distinct from ${review?.id ?? null}::text) as blocked`;
      if (link?.blocked)
        throw new ConflictException('Resolve the pending payment or review first.');
      const sites = [o.outletId, ...parts.map((s) => s.destination)];
      await tx.$queryRaw`select id from business_days where "outletId"=any(${sites}::text[]) and status='open' order by id for update`;
      if (
        await tx.businessDay.findFirst({
          where: {
            propertyId: p,
            outletId: { in: sites },
            status: { not: 'open' },
            openedAt: { lte: o.placedAt },
            OR: [{ closedAt: null }, { closedAt: { gte: o.placedAt } }],
          },
        })
      )
        throw new ConflictException('Business day closed. Refer to Finance.');
      const payload = {
        ...b,
        selected: lines.map((l) => ({
          code: l.code,
          qty: l.qty,
          name: l.name,
          amount: l.amount,
          outlet: l.outlet,
          staff: l.staff,
        })),
      };
      if (review) await decide(tx, review, o, u.id, b.action, payload);
      else if (permission.review || (!permission.direct && cumulative >= threshold))
        return queue(tx, u, o, b.action, payload);
      const actor = review?.reviewer.id ?? u.id;
      await revisePrep(tx, id, lines);
      const now = new Date();
      const actionId =
        b.assign ??
        (
          await tx.managerActionRequest.create({
            data: {
              orderId: id,
              propertyId: p,
              requestedBy: u.id,
              approvedBy: actor,
              amountMinor: amount,
              reason: b.reason,
              action: full ? 'void' : 'partial_void',
              approvalReason: review?.reason ?? 'Within delegated authority',
              status: 'completed',
              idempotencyKey: 'item-void:' + key,
              decidedAt: now,
              executedAt: now,
            },
          })
        ).id;
      await tx.$executeRaw`insert into order_item_voids(action_id,order_id,recorded_by,lines) values(${actionId},${id},${actor},${JSON.stringify(lines)}::jsonb)`;
      for (const l of lines) {
        const i = o.items.find((i) => i.id === l.id)!;
        const changed = await tx.orderItem.updateMany({
          where: { orderId: id, id: i.id, status: 'pending', quantity: l.before },
          data:
            l.qty === l.before
              ? { status: 'voided', voidReason: b.reason }
              : { quantity: { decrement: l.qty }, linePriceMinor: { decrement: l.list } },
        });
        if (changed.count !== 1) throw stale();
        await release(tx, l, actor, b.reason, actionId);
      }
      // Keep the unserved remainder in the normal preparation workflow.
      const status = full ? 'voided' : 'placed';
      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          revision: { increment: 1 },
          financialRevision: { increment: 1 },
          ...(full && { cancelReason: b.reason, cancelledAt: now }),
        },
      });
      if (full && !b.assign) await syncFullVoid(tx, p, id, actor, actionId);
      const remaining = offer.remaining - (b.assign ? 0 : amount);
      const revised = await balances(tx, [id]);
      if (
        parts.length &&
        (sum(revised.map((s) => s.due)) !== remaining ||
          revised.some((s) => {
            const prior = parts.find((v) => v.id === s.id)!;
            return (
              s.due !==
              prior.gross -
                prior.itemCredit -
                sum(lines.filter((l) => l.sale === s.id).map((l) => l.amount))
            );
          }))
      )
        throw stale();
      await tx.orderEvent.create({
        data: {
          orderId: id,
          actorId: actor,
          actorType: 'staff',
          revision: updated.revision,
          fromStatus: o.status,
          toStatus: status,
          note: b.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor,
          actorType: 'staff',
          propertyId: p,
          targetType: 'order',
          targetId: id,
          action: b.assign
            ? 'order.void_assigned'
            : full
              ? 'order.full_void'
              : 'order.items_voided',
          reason: b.reason,
          before: { remaining: offer.remaining, revision: o.revision },
          after: {
            remaining,
            revision: updated.revision,
            amountMinor: amount,
            actionId,
            requestedBy: u.id,
            voidLines: lines,
          },
        },
      });
      await tx.$executeRaw`update shift_report set detail=jsonb_set(detail,'{correction}',to_jsonb(${id + ':' + updated.revision}::text)) where property_id=${p}
      and coalesce(detail->'latest',detail)->'bills' @> jsonb_build_array(jsonb_build_object('number',${o.number}::text))`;
      await enqueueOrderNotification(tx, updated);
      return { status: b.assign ? 'assigned' : full ? 'voided' : 'partial_void', remaining };
    },
    { timeout: 15000 },
  );
}
