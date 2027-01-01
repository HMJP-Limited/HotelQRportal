import { billPayments, dueOnBill } from '../finance/bill-balance.js';
import { amount, requireThat, type Tx, type Data } from './model.js';
import type { Entry } from './pay-engine.js';

type RecordRow = Entry & { decision: string | null; author: string };
export async function purchaseOrder(tx: Tx, p: string, fields: Data) {
  const number = fields.orderNumber.trim().toUpperCase();
  const matches = await tx.$queryRaw<
    { id: string }[]
  >`select id from active_orders where "propertyId"=${p} and number=${number} and not "isSynthetic"`;
  requireThat(matches.length === 1, 'Check the unpaid order number and amount');
  const id = matches[0].id;
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${id}))`;
  await tx.$queryRaw`select id from orders where id=${id} for update`;
  const o = await tx.order.findUniqueOrThrow({ where: { id }, include: billPayments });
  requireThat(
    o.propertyId === p &&
      o.number === number &&
      o.currency === 'NGN' &&
      ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(o.paymentMethod) &&
      !o.isSynthetic &&
      dueOnBill(o) > 0 &&
      dueOnBill(o) === amount(fields.value) &&
      o.totalMinor === amount(fields.value) &&
      !(await tx.payment.count({
        where: { orderId: id, status: { notIn: ['failed', 'cancelled'] } },
      })) &&
      !(
        (await tx.$queryRaw`select 1 from prep_tickets where order_id=${id} and destination<>${o.outletId} union all select 1 from active_owner_orders where order_id=${id}`) as unknown[]
      ).length,
    'Use a fully unpaid, unsplit staff purchase. Check order number, amount and payment history.',
  );
  requireThat(
    !fields.orderId || (fields.orderId === id && fields.revision === String(o.financialRevision)),
    'Order changed. Review the purchase again.',
  );
  return o;
}
export function checkLimit(all: RecordRow[], v: Data, except?: string) {
  const limit = all.find(
    (r) =>
      r.kind === 'PurchaseLimit' &&
      r.decision === 'Approved' &&
      r.fields.employee === v.employee &&
      r.fields.period === v.period,
  );
  const pending = all.filter(
    (r) => r.kind === 'StaffPurchase' && r.decision !== 'Declined' && r.id !== except,
  );
  requireThat(
    !pending.some((x) => x.fields.orderId === v.orderId),
    'Order already linked to a staff purchase',
  );
  const used = pending
    .filter((x) => x.fields.employee === v.employee && x.fields.period === v.period)
    .reduce((sum, x) => sum + amount(x.fields.value), 0);
  requireThat(
    limit && used + amount(v.value) <= amount(limit.fields.value),
    'Purchase exceeds the approved monthly credit limit',
  );
}
export async function recoverPurchases(
  tx: Tx,
  p: string,
  rows: Entry[],
  period: string,
  lines: { employee: string; details: Data }[],
  commit: boolean,
  who: string,
  run: string,
) {
  const charges = rows
    .filter((x) => x.kind === 'StaffPurchase' && x.fields.period === period)
    .sort((a, b) => a.fields.orderId.localeCompare(b.fields.orderId));
  for (const x of charges) {
    const v = x.fields;
    const line = lines.find((l) => l.employee === v.employee);
    requireThat(
      line &&
        amount(line.details.staffPurchases ?? '0') ===
          charges
            .filter((c) => c.fields.employee === v.employee)
            .reduce((s, c) => s + amount(c.fields.value), 0),
      'Staff purchase missing from payroll. Check the employee and period.',
    );
    const o = await purchaseOrder(tx, p, v);
    if (!commit) continue;
    const key = 'payroll:' + p + ':' + o.id;
    const now = new Date();
    await tx.payment.create({
      data: {
        orderId: o.id,
        method: 'salary_deduction',
        provider: 'payroll',
        providerRef: key,
        idempotencyKey: key,
        currency: o.currency,
        amountMinor: amount(v.value),
        status: 'captured',
        capturedAt: now,
        paidAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        propertyId: p,
        targetType: 'order',
        targetId: o.id,
        actorId: who,
        actorType: 'staff',
        action: 'staff.purchase.deducted',
        after: { purchase: x.id, run, period },
      },
    });
  }
}
