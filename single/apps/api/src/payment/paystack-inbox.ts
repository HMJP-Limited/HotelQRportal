import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const reference = z.string().min(1).max(200);
const identifier = z.union([reference, z.number().int().safe()]).transform(String);
const payload = z.object({
  id: identifier.nullish(),
  reference: reference.nullish(),
  request_code: reference.nullish(),
  transaction_reference: reference.nullish(),
  refund_reference: reference.nullish(),
  transaction: z.union([z.object({ reference: reference.nullish() }), identifier]).nullish(),
  amount: z.number().int().nonnegative().safe().nullish(),
  currency: z.string().max(8).nullish(),
  status: z.string().max(60).nullish(),
});
export type Envelope = { event: string; data: z.infer<typeof payload> };
type Row = { id: string; property_id: string; payload: Envelope; attempts: number };
export async function enqueue(db: PrismaClient, p: string, body: unknown) {
  const event = z
    .object({ event: z.string().regex(/^[\w.:-]{1,96}$/), data: z.unknown() })
    .safeParse(body);
  if (!event.success) throw new BadRequestException('Invalid event');
  const { event: kind, data } = event.data;
  const parsed = payload.safeParse(kind === 'ping' ? {} : (data ?? {}));
  if (!parsed.success) throw new BadRequestException('Invalid event data');
  // Never retain raw customer, authorization or card fields.
  const json = JSON.stringify({ event: kind, data: parsed.data });
  const id = kind === 'ping' ? randomUUID() : createHash('sha256').update(json).digest('hex');
  const [result] = await db.$queryRaw<
    { duplicates: number }[]
  >`insert into ps_inbox(property_id,id,kind,payload) values(${p},${id},${kind},${json}::jsonb) on conflict(property_id,id) do update set duplicates=ps_inbox.duplicates+1 returning duplicates`;
  return { received: true, duplicate: !!result?.duplicates };
}
export async function drainInbox(
  db: PrismaClient,
  process: (p: string, e: Envelope) => Promise<unknown>,
) {
  for (let i = 0; i < 40; i++) {
    const [job] = await db.$queryRaw<
      Row[]
    >`update ps_inbox set state='working',due=now()+interval '3 minutes',updated=now(),attempts=attempts+1 where (property_id,id)=(select property_id,id from ps_inbox where state in ('queued','working') and due<=now() order by due limit 1 for update skip locked) returning property_id,id,attempts,payload`;
    if (!job) break;
    const { property_id: p, id, attempts } = job;
    try {
      await process(p, job.payload);
      await db.$executeRaw`update ps_inbox set state='done',updated=now(),error=null where property_id=${p} and id=${id} and attempts=${attempts}`;
    } catch {
      const state = attempts >= 8 ? 'failed' : 'queued';
      await db.$executeRaw`update ps_inbox set state=${state},updated=now(),error='Processing failed. Check provider access and payment status before replay.',due=now()+${Math.min(3600, 10 * 2 ** attempts)}*interval '1 second' where property_id=${p} and id=${id} and attempts=${attempts}`;
    }
  }
}
export async function incident(db: PrismaClient, p: string, { data: d, event }: Envelope) {
  const reversal = event === 'charge.reversed';
  const kind = reversal ? 'reversal' : event.startsWith('refund.') ? 'refund' : 'dispute';
  const ref =
    (reversal ? d.reference : undefined) ??
    d.transaction_reference ??
    (typeof d.transaction === 'object' ? d.transaction?.reference : undefined);
  if (!ref) throw new Error('Missing transaction reference');
  const external = d.id ?? d.refund_reference ?? d.reference ?? ref;
  const final = event === 'refund.processed' || event === 'charge.dispute.resolve';
  const amount = d.amount && d.amount <= 2147483647 ? d.amount : null;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${ref},0))`;
    // Ignore unrelated merchant transactions, and never let a late pending notification undo completion.
    if (
      !(await tx.collectionCredit.count({ where: { propertyId: p, ref } })) &&
      !(await tx.payment.count({
        where: { provider: 'paystack', providerRef: ref, order: { propertyId: p } },
      })) &&
      !(
        await tx.$queryRaw<
          { id: string }[]
        >`select a.id from folio_actions a where a.property_id=${p} and a.request->>'op'='claim' and a.request->>'method'='paystack' and a.request->>'reference'=${ref} limit 1`
      ).length
    )
      return;
    await tx.$executeRaw`insert into ps_incidents(property_id,ref,kind,external_id,status,amount) values(${p},${ref},${kind},${external},${event},${amount}) on conflict(property_id,kind,external_id) do update set status=excluded.status,updated=now(),amount=coalesce(excluded.amount,ps_incidents.amount) where ps_incidents.status not in ('refund.processed','charge.dispute.resolve') and (ps_incidents.status<>'refund.failed' or ${final})`;
    await tx.$executeRaw`update ps_plans d set issue=coalesce(issue,${event}) from payments t where t.id=d.payment_id and d.property_id=${p} and t."providerRef"=${ref}`;
    if (kind === 'refund' && d.currency === 'NGN' && amount) {
      const key = d.refund_reference ?? d.reference;
      const state = final
        ? 'refunded'
        : event === 'refund.failed'
          ? 'refund_failed'
          : 'refund_pending';
      await tx.$executeRaw`update ps_cases x set state=${state},updated=now(),evidence=${external} from collection_credits c where x.property_id=${p} and x.credit=c.id and c.ref=${ref} and x.refund=${amount} and (x.state='refund_pending' or (x.state='refund_failed' and ${final})) and ('hq-'||x.id=${key ?? ''} or x.evidence=${external})`;
      await tx.$executeRaw`update collection_credits c set state=case when x.state='refunded' and x.refund<c.amount then 'resolved' else x.state end from ps_cases x where x.property_id=${p} and x.credit=c.id and c.ref=${ref} and x.state in ('refunded','refund_failed')`;
      if (final)
        await tx.$executeRaw`update collection_credits c set state='refunded' where c."propertyId"=${p} and c.ref=${ref} and c.amount=${amount} and c.state='refund_pending' and not exists(select from ps_cases where credit=c.id)`;
    }
  });
}
