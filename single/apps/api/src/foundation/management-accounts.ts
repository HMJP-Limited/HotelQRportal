import { BadRequestException } from '@nestjs/common';
import {
  type Control,
  type Ctx,
  type Data,
  type Tx,
  amount,
  requireThat,
  lookup,
  save,
  dayOffset,
} from './model.js';
import { rule } from './registration-gate.js';
import { issueCredit } from './company-fiscal.js';
import { money } from './pay-engine.js';

type Book = { tx: Tx; p: string; zone: string; controls: Control[] };
type Account = { account: string; category: string };
const normal = (v: number) => (v < 0 ? '-' + money(-v) : money(v));
export function departmentFlows(
  data: { location: string; debit: string; credit: string; n: string }[],
) {
  return Array.from(new Set(data.map((d) => d.location)), (location) => {
    const entries = data.filter((d) => d.location === location);
    const movement = (...names: string[]) =>
      entries.reduce(
        (a, d) =>
          a + Number(d.n) * (Number(names.includes(d.debit)) - Number(names.includes(d.credit))),
        0,
      );
    const clearing = movement('Department clearing', 'Settlement clearing');
    return {
      location,
      sales: normal(-movement('Sales', 'Sales adjustments')),
      rooms: normal(-movement('Accommodation', 'Stay extras')),
      cashAndBank: normal(movement('Cash', 'Bank')),
      receivables: normal(movement('Company receivables', 'Room receivables', 'Guest receivables')),
      cost: normal(movement('Cost of sales')),
      internal: normal(movement('Internal consumption')),
      stockLoss: normal(movement('Stock loss')),
      payroll: normal(movement('Payroll expense', 'Salary expense')),
      salaryDueChange: normal(-movement('Salary payable')),
      statutoryChange: normal(
        -movement('PAYE payable', 'Pension payable', 'NHF payable', 'NSITF payable', 'ITF payable'),
      ),
      clearing: normal(clearing),
      review: clearing ? 'Review clearing movements' : '—',
    };
  });
}
export const monthEnds = (year: string) =>
  Array.from({ length: 12 }, (_, n) =>
    new Date(Date.UTC(+year, n + 1, 0)).toISOString().slice(0, 10),
  );
export function invoices(controls: Control[], day: string) {
  return controls
    .filter((x) => x.kind === 'TradeBill' && x.data.issued <= day)
    .map(({ data: v, code }) => {
      const paid = controls
        .filter((t) => t.kind === 'ApplyBill' && t.data.invoice === code && t.data.applied <= day)
        .reduce((s, t) => s + amount(t.data.total), 0);
      const credited = controls
        .filter((t) => t.kind === 'CreditBill' && t.data.invoice === code && t.data.applied <= day)
        .reduce((s, t) => s + amount(t.data.total), 0);
      const outstanding = amount(v.total) - paid - credited;
      return {
        code,
        party: v.party,
        side: v.side,
        due: v.day,
        face: v.total,
        paid: money(paid),
        credited: money(credited),
        outstanding: money(outstanding),
        status: !outstanding ? 'Settled' : v.day < day ? 'Overdue' : 'Scheduled',
      };
    });
}
export async function managementBook(c: Book, day: string, names: Account[]) {
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    dayOffset(day, 0) !== day
  )
    throw new BadRequestException('Enter one valid report date.');
  const reportingMonth = day.substring(0, 7);
  const { tx, p, zone } = c;
  const rollForward = await tx.$queryRaw<Data[]>`
with movement as (
 select side.account, (e.created at time zone ${zone})::date as d,side.n
 from store_effective24 e cross join lateral (values (e.debit,e.amount),(e.credit,-e.amount)) side(account,n)
 where e.property_id=${p} and e.created<(${day}::date+1)::timestamp at time zone ${zone} and e.amount is not null)
select coalesce(account,'Unclassified') account,
 round(coalesce(sum(n) filter(where d<${day}::date),0)/100.0,2)::text opening,
 round(coalesce(sum(n) filter(where d=${day}::date and n>0),0)/100.0,2)::text debit,
 round(coalesce(-sum(n) filter(where d=${day}::date and n<0),0)/100.0,2)::text credit,
 round(sum(n)/100.0,2)::text closing
from movement group by account order by account`;
  const recipeCoverage = await tx.$queryRaw<Data[]>`
select coalesce(l."nameI18n"->>'en',o."outletId") outlet,m."baseNameI18n"->>'en' product,o.currency,
 sum(i.quantity)::text units,
 coalesce(sum(i.quantity) filter(where o."paymentMethod"='owner_internal'),0)::text executive,
 round(coalesce(sum(i."linePriceMinor") filter(where o."paymentMethod" is distinct from 'owner_internal'),0)/100.0,2)::text commercial,
 coalesce(sum(i.quantity) filter(where r.unit_cost is null),0)::text "unitsWithoutRecipe",
 case when count(r.unit_cost)=count(*) then round(sum(r.unit_cost*i.quantity)::numeric/100,2)::text else 'Incomplete' end "recipeCost"
 from active_orders o join order_items i on i."orderId"=o.id join outlet_menu_items b on b.id=i."outletMenuItemId"
 join menu_items m on m.id=b."menuItemId" join outlets l on l.id=o."outletId"
 left join store_recipe25 r on r.line_id=i.id and r.property_id=o."propertyId"
 where o."propertyId"=${p} and not o."isSynthetic" and o.status in ('delivered','completed','completed_with_comp')
 and (o."deliveredAt" at time zone ${zone})::date=${day}::date and i.status not in ('voided','cancelled')
 group by o."outletId",l."nameI18n"->>'en',m.id,m."baseNameI18n"->>'en',o.currency order by 1,2`;
  const bills = invoices(c.controls, day);
  const data = await tx.$queryRaw<
    { location: string; debit: string; credit: string; n: string }[]
  >`select location,debit,credit,round(sum(amount))::text n from store_effective24 where property_id=${p} and (created at time zone ${zone})::date between date_trunc('month',${day}::date)::date and ${day}::date and amount is not null group by location,debit,credit`;
  const [cash] = await tx.$queryRaw<
    { total: string }[]
  >`select round(coalesce(sum((case when debit in ('Bank','Cash','Petty cash') then amount else 0 end)-(case when credit in ('Bank','Cash','Petty cash') then amount else 0 end)),0))::text total from store_effective24 where property_id=${p} and (created at time zone ${zone})::date<=${day}::date`;
  const future = c.controls.filter((x) => x.kind === 'CashPlan' && x.data.day > day);
  const plan = [7, 30, 90].map((n) => {
    const end = dayOffset(day, n);
    const net = bills
      .filter((b) => b.due <= end)
      .reduce((s, b) => s + (b.side === 'Payable' ? -1 : 1) * amount(b.outstanding), 0);
    const extra = future
      .filter((x) => x.data.day <= end)
      .reduce((s, x) => s + (x.data.side === 'Payable' ? -1 : 1) * amount(x.data.total), 0);
    return {
      through: end,
      opening: normal(+cash.total),
      invoices: normal(net),
      other: normal(extra),
      projected: normal(+cash.total + net + extra),
    };
  });
  const types = new Map(names.map((n) => [n.account, n.category]));
  const prior = await tx.$queryRaw<
    typeof data
  >`select location,debit,credit,round(sum(amount))::text n from store_effective24 where property_id=${p} and (created at time zone ${zone})::date between (date_trunc('month',${day}::date)-interval '1 month')::date and (${day}::date-interval '1 month')::date and amount is not null group by location,debit,credit`;
  const units = new Set([
    ...prior.map((x) => x.location),
    ...data.map((d) => d.location),
    ...c.controls.filter((x) => x.kind === 'OperatingBudget').map((x) => x.data.location),
  ]);
  const locations = await tx.outlet.findMany({
    where: { propertyId: p },
    select: { id: true, nameI18n: true },
  });
  const profit = [...units].map((location) => {
    let income = 0,
      cost = 0;
    for (const row of data.filter((x) => x.location === location)) {
      for (const [key, n] of [
        [row.debit, +row.n],
        [row.credit, -row.n],
      ] as const) {
        if (types.get(key) === 'Income') income -= n;
        if (types.get(key) === 'Expense') cost += n;
      }
    }
    const budget = lookup(c, 'OperatingBudget', location + '/' + reportingMonth)?.data.total;
    return {
      department: (locations.find((l) => l.id === location)?.nameI18n as Data)?.en ?? location,
      revenue: normal(income),
      expenses: normal(cost),
      result: normal(income - cost),
      budget: budget ?? '—',
      remaining: budget ? normal(amount(budget) - cost) : '—',
    };
  });
  const activity = c.controls
    .filter((t) => ['CreditBill', 'ApplyBill'].includes(t.kind) && t.data.applied <= day)
    .map(({ kind, data: d }) => ({
      day: d.applied,
      invoice: d.invoice,
      method: kind === 'CreditBill' ? 'Credit note' : d.tender,
      reference: d.reference,
      total: d.total,
    }));
  const sum = (rows: typeof bills) => rows.reduce((s, b) => s + amount(b.outstanding), 0);
  const sides = ['Payable', 'Receivable'];
  const aging = sides.map((side) => {
    const list = bills.filter((b) => b.side === side);
    const bucket = (min: number, max: number) =>
      money(
        sum(list.filter((b) => b.due <= dayOffset(day, -min) && b.due > dayOffset(day, -max - 1))),
      );
    return {
      side,
      current: money(sum(list.filter((b) => b.due >= day))),
      '1–30': bucket(1, 30),
      '31–60': bucket(31, 60),
      '61–90': bucket(61, 90),
      '91+': money(sum(list.filter((b) => b.due < dayOffset(day, -90)))),
      total: money(sum(list)),
    };
  });
  const counterparties = sides.flatMap((side) =>
    [...new Set(bills.filter((b) => b.side === side).map((b) => b.party))].map((party) => {
      const list = bills.filter((b) => b.side === side && b.party === party);
      return {
        side,
        party,
        invoices: String(list.length),
        overdue: money(sum(list.filter((b) => b.due < day))),
        outstanding: money(sum(list)),
      };
    }),
  );
  const balances = await tx.$queryRaw<
    { account: string; n: string }[]
  >`select account,coalesce(sum(case when debit=account then amount else 0 end - case when credit=account then amount else 0 end),0)::text n from (values ('Trade payables'),('Company receivables')) a(account) left join store_effective24 on property_id=${p} and (created at time zone ${zone})::date<=${day}::date and account in (debit,credit) group by account`;
  const controls = balances.map(({ account, n }) => {
    const payable = account === 'Trade payables',
      ledger = payable ? -Number(n) : Number(n),
      sub = sum(bills.filter((b) => b.side === (payable ? 'Payable' : 'Receivable')));
    return {
      account,
      ledger: normal(ledger),
      invoices: money(sub),
      difference: normal(ledger - sub),
    };
  });
  const prepayments = c.controls
    .filter((x) => x.kind === 'Prepay' && x.data.issued <= day)
    .map((x) => {
      const released = c.controls
        .filter(
          (t) => t.kind === 'RecognisePrepay' && t.data.code === x.code && t.data.issued <= day,
        )
        .reduce((s, t) => s + amount(t.data.total), 0);
      return {
        code: x.code,
        account: x.data.ledger,
        paid: x.data.total,
        released: money(released),
        remaining: money(amount(x.data.total) - released),
      };
    });
  const cashRows = await tx.$queryRaw<
    { account: string; inflow: string; outflow: string }[]
  >`select case when debit in ('Cash','Petty cash','Bank') then credit else debit end account,sum(case when debit in ('Cash','Petty cash','Bank') then amount else 0 end)::text inflow,sum(case when credit in ('Cash','Petty cash','Bank') then amount else 0 end)::text outflow from store_effective24 where property_id=${p} and (created at time zone ${zone})::date between date_trunc('month',${day}::date)::date and ${day}::date and (debit in ('Cash','Petty cash','Bank'))<>(credit in ('Cash','Petty cash','Bank')) and amount is not null group by 1 order by 1`;
  const cashflow = cashRows.map((r) => ({
    account: r.account,
    inflow: normal(+r.inflow),
    outflow: normal(+r.outflow),
    net: normal(+r.inflow - +r.outflow),
  }));
  const history = await tx.$queryRaw<
    { month: string; location: string; cost: string; paid: string; liability: string }[]
  >`
select to_char(created at time zone ${zone},'YYYY-MM') as month,location,
round(sum((case when debit='Payroll expense' then amount else 0 end)-(case when credit='Payroll expense' then amount else 0 end)))::text cost,
round(sum((case when debit='Salary payable' and credit='Bank' then amount else 0 end)-(case when debit='Bank' and credit='Salary payable' then amount else 0 end)))::text paid,
round(sum((case when credit='Salary payable' then amount else 0 end)-(case when debit='Salary payable' then amount else 0 end)))::text liability
from store_effective24 where property_id=${p} and (created at time zone ${zone})::date between date_trunc('month',${day}::date)-interval '11 months' and ${day}::date and (debit in ('Payroll expense','Salary payable') or credit in ('Payroll expense','Salary payable')) group by 1,2 order by 1 desc,2`;
  const payroll = history.map((h) => ({
    month: h.month,
    location: (locations.find((l) => l.id === h.location)?.nameI18n as Data)?.en ?? h.location,
    expense: normal(+h.cost),
    bankSettled: normal(+h.paid),
    salaryLiabilityChange: normal(+h.liability),
  }));
  const comparison = profit.map((x) => {
    const cost = history
      .filter(
        (h) =>
          h.month === reportingMonth &&
          ((locations.find((l) => l.id === h.location)?.nameI18n as Data)?.en ?? h.location) ===
            x.department,
      )
      .reduce((s, h) => s + Number(h.cost), 0);
    return {
      department: x.department,
      revenue: x.revenue,
      payroll: normal(cost),
      payrollShare: +x.revenue > 0 ? (cost / +x.revenue).toFixed(1) + '%' : '—',
      budget: x.budget,
      remaining: x.remaining,
    };
  });
  return {
    closingChecks: closingChecks(rollForward, types),
    priorComparison: profit.map((current, i) => {
      let previous = 0;
      for (const t of prior.filter((x) => x.location === [...units][i])) {
        if (['Income', 'Expense'].includes(types.get(t.credit) ?? '')) previous += Number(t.n);
        if (['Income', 'Expense'].includes(types.get(t.debit) ?? '')) previous -= Number(t.n);
      }
      return {
        department: current.department,
        current: current.result,
        previous: normal(previous),
        change: normal(amount(current.result, true) - previous),
      };
    }),
    rollForward,
    recipeCoverage,
    payroll,
    comparison,
    movements: departmentFlows(data).map((x) => ({
      ...x,
      location: (locations.find((l) => l.id === x.location)?.nameI18n as Data)?.en ?? x.location,
    })),
    dispatch: await tx.$queryRaw<
      { status: string; messages: string; attempts: string }[]
    >`select d.status,count(*)::text messages,sum(d.attempts)::text attempts from webhook_deliveries d join webhook_subscriptions s on s.id=d."subscriptionId" where s."propertyId"=${p} and ((d."createdAt" at time zone 'UTC') at time zone ${zone})::date between date_trunc('month',${day}::date)::date and ${day}::date group by d.status order by d.status`,
    cashflow,
    prepayments,
    fiscal: c.controls
      .filter((x) => x.kind === 'FiscalStatus')
      .map((x) => ({ number: x.code, ...x.data })),
    bills,
    plan,
    profit,
    activity,
    aging,
    counterparties,
    controls,
  };
}

export async function manage(c: Ctx, k: string, v: Data, id: string, names: Account[]) {
  const { p, tx, today } = c;
  if (v.location)
    requireThat(
      v.location === 'shared' ||
        (await tx.outlet.findFirst({ where: { id: v.location, propertyId: p } })),
      'Unknown location',
    );
  if (v.total) requireThat(amount(v.total) > 0, 'Enter a positive amount');
  if (k === 'OperatingBudget') return save(c, k, v.location + '/' + v.day.slice(0, 7), v, id);
  if (k === 'CashPlan') {
    requireThat(v.day > today && !lookup(c, k, v.code), 'Choose a future day and unused code');
    return save(c, k, v.code, v, id);
  }
  if (k === 'Prepay' || k === 'RecognisePrepay') {
    const initial = k === 'Prepay';
    const prior = lookup(c, 'Prepay', v.code);
    const released = c.controls
      .filter((x) => x.kind === 'RecognisePrepay' && x.data.code === v.code)
      .reduce((s, x) => s + amount(x.data.total), 0);
    requireThat(
      !c.controls.some((x) => x.kind === k && x.data.reference === v.reference),
      'Duplicate reference',
    );
    requireThat(
      initial
        ? !prior && names.some((n) => n.account === v.ledger && n.category === 'Expense')
        : prior && amount(prior.data.total) >= released + amount(v.total),
      'Check expense account, code and remaining balance',
    );
    await post(
      tx,
      p,
      id,
      initial ? v.location : prior!.data.location,
      v.reference,
      initial ? 'Prepaid expenses' : prior!.data.ledger,
      initial ? 'Bank' : 'Prepaid expenses',
      amount(v.total),
    );
    return save(c, k, initial ? v.code : id, { ...v, issued: today }, id);
  }
  if (k === 'TradeBill') {
    const debtors = rule(c, 'debtors');
    const t = debtors.profiles.find((r) => r.code === v.party.toUpperCase());
    if (debtors.enabled && v.side === 'Receivable' && t) {
      const [held] = await tx.$queryRaw<
        { n: string }[]
      >`select coalesce(sum(amount),0)::text n from reception_credit where property_id=${p} and company=${t.code} and state in ('reserved','approved')`;
      const existing = invoices(c.controls, today).filter(
        (b) => b.side === 'Receivable' && b.party.toUpperCase() === t.code,
      );
      requireThat(
        !existing.some((b) => b.status === 'Overdue') &&
          Number(held.n) +
            amount(v.total) +
            existing.reduce((n, b) => n + amount(b.outstanding), 0) <=
            t.ceiling * 100,
        'This invoice exceeds the available company credit.',
      );
    }
    requireThat(!lookup(c, 'FiscalStatus', v.code), 'Number is reserved for a fiscal document.');
    requireThat(
      !lookup(c, k, v.code) &&
        v.day >= today &&
        !c.controls.some(
          (t) => t.kind === k && t.data.party === v.party && t.data.reference === v.reference,
        ),
      'Verify due date and duplicate invoice',
    );
    const payable = v.side === 'Payable';
    requireThat(
      names.some((n) => n.account === v.ledger && n.category === (payable ? 'Expense' : 'Income')),
      'Use an expense for purchases or an income account for sales',
    );
    await post(
      tx,
      p,
      id,
      v.location,
      v.reference,
      payable ? v.ledger : 'Company receivables',
      payable ? 'Trade payables' : v.ledger,
      amount(v.total),
    );
    return save(c, k, v.code, { ...v, issued: today }, id);
  }
  if (k === 'ApplyBill' || k === 'CreditBill') {
    const offset = k === 'CreditBill' ? lookup(c, 'TradeBill', v.invoice)?.data.ledger : v.tender;
    const bill = invoices(c.controls, today).find((b) => b.code === v.invoice);
    requireThat(
      bill &&
        amount(bill.outstanding) >= amount(v.total) &&
        !c.controls.some((t) => t.kind === k && t.data.reference === v.reference),
      'Check remaining balance and receipt reference',
    );
    const payable = bill.side === 'Payable';
    await post(
      tx,
      p,
      id,
      lookup(c, 'TradeBill', v.invoice)!.data.location,
      v.reference,
      payable ? 'Trade payables' : offset!,
      payable ? offset! : 'Company receivables',
      amount(v.total),
    );
    const note = k === 'CreditBill' ? await issueCredit(c, v, id) : undefined;
    const saved = await save(c, k, id, { ...v, applied: today, ...(note ? { note } : {}) }, id);
    return {
      ...saved,
      previousOutstanding: bill.outstanding,
      newOutstanding: money(amount(bill.outstanding) - amount(v.total)),
    };
  }
  if (k === 'AccrualPlan') {
    requireThat(
      v.start >= today &&
        v.start.endsWith('-01') &&
        v.end >= v.start &&
        v.end <= dayOffset(v.start, 730) &&
        !lookup(c, k, v.code),
      'Use a unique code and up to 24 months starting on the first',
    );
    requireThat(
      names.some((n) => n.account === v.ledger && n.category === 'Expense'),
      'Select an expense',
    );
    return save(c, k, v.code, v, id);
  }
  if (k === 'StopAccrual') {
    requireThat(
      lookup(c, 'AccrualPlan', v.code) && !lookup(c, k, v.code),
      'Select an active schedule',
    );
    return save(c, k, v.code, v, id);
  }
  throw Error('Unknown journal action');
}
async function post(
  tx: Tx,
  p: string,
  id: string,
  location: string,
  reference: string,
  debit: string,
  credit: string,
  n: number,
) {
  const closed = await tx.$queryRaw<
    unknown[]
  >`select from store_periods22 s join properties p on p.id=s.property_id where p.id=${p} and s.opened_by is null and through_day >=(now() at time zone p."timeZone")::date`;
  requireThat(!closed.length, 'Posting period closed');
  await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${location},${'management/' + id},${reference},${debit},${credit},${n})`;
}
export async function accrue(tx: Tx) {
  const plans = await tx.$queryRaw<
    { property_id: string; id: string; data: Data; period: string }[]
  >`select h.property_id,h.id,h.data,to_char(now() at time zone p."timeZone",'YYYY-MM') period from hotel_controls h join properties p on p.id=h.property_id where p.status='active' and h.kind='AccrualPlan' and (now() at time zone p."timeZone")::date::text between h.data->>'start' and h.data->>'end' and not exists(select from store_periods22 z where z.property_id=h.property_id and z.opened_by is null and z.through_day>=(now() at time zone p."timeZone")::date) and not exists(select from hotel_controls x where x.property_id=h.property_id and x.kind='StopAccrual' and x.code=h.code) and not exists(select from store_postings e where e.property_id=h.property_id and e.event='management/'||h.id||'/'||to_char(now() at time zone p."timeZone",'YYYY-MM')) order by h.property_id,h.id limit 10`;
  for (const r of plans) {
    const p = r.property_id;
    await tx.$queryRaw`select 1 from pg_advisory_xact_lock(hashtextextended(${'hotel-controls/' + p},0))`;
    const check = await tx.$queryRaw<
      unknown[]
    >`select from hotel_controls where property_id=${p} and kind='StopAccrual' and code=${r.data.code} union all select from store_postings where property_id=${p} and event=${'management/' + r.id + '/' + r.period}`;
    if (!check.length)
      await post(
        tx,
        p,
        r.id + '/' + r.period,
        r.data.location,
        r.data.reference,
        r.data.ledger,
        'Accrued expenses',
        amount(r.data.total),
      );
  }
}

export function closingChecks(rows: Data[], types: Map<string, string>): Data[] {
  const sum = (key: string) => rows.reduce((n, row) => n + amount(row[key], true), 0);
  const delta = sum('debit') - sum('credit');
  const result = [
    {
      check: 'Daily debit less credit',
      difference: normal(delta),
      action: delta ? 'Investigate' : 'Balanced',
    },
    {
      check: 'Closing trial balance',
      difference: normal(sum('closing')),
      action: sum('closing') ? 'Investigate' : 'Balanced',
    },
  ];
  for (const r of rows) {
    const balance = amount(r.closing, true);
    const diff = amount(r.opening, true) + amount(r.debit) - amount(r.credit) - balance;
    if (diff)
      result.push({ check: r.account, difference: normal(diff), action: 'Reconcile movement' });
    if (balance && (!types.has(r.account) || /suspense|unclassified|unallocated/i.test(r.account)))
      result.push({
        check: r.account,
        difference: r.closing,
        action: 'Classify and clear with an approved journal',
      });
  }
  return result;
}
