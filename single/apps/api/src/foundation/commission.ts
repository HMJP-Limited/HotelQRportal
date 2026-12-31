import { amount, requireThat, type Data, type Tx } from './model.js';
import { money } from './pay-engine.js';
export async function commission(tx: Tx, p: string, login: string, v: Data) {
  const [sales] = await tx.$queryRaw<{ units: string; total: string }[]>`
 select count(*)::text units,coalesce(sum(c.net_total),0)::text total
 from active_orders o join properties h on h.id=o."propertyId"
 join order_financial_checks c on c.id=o.id
 left join order_attributions a on a."orderId"=o.id
 where o."propertyId"=${p} and not o."isSynthetic" and o.currency='NGN' and o.status='completed'
 and o."paymentMethod"<>'owner_internal' and c.due=0 and c.net_total>0 and cardinality(coalesce(c.issues,'{}'))=0
 and coalesce(a."staffId",(select e."actorId" from order_events e where e."orderId"=o.id and e."actorType"='staff' and e.revision=1 and e."fromStatus" is null limit 1),o."createdByStaff")=${login}
 and to_char(o."deliveredAt" at time zone 'UTC' at time zone h."timeZone",'YYYY-MM')=${v.period}
 and not exists(select from split_sales s where s.order_id=o.id)`;
  const base = Math.max(0, +sales.total - amount(v.budget));
  requireThat(Number.isSafeInteger(base * amount(v.percent)), 'Check commission limits');
  return {
    orders: sales.units,
    revenue: money(+sales.total),
    commission: money(Math.round((base * amount(v.percent)) / 10000)),
  };
}

// The origin owns the service and tip pools. A split is counted once per guest bill.
export async function outletPool(tx: Tx, property: string, v: Data) {
  requireThat(
    ['Service charge', 'Electronic tips'].includes(v.incentive),
    'Enter a verified pool amount for this category',
  );
  const outlets = await tx.$queryRaw<
    { id: string }[]
  >`select id from outlets where "propertyId"=${property} and "nameI18n"->>'en'=${v.outlet}`;
  requireThat(outlets.length === 1, 'Use the exact unique English POS outlet name');
  const [result] = await tx.$queryRaw<Data[]>`select count(*)::text bills,
 count(*) filter(where exists(select from split_sales s where s.order_id=o.id))::text splits,
 coalesce(sum(o.net_service),0)::text service,coalesce(sum(o.net_tip),0)::text tips
 from financial_orders o join properties h on h.id=o."propertyId" join order_financial_checks c on c.id=o.id
 where o."propertyId"=${property} and o."outletId"=${outlets[0].id}
 and not o."isSynthetic" and o.status='completed' and o.currency='NGN'
 and o."paymentMethod"<>'owner_internal' and c.due=0 and c.net_total>0 and cardinality(coalesce(c.issues,'{}'))=0
 and not exists(select from payments p where p."orderId"=o.id and p.status in ('refund_pending','refund_unknown','refund_initiating'))
 and to_char(o."deliveredAt" at time zone 'UTC' at time zone h."timeZone",'YYYY-MM')=${v.period}`;
  const value = Number(v.incentive === 'Service charge' ? result.service : result.tips);
  requireThat(Number.isSafeInteger(value) && value > 0, 'No settled POS pool for this period');
  return { value, bills: result.bills, splits: result.splits };
}
