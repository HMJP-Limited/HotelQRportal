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
  const from = encodeURIComponent(new Date(Date.now() - 7 * 86400000).toISOString());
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
        for (const item of items) {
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
