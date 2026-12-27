import { financials } from '../finance/order-financials.js';
import { Prisma } from '@prisma/client';
import { balances, divide, type Share } from '../manager/settlement.js';
import { billPayments, dueOnBill } from './bill-balance.js';
import { COMPLETED } from '../superadmin/system-overview.js';
import { builtins } from '../foundation/accounts.js';

// Sales belong to the supplying outlet. Tender evidence stays at its collection point.
// The posted journal, open invoices and physical inventory have different cutoffs.
export async function tradeControl(
  tx: Prisma.TransactionClient,
  p: string,
  ids: string[],
  full: boolean,
  start: Date,
  end: Date,
  from: string,
  through: string,
  currency: string,
  zone: string,
) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date());
  const sites = await tx.outlet.findMany({
    where: { propertyId: p, id: { in: ids } },
    select: { id: true, nameI18n: true },
  });
  const names = new Map(
    sites.map((o) => [o.id, String((o.nameI18n as { en?: string }).en || 'Outlet')]),
  );
  const scope = full ? Prisma.sql`true` : Prisma.sql`location=any(${ids}::text[])`;
  const costs = await tx.$queryRaw<
    {
      line: string;
      cost: number | null;
      source: string;
      product: string;
      sku: string;
      drink: boolean;
    }[]
  >`
 select i.id line,round(coalesce(f.cost,r.unit_cost*i.quantity,s.unit_cost::numeric*i.quantity))::float8 cost,
 case when f.cost is not null then 'Stock' when r.unit_cost is not null then 'Recipe' when s.unit_cost is not null then 'SKU' else 'Missing' end source,
 m."baseNameI18n"->>'en' product,m.sku,m.alcoholic drink
 from active_orders o join order_items i on i."orderId"=o.id join outlet_menu_items b on b.id=i."outletMenuItemId"
 join menu_items m on m.id=b."menuItemId" left join store_fulfilled_cost f on f.line_id=i.id and f.property_id=o."propertyId"
 left join store_recipe25 r on r.line_id=i.id and r.property_id=o."propertyId" left join sku_sale_cost s on s.line_id=i.id
 where o."propertyId"=${p} and not o."isSynthetic" and o."paymentMethod"<>'owner_internal' and o.currency=${currency}
 and o."deliveredAt">=${start} and o."deliveredAt"<${end} and o.status in ('delivered','completed','completed_with_comp')`;
  const costMap = new Map(costs.map((v) => [v.line, v]));
  const orders = await tx.order.findMany({
    where: {
      propertyId: p,
      isSynthetic: false,
      retiredBatchId: null,
      currency,
      paymentMethod: { not: 'owner_internal' },
      deliveredAt: { gte: start, lt: end },
      status: { in: COMPLETED },
    },
    select: {
      id: true,
      status: true,
      outletId: true,
      totalMinor: true,
      number: true,
      taxMinor: true,
      serviceChargeMinor: true,
      tipMinor: true,
      deliveredAt: true,
      items: {
        where: { status: { notIn: ['cancelled', 'voided'] } },
        select: { id: true, linePriceMinor: true, quantity: true },
      },
      ...billPayments,
    },
  });
  const figures = await financials(tx, orders);
  const split = new Map<string, Share[]>();
  for (let i = 0; i < orders.length; i += 300)
    for (const s of await balances(
      tx,
      orders.slice(i, i + 300).map((o) => o.id),
    )) {
      const group = split.get(s.order_id) || [];
      group.push(s);
      split.set(s.order_id, group);
    }
  const metric = (name: string) => ({
    name,
    revenue: 0,
    cost: 0,
    missing: 0,
    units: 0,
    expenses: 0,
    due: 0,
  });
  const outlets = new Map(sites.map((o) => [o.id, metric(names.get(o.id)!)]));
  const products = new Map<
    string,
    ReturnType<typeof metric> & { outlet: string; sku: string; drink: boolean }
  >();
  const unpaid: { name: string; amount: number; outlet: string; date: string }[] = [];
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });
  for (const o of orders) {
    const f = figures.get(o.id);
    const groups = split.get(o.id) ?? [
      {
        destination: o.outletId,
        line_ids: o.items.map((i) => i.id),
        net: Math.max(0, o.totalMinor - o.managerActions.reduce((n, a) => n + a.amountMinor, 0)),
        tax: f?.taxMinor ?? o.taxMinor,
        tip: f?.tipMinor ?? o.tipMinor ?? 0,
        service: f?.serviceChargeMinor ?? o.serviceChargeMinor,
        due: dueOnBill(o),
      },
    ];
    for (const g of groups) {
      const dest = outlets.get(g.destination);
      if (!dest) continue;
      const lines = o.items.filter((i) => g.line_ids.includes(i.id));
      const net = g.net - g.tax - g.tip - g.service;
      dest.revenue += net;
      dest.due += g.due;
      if (g.due > 0)
        unpaid.push({
          name: o.number,
          amount: g.due,
          outlet: dest.name,
          date: fmt.format(o.deliveredAt!),
        });
      if (!lines.length) {
        if (net) dest.missing++;
        continue;
      }
      const distribution = divide(
        Math.abs(net),
        lines.map((i) => i.linePriceMinor),
      );
      lines.forEach((line, i) => {
        const c = costMap.get(line.id);
        const k = g.destination + '/' + (c?.sku || line.id);
        const row = products.get(k) || {
          ...metric(c?.product || c?.sku || 'Unmapped item'),
          sku: c?.sku || '',
          outlet: dest.name,
          drink: !!c?.drink,
        };
        row.revenue += Math.sign(net) * distribution[i]!;
        for (const v of [row, dest]) {
          v.units += line.quantity;
          if (c?.cost == null) v.missing += line.quantity;
          else v.cost += c.cost;
        }
        products.set(k, row);
      });
    }
  }
  const spend = await tx.$queryRaw<
    { location: string; cost: number }[]
  >`select coalesce(e."outletId",'shared') location,sum(e."amountMinor")::float8 cost from expenses e
 where e."propertyId"=${p} and e.status='approved' and e.currency=${currency} and e."incurredOn" between ${from}::date and ${through}::date
 and (${full} or e."outletId"=any(${ids}::text[])) and not exists(select from store_finance f where f.expense=e.id)
 group by 1`;
  let shared = 0;
  for (const e of spend) {
    const v = outlets.get(e.location);
    if (v) v.expenses += e.cost;
    else shared += e.cost;
  }
  const budgets = await tx.$queryRaw<
    {
      name: string;
      location: string | null;
      planned: number;
      spent: number;
      start: string;
      end: string;
    }[]
  >`
 select b.name,b."outletId" location,b."amountMinor" planned,b."periodStart"::date::text start,b."periodEnd"::date::text as "end",
 coalesce((select sum(e."amountMinor") from expenses e where e."propertyId"=${p} and e.currency=b.currency and e.status='approved'
 and e."incurredOn" between b."periodStart" and b."periodEnd" and (b."outletId" is null or e."outletId"=b."outletId")
 and (b."categoryId" is null or b."categoryId"=e."categoryId")),0)::float8 spent
 from budgets b where b."propertyId"=${p} and b.currency=${currency} and b."periodEnd">=${from}::date and b."periodStart"<=${through}::date
 and (${full} or b."outletId"=any(${ids}::text[])) order by b."periodEnd"`;
  const bills = await tx.$queryRaw<
    {
      side: string;
      name: string;
      ref: string;
      due: string;
      days: number;
      amount: number;
      location: string;
    }[]
  >`with bills as (
 select 'Payable' side,s.name,f.invoice ref,f.due,f.amount-f.paid-f.credited amount,d.source location
 from store_finance f join store_documents d on d.id=f.document join suppliers s on s.id=f.supplier where f.property_id=${p}
 union all
 select 'Receivable',a.customer,a.reference,a.due,a.amount+coalesce((select sum(t.amount) from store_subledger26 t join store_documents d on d.id=t.document where t.property_id=a.property_id and t.account=a.account and t.customer=a.customer and t.amount<0 and lower(d.data->>'invoiceRef')=a.reference),0),a.location
 from store_subledger26 a where a.property_id=${p} and a.account='Company receivables' and a.amount>0)
 select side,name,ref,due::text,(${today}::date-due)::int days,amount::float8,location from bills where amount>0 and ${scope} order by due,ref`;
  const journal = await tx.$queryRaw<
    { account: string; opening: number; delta: number; missing: number }[]
  >`select a.account,
 coalesce(sum(a.n) filter(where e.created<${start}),0)::float8 as opening,
 coalesce(sum(a.n) filter(where e.created>=${start}),0)::float8 as delta,count(*) filter(where a.n is null)::int as missing
 from store_effective24 e cross join lateral (values (e.debit,e.amount),(e.credit,-e.amount)) a(account,n)
 where e.property_id=${p} and e.created<${end} and ${scope} group by a.account order by a.account`;
  const classes = new Map(
    Object.entries(builtins).flatMap(([category, list]) => list.map((a) => [a, category] as const)),
  );
  for (const a of await tx.$queryRaw<
    { account: string; category: string }[]
  >`select account,category from store_accounts22 where property_id=${p}`)
    classes.set(a.account, a.category);
  const positions = await tx.$queryRaw<
    { location: string; value: number; missing: number; loss: number; issues: number }[]
  >`with inventory as (
 select b."locationKey" location,b."onHand"*coalesce(j.average,m."costPriceMinor") val,b."onHand" units
 from stock_balances b join menu_items m on m.id=b."menuItemId" left join lateral
 (select average from store_journal where property_id=${p} and item=m.id and location=b."locationKey" order by seq desc limit 1) j on true
 where b."propertyId"=${p}), combined as (
 select location,sum(val) val,count(*) filter(where val is null and units<>0) missing,0 loss,0 issues from inventory group by location
 union all select location,0,count(*) filter(where value is null),sum(case when debit='Stock loss' then value else 0 end),
 sum(case when debit='Internal consumption' then value else 0 end)
 from store_journal where property_id=${p} and created>=${start} and created<${end} and debit in ('Stock loss','Internal consumption') group by location)
 select location,coalesce(round(sum(val)),0)::float8 value,sum(missing)::int missing,coalesce(round(sum(loss)),0)::float8 loss,coalesce(round(sum(issues)),0)::float8 issues from combined where ${scope} group by location order by location`;
  const label = (l: string | null) =>
    l
      ? names.get(l) || (l.startsWith('transit:') ? 'In transit' : 'Central / shared')
      : 'Hotel-wide';
  const [setup] = full
    ? await tx.$queryRaw<
        {
          products: number;
          tracked: number;
          costed: number;
          duties: number;
          suppliers: number;
          openings: number;
          rules: number;
          maps: number;
          closed: string | null;
          certified: string | null;
        }[]
      >`select count(*)::int products,count(*) filter(where "stockTracked")::int tracked,count(*) filter(where "costPriceMinor">0)::int costed,
 (select count(*)::int from store_delegations where property_id=${p}) duties,
 (select count(*)::int from suppliers where "propertyId"=${p}) suppliers,
 (select count(*)::int from stock_movements where "propertyId"=${p} and kind='opening') openings,
 (select count(*)::int from store_rules where property_id=${p}) rules,
 (select count(*)::int from hotel_controls where property_id=${p} and kind='Mapping') maps,
 (select max(through_day)::text from store_periods22 where property_id=${p} and opened_by is null) closed,
 (select max(s.through_day)::text from store_periods22 s join hotel_controls h on h.property_id=s.property_id and h.kind='CertifyMonth' and h.data->>'document'=s.document where s.property_id=${p} and s.opened_by is null) certified
 from menu_items where "propertyId"=${p} and "isActive"`
    : [];
  return {
    from,
    through,
    today,
    currency,
    full,
    setup,
    shared,
    departments: [...outlets.values()],
    products: [...products.values()].sort((a, b) => b.revenue - a.revenue),
    unpaid: unpaid.sort((a, b) => a.date.localeCompare(b.date)),
    budgets: budgets.map((b) => ({ ...b, location: label(b.location) })),
    bills: bills.map((b) => ({ ...b, location: label(b.location) })),
    positions: positions.map((r) => ({ ...r, location: label(r.location) })),
    journal: journal.map((a) => ({ ...a, category: classes.get(a.account) || 'Unclassified' })),
  };
}
