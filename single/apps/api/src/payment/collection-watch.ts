import type { PrismaClient } from '@prisma/client';

// Keep the live aggregate independent of both the simulated and Test Bank ledgers.
export async function collectionWatch(
  db: PrismaClient,
  p: string,
  days: number,
  term: string,
  scope: string,
) {
  const since = new Date(Date.now() - days * 86400000);
  const [pool, [totals], credits, requests] = await Promise.all([
    db.$queryRaw`with uses as (
 select "accountId" id,count(*) filter(where "createdAt">=${since})::int uses,
 bool_or(state in ('active','starting')) busy, max("closedAt") closed
 from collection_allocations where "propertyId"=${p} and "accountId" is not null group by 1)
 select right(a.number,4) ending,a.bank,a.status,a."availableAt" available,coalesce(u.uses,0) uses,u.closed,
 case when a.status<>'active' then a.status when u.busy then 'assigned' when a."availableAt">now() then 'cooldown' else 'available' end as phase
 from collection_accounts a left join uses u on u.id=a.id where a."propertyId"=${p} and a."memberId" is null order by u.uses desc nulls last,a.id`,
    db.$queryRaw<object[]>`select count(*)::int transfers,
 coalesce(sum(amount) filter(where state='applied'),0)::text applied,
 count(*) filter(where state in ('review','proposed','refund_pending','refund_failed'))::int pending,
 coalesce(sum(amount) filter(where state in ('review','proposed','refund_pending','refund_failed')),0)::text flagged
 from collection_credits where "propertyId"=${p} and "createdAt">=${since}`,
    db.$queryRaw`select c.ref,c."transactionId" as transaction,c.amount,c."paidAt" as at,c.reason,c.channel,c.state,a.ref as request,a.amount expected,o.number,x."nameI18n"->>'en' outlet,k.state as investigation,
 (select s.batch from settlement_lines s join outlets l on l.id=s."outletId" where l."propertyId"=${p} and lower(s.provider)='paystack' and s.reference=c.ref and s."amountMinor"=c.amount and s.currency='NGN' limit 1) batch
 from collection_credits c left join collection_allocations a on c."allocationId"=a.id and a."propertyId"=${p}
 left join orders o on o.id=coalesce(c."orderId",a."orderId") and o."propertyId"=${p}
 left join outlets x on x.id=o."outletId" left join ps_cases k on k.credit=c.id and k.property_id=${p} and k.state<>'rejected'
 where c."propertyId"=${p} and c."createdAt">=${since} and (${scope}='all' or c.state in ('review','proposed','refund_pending','refund_failed'))
 and strpos(lower(concat_ws(' ',c.ref,c."transactionId",a.ref,o.number,x."nameI18n"->>'en',c.state,c.reason)),${term})>0
 order by c."createdAt" desc limit 100`,
    db.$queryRaw`select a.ref,a.amount,a.state,a.mode,a.expires,o.number,x."nameI18n"->>'en' outlet from collection_allocations a join orders o on o.id=a."orderId" join outlets x on x.id=a."outletId" where a."propertyId"=${p} and o."propertyId"=${p} and not o."isSynthetic" and o."retiredBatchId" is null and a.state in ('active','starting') order by a.expires limit 100`,
  ]);
  return { pool, totals, credits, requests };
}
