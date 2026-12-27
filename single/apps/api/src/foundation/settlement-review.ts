import { Prisma } from '@prisma/client';
export const settlements = (
  p: string,
  zone: string,
  currency: string,
  from: string,
  through: string,
) => Prisma.sql` with payments_due as (
 select t.id,o.id order_id,o.number,t.method,t.status,o."outletId" as outlet,coalesce(t."capturedAt",t."createdAt") at time zone 'UTC' at time zone ${zone} as local_at,coalesce(t."providerTransactionId",t."providerRef",t.id) reference,
 t."amountMinor"-coalesce(t."refundedAmountMinor",0) net,
 case when exists(select from store_reconciled23 r where r.property_id=${p} and r.payment=t.id)
 or exists(select from settlement_lines l where l."paymentId"=t.id and l."outletId"=o."outletId" and l."amountMinor"=t."amountMinor"-coalesce(t."refundedAmountMinor",0) and l.currency=t.currency)
 then 0 else t."amountMinor"-coalesce(t."refundedAmountMinor",0)-coalesce((select sum(amount) from store_settlements24 s where s.payment=t.id and s.property_id=${p}),0) end balance
 from payments t join active_orders o on o.id=t."orderId" where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal'
 and t.currency=${currency} and t.status in ('captured','refunded','refund_pending','refund_unknown','refund_initiating')
 and (coalesce(t."capturedAt",t."createdAt") at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date),
 exceptions as (select * from payments_due where balance<>0 or status like 'refund_%')
`;
