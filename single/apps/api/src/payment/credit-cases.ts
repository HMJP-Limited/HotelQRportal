import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { audit, invalidateAllocation, type CollectionsService } from './collections.service.js';
import { assertNoPendingCorrection, billPayments, dueOnBill } from '../finance/bill-balance.js';
import { incident } from './paystack-inbox.js';
const note = z.string().trim().min(5).max(240);
export const resolution = z
  .object({
    type: z.literal('propose'),
    credit: z.string().uuid(),
    note,
    lines: z
      .array(
        z.object({
          order: z.string().trim().min(1).max(80),
          amount: z.int().positive().max(2147483647),
        }),
      )
      .max(20),
    refund: z.int().nonnegative().max(2147483647),
    member: z.string().trim().min(2).max(128).optional(),
    deposit: z.int().nonnegative().max(2147483647).default(0),
  })
  .strict();
export const decision = z.object({
  type: z.enum(['approve', 'reject', 'checkRefund']),
  id: z.string().uuid(),
  note,
});
type Plan = z.infer<typeof resolution>;
type Case = {
  id: string;
  plan: Plan;
  maker: string;
  credit: string;
  state: string;
  refund: number;
};
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new ConflictException(msg);
}
export function validateTotal(plan: Plan, total: number) {
  const sum = plan.lines.reduce((v, x) => v + x.amount, plan.refund + plan.deposit);
  if (
    sum !== total ||
    !!plan.member !== !!plan.deposit ||
    new Set(plan.lines.map((x) => x.order)).size !== plan.lines.length
  )
    throw new BadRequestException(
      'Allocate the credit exactly once. Check the remaining amount and duplicate orders.',
    );
}
async function verify(tx: Prisma.TransactionClient, p: string, plan: Plan) {
  const c = await tx.collectionCredit.findFirstOrThrow({
    where: { propertyId: p, id: plan.credit },
  });
  validateTotal(plan, c.amount);
  const acct = c.accountId
    ? await tx.collectionAccount.findFirstOrThrow({ where: { id: c.accountId, propertyId: p } })
    : null;
  check(
    !acct?.memberId || plan.refund === c.amount,
    'Permanent account deposits require wallet review.',
  );
  if (plan.deposit) {
    const prop = await tx.property.findUniqueOrThrow({
      where: { id: p },
      select: { collectionPolicy: true },
    });
    check(
      (prop.collectionPolicy as { wallets?: boolean } | null)?.wallets,
      'Guest deposits are off.',
    );
    const verified = await tx.loyaltyAccount.findFirst({
      where: { memberCode: plan.member, status: 'active', propertyId: p },
    });
    check(
      verified &&
        (await tx.collectionAccount.count({
          where: { memberId: verified.id, propertyId: p, status: 'active' },
        })),
      'Use a verified linked member.',
    );
  }
  const orders = [];
  for (const l of [...plan.lines].sort((a, b) => a.order.localeCompare(b.order))) {
    await tx.$queryRaw`select id from orders where "propertyId"=${p} and number=${l.order} for update`;
    const o = await tx.order.findFirstOrThrow({
      where: {
        number: l.order,
        propertyId: p,
        isSynthetic: false,
        retiredBatchId: null,
        currency: 'NGN',
      },
      include: billPayments,
    });
    check(
      !['owner_internal', 'room_charge'].includes(o.paymentMethod) &&
        !['voided', 'refunded', 'expired', 'cancelled'].includes(o.status) &&
        dueOnBill(o) >= l.amount,
      'Invalid order or amount exceeds the balance.',
    );
    check(
      o.status !== 'cart_pending' || dueOnBill(o) === l.amount,
      'Guest carts require payment in full.',
    );
    await assertNoPendingCorrection(tx, o.id);
    check(
      !(await tx.payment.count({
        where: { orderId: o.id, status: { in: ['pending', 'initializing', 'authorised'] } },
      })),
      'Resolve the pending payment first.',
    );
    orders.push({ o, amount: l.amount });
  }
  return { c, orders };
}
export async function propose(db: PrismaClient, p: string, actor: string, plan: Plan) {
  return db.$transaction(
    async (tx) => {
      const changed = await tx.collectionCredit.updateMany({
        where: { propertyId: p, id: plan.credit, state: 'review' },
        data: { state: 'proposed', proposer: actor, proposedOrder: null },
      });
      check(changed.count, 'Credit already under review.');
      const { orders } = await verify(tx, p, plan);
      const id = randomUUID();
      const snapshots = orders.map(({ o }) => [o.id, o.financialRevision, dueOnBill(o)]);
      await tx.$executeRaw`insert into ps_cases(id,property_id,credit,plan,maker,note,state,refund) values(${id},${p},${plan.credit},${JSON.stringify({ ...plan, snapshots })}::jsonb,${actor},${plan.note},'proposed',${plan.refund})`;
      await audit(tx, p, actor, 'case.proposed', id, { credit: plan.credit, note: plan.note });
      return { id };
    },
    { isolationLevel: 'Serializable' },
  );
}
export async function decide(
  service: CollectionsService,
  p: string,
  actor: string,
  b: z.infer<typeof decision>,
) {
  const db = service.db;
  const row = await db.$transaction(
    async (tx) => {
      const [r] = await tx.$queryRaw<
        (Case & { plan: Plan & { snapshots: unknown } })[]
      >`select * from ps_cases where property_id=${p} and id=${b.id} for update`;
      check(r, 'Case not found.');
      if (b.type === 'checkRefund') {
        check(['refund_pending', 'refund_failed'].includes(r.state), 'No outstanding refund.');
        await audit(tx, p, actor, 'case.recheck', r.id, { note: b.note });
        return r;
      }
      if (b.type === 'approve' && r.maker === actor)
        throw new ForbiddenException('An independent reviewer must approve.');
      check(r.state === 'proposed', 'Already decided.');
      await audit(tx, p, actor, 'case.' + b.type, r.id, { note: b.note });
      if (b.type === 'reject') {
        await tx.$executeRaw`update ps_cases set state='rejected',updated=now(),checker=${actor === r.maker ? null : actor} where id=${r.id}`;
        await tx.collectionCredit.updateMany({
          where: { propertyId: p, id: r.credit, state: 'proposed' },
          data: { state: 'review', proposer: null },
        });
        return;
      }
      const { snapshots, ...raw } = r.plan;
      const plan = resolution.parse(raw);
      const { c, orders } = await verify(tx, p, plan);
      check(
        c.state === 'proposed' &&
          JSON.stringify(snapshots) ===
            JSON.stringify(orders.map(({ o }) => [o.id, o.financialRevision, dueOnBill(o)])),
        'Order changed. Reject and propose again.',
      );
      const state = r.refund ? 'refund_pending' : 'resolved';
      await tx.$executeRaw`update ps_cases set state=${state},updated=now(),checker=${actor} where id=${r.id}`;
      await tx.collectionCredit.update({ where: { id: c.id }, data: { state } });
      if (plan.deposit) {
        const member = await tx.loyaltyAccount.findFirstOrThrow({
          where: { propertyId: p, memberCode: plan.member, status: 'active' },
        });
        await tx.walletPosting.create({
          data: { propertyId: p, memberId: member.id, amount: plan.deposit, ref: c.ref },
        });
      }
      for (const { o, amount } of orders) {
        await invalidateAllocation(tx, o.id);
        const pay = await tx.payment.create({
          data: {
            orderId: o.id,
            method: c.channel === 'pos' ? 'card' : c.channel === 'ussd' ? 'ussd' : 'bank_transfer',
            provider: 'paystack',
            status: 'captured',
            currency: 'NGN',
            amountMinor: amount,
            providerRef: 'allocation-' + r.id + '-' + o.id,
            paidAt: c.paidAt,
            capturedAt: new Date(),
            idempotencyKey: 'credit:' + c.id + ':' + o.id,
          },
        });
        await tx.$executeRaw`insert into ps_applications(case_id,order_id,payment_id,amount) values(${r.id},${o.id},${pay.id},${amount})`;
        const next = o.status === 'cart_pending' ? 'placed' : o.status;
        await tx.order.update({
          where: { id: o.id },
          data: { status: next, revision: { increment: 1 } },
        });
        await tx.orderEvent.create({
          data: {
            orderId: o.id,
            revision: o.revision + 1,
            actorType: 'system',
            note: 'Paystack exception resolved · ' + r.id,
            fromStatus: o.status,
            toStatus: next,
          },
        });
      }
      // Never silently issue a second distribution for an already split transfer.
      await tx.$executeRaw`update ps_plans set issue='Manual credit allocation • verify recovery' where property_id=${p} and ref=(select ref from collection_allocations where id=${c.allocationId})`;
      return r;
    },
    { isolationLevel: 'Serializable', timeout: 15000 },
  );
  if (!row) return { ok: true };
  if (b.type === 'approve')
    for (const line of row.plan.lines) {
      const o = await db.order.findFirst({ where: { propertyId: p, number: line.order } });
      if (o) await service.notify({ id: o.id, outlet: o.outletId, placed: o.status === 'placed' });
    }
  if (!row.refund) return { ok: true };
  const credit = await db.collectionCredit.findFirstOrThrow({
    where: { propertyId: p, id: row.credit },
  });
  const reference = 'hq-' + row.id;
  const gateway = await service.gateway(p);
  // A committed pending state survives timeouts. Only GET may follow the initial POST.
  try {
    const response = await (b.type === 'checkRefund'
      ? gateway.call('refund/' + encodeURIComponent(reference))
      : gateway.call('refund', {
          transaction: credit.ref,
          amount: row.refund,
          currency: 'NGN',
          reference,
        }));
    const info = z
      .object({
        id: z.union([z.string(), z.number()]),
        amount: z.literal(row.refund),
        currency: z.literal('NGN'),
        status: z.string(),
        transaction: z.union([z.object({ reference: z.string() }), z.number()]).optional(),
        transaction_reference: z.string().nullish(),
      })
      .parse(response);
    if (b.type === 'checkRefund')
      check(
        info.transaction_reference === credit.ref ||
          (typeof info.transaction === 'object' && info.transaction.reference === credit.ref) ||
          String(info.transaction) === credit.transactionId,
        'Refund verification mismatch',
      );
    await db.$executeRaw`update ps_cases set evidence=${String(info.id)},updated=now() where property_id=${p} and id=${row.id} and state='refund_pending'`;
    await incident(db, p, {
      event: 'refund.' + info.status,
      data: {
        transaction_reference: credit.ref,
        id: String(info.id),
        reference,
        currency: info.currency,
        amount: info.amount,
      },
    });
    return { ok: true };
  } catch {
    throw new ConflictException(
      'Case saved. Refund unconfirmed. Recheck by reference before any further action.',
    );
  }
}
