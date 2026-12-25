import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { CollectionGateway } from './collection-gateway.js';

const batch = z.object({ id: z.number().int().safe(), status: z.string(), currency: z.string() });
const line = z.object({
  reference: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
});
async function* pages<T>(gw: CollectionGateway, path: string, schema: z.ZodType<T>) {
  for (let page = 1; page <= 100; page++) {
    const data = z
      .array(schema)
      .parse(await gw.call(path + (path.includes('?') ? '&' : '?') + 'perPage=100&page=' + page));
    yield data;
    if (data.length < 100) return;
  }
  throw Error('Settlement pagination limit exceeded.');
}
// Match actual settled lines only. A settlement can never create a payment.
export async function syncSettlements(
  db: PrismaClient,
  gw: CollectionGateway,
  propertyId: string,
  actor: string,
  days = 7,
) {
  // A scheduled import retains the authorising operator on the existing finance ledger.
  const operator =
    actor === 'system'
      ? (
          await db.auditLog.findFirst({
            where: { propertyId, action: 'paystack.policy', actorId: { not: null } },
            orderBy: { createdAt: 'desc' },
            select: { actorId: true },
          })
        )?.actorId
      : actor;
  if (!operator) throw Error('No settlement authorisation');
  const from = encodeURIComponent(new Date(Date.now() - days * 86400000).toISOString());
  let matched = 0,
    conflicts = 0;
  for await (const batches of pages(gw, 'settlement?status=success&from=' + from, batch)) {
    for (const group of batches) {
      if (group.currency !== 'NGN' || group.status !== 'success') continue;
      const batchId = String(group.id);
      for await (const items of pages(gw, 'settlement/' + batchId + '/transactions', line)) {
        const payments = await db.payment.findMany({
          where: {
            order: { propertyId },
            provider: 'paystack',
            status: 'captured',
            providerRef: { in: items.map((i) => i.reference) },
          },
          select: {
            id: true,
            order: { select: { outletId: true } },
            providerRef: true,
            currency: true,
            amountMinor: true,
          },
        });
        // One settled reference can fund several reviewed bills. Attribute the
        // captured slices once and keep mixed refunds/deposits in manual review.
        const slices = await db.$queryRaw<
          {
            ref: string;
            gross: number;
            id: string;
            amount: number;
            outlet: string;
            provider_ref: string;
            valid: boolean;
          }[]
        >`
          select c.ref,c.amount gross,t.id,a.amount,o."outletId" outlet,t."providerRef" provider_ref,
          (t.status='captured' and t.provider='paystack' and t.currency='NGN' and t."amountMinor"=a.amount
          and coalesce(t."refundedAmountMinor",0)=0 and x.state='resolved') valid
          from ps_cases x join collection_credits c on c.id=x.credit join ps_applications a on x.id=a.case_id
          join payments t on t.id=a.payment_id join orders o on o.id=t."orderId"
          where x.property_id=${propertyId} and c."propertyId"=${propertyId} and o."propertyId"=${propertyId}
          and c.ref=any(${items.map((i) => i.reference)}::text[])`;
        for (const item of items) {
          const allocated = slices.filter((a) => a.ref === item.reference);
          if (allocated.length) {
            if (
              item.currency !== 'NGN' ||
              item.status !== 'success' ||
              allocated.some((a) => !a.valid || a.gross !== item.amount) ||
              allocated.reduce((n, a) => n + a.amount, 0) !== item.amount
            ) {
              conflicts++;
              continue;
            }
            const complete = await db.$transaction(async (tx) => {
              const prior = await tx.settlementLine.findMany({
                where: { paymentId: { in: allocated.map((a) => a.id) } },
              });
              if (
                prior.some(
                  (r) =>
                    !allocated.some(
                      (a) =>
                        a.id === r.paymentId &&
                        a.provider_ref === r.reference &&
                        r.batch === batchId &&
                        r.currency === 'NGN' &&
                        a.amount === r.amountMinor,
                    ),
                )
              )
                return false;
              const missing = allocated.filter((a) => !prior.some((r) => r.paymentId === a.id));
              if (missing.length)
                await tx.settlementLine.createMany({
                  data: missing.map((a) => ({
                    paymentId: a.id,
                    reference: a.provider_ref,
                    provider: 'paystack',
                    batch: batchId,
                    currency: 'NGN',
                    amountMinor: a.amount,
                    outletId: a.outlet,
                    recordedBy: operator,
                  })),
                });
              return true;
            });
            if (complete) matched++;
            else conflicts++;
            continue;
          }
          const payment = payments.find((r) => r.providerRef === item.reference);
          if (!payment) continue;
          if (
            item.amount !== payment.amountMinor ||
            item.currency !== payment.currency ||
            item.status !== 'success'
          ) {
            conflicts++;
            continue;
          }
          const key = {
            outletId: payment.order.outletId,
            provider: 'paystack',
            reference: item.reference,
          };
          const existing = await db.settlementLine.findFirst({
            where: { OR: [key, { paymentId: payment.id }] },
          });
          if (
            existing &&
            (existing.amountMinor !== item.amount ||
              existing.currency !== item.currency ||
              existing.batch !== batchId ||
              existing.reference !== item.reference ||
              (existing.paymentId && existing.paymentId !== payment.id))
          ) {
            conflicts++;
            continue;
          }
          if (!existing)
            await db.settlementLine.createMany({
              data: [
                {
                  ...key,
                  amountMinor: item.amount,
                  currency: item.currency,
                  batch: batchId,
                  recordedBy: operator,
                  paymentId: payment.id,
                },
              ],
              skipDuplicates: true,
            });
          else if (!existing.paymentId)
            await db.settlementLine.updateMany({
              where: { id: existing.id, paymentId: null },
              data: { paymentId: payment.id },
            });
          matched++;
        }
      }
    }
  }
  await db.auditLog.create({
    data: {
      propertyId,
      actorId: actor === 'system' ? null : actor,
      actorType: actor === 'system' ? 'system' : 'staff',
      action: 'paystack.settlement.sync',
      targetType: 'collection',
      targetId: propertyId,
      after: { matched, conflicts, operator },
    },
  });
  return { matched, conflicts };
}
