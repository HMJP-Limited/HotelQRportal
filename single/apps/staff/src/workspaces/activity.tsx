import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, ChevronRight, Users, ChartColumn, CalendarDays } from 'lucide-react';
import { api } from '../lib/api.js';
import { Graph } from './visuals.js';

type Outlet = {
  id: string;
  name: string;
  orders: number;
  sales: number;
  paid: number;
  due: number;
  delivered: number;
  executive: number;
  receipts: number;
  review: number;
};
export type TradingDay = { date: string; orders: number; outlets: Outlet[] };
const fields = [
  'orders',
  'sales',
  'paid',
  'due',
  'delivered',
  'executive',
  'receipts',
  'review',
] as const;
export function aggregate(days: TradingDay[]) {
  const map = new Map<string, Outlet>();
  for (const day of days)
    for (const row of day.outlets) {
      const previous = map.get(row.id);
      if (!previous) map.set(row.id, { ...row });
      else for (const k of fields) previous[k] += row[k];
    }
  return [...map.values()].sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));
}
function total(rows: Outlet[], field: (typeof fields)[number]) {
  return rows.reduce((n, x) => n + x[field], 0);
}
export function Activity({
  days,
  period,
  amount,
  property,
  outlet,
  user,
  currency,
  shifts,
  select,
  zone,
}: {
  days: TradingDay[];
  period: (v: number) => void;
  amount: (v: number) => string;
  property: string;
  outlet: string;
  user: string;
  currency: string;
  shifts: (id?:string) => void;
  select: (v: string) => void;
  zone: string;
}) {
  const [daily, change] = useState(false);
  const rows = aggregate(days);
  const start = days[0]!.date,
    end = days[days.length - 1]!.date;
  const params = new URLSearchParams({ from: start, to: end, ...(outlet ? { outlet } : {}) });
  const shiftQuery = useQuery({
    queryKey: ['account-shifts', property, user, start, end, outlet],
    queryFn: () =>
      api<{ count: number; rows: { id: string; endsAt: string; user: { name: string } }[] }>(
        '/api/v1/staff/oversight/' + property + '/shift-reports?' + params,
      ),
    gcTime: 0,
    refetchInterval: 60000,
    retry: false,
  });
  const shift = shiftQuery.data;
  const shown = daily
    ? [...days]
        .reverse()
        .map((day) => ({
          id: day.date,
          name: day.date,
          orders: day.orders,
          sales: total(day.outlets, 'sales'),
          paid: total(day.outlets, 'paid'),
          due: total(day.outlets, 'due'),
          delivered: total(day.outlets, 'delivered'),
          executive: total(day.outlets, 'executive'),
          receipts: total(day.outlets, 'receipts'),
          review: total(day.outlets, 'review'),
        }))
    : rows;
  const series = days.map((d) => ({
    date: d.date,
    first: total(d.outlets, 'sales'),
    second: total(d.outlets, 'receipts'),
  }));
  return (
    <div className="book">
      <div className="between book-top">
        <div>
          <h2>Trading activity</h2>
          <span className="meta">
            {start} – {end} · {zone}
          </span>
        </div>
        <button className="secondary" onClick={()=>shifts()}>
          <Users />
          Staff shifts{shift ? ' · ' + shift.count : ''}
          <ChevronRight />
        </button>
      </div>
      <div className="book-blocks">
        {[
          [
            'Orders taken',
            amount(total(rows, 'sales')),
            'Distinct orders · ' + days.reduce((n, x) => n + x.orders, 0),
          ],
          ['Covered', amount(total(rows, 'paid')), 'Payments and room postings'],
          ['Still due', amount(total(rows, 'due')), 'On orders placed in this period'],
          ['Receipts', amount(total(rows, 'receipts')), total(rows, 'review') + ' to reconcile'],
        ].map(([label, value, hint]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{value}</b>
            <small>{hint}</small>
          </div>
        ))}
      </div>
      <div className="book-layout">
        <Graph series={series} finance operational currency={currency} setDays={period} />
        <section className="box">
          <div className="head">
            <h2>Staff shifts</h2>
            <button className="link" onClick={()=>shifts()}>
              History ↗
            </button>
          </div>
          {shiftQuery.isError ? (
            <p>Unable to load shifts.</p>
          ) : !shift ? (
            <p>Loading shifts…</p>
          ) : !shift.count ? (
            <p>No shifts started in this scope.</p>
          ) : (
            shift.rows.slice(0, 4).map((s) => {
              const remaining = Date.parse(s.endsAt) - Date.now();
              return (
                <button className="row" key={s.id} onClick={()=>shifts(s.id)}>
                  <Clock />
                  <span className="grow">
                    <b>{s.user.name}</b>
                    <small>
                      {remaining > 0 ? 'Ends ' : 'Ended '}
                      {new Date(s.endsAt).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: zone,
                      })}
                    </small>
                  </span>
                  <span className="book-state">
                    {remaining > 0 ? 'Active' : remaining > -3600000 ? 'Preparing' : 'Ended'}
                  </span>
                </button>
              );
            })
          )}
          <p>Shifts by start date. Reports are available one hour after the latest end time.</p>
        </section>
      </div>
      <section className="box book-rows">
        <div className="head">
          <h2>{daily ? 'Daily activity' : 'Outlet activity'}</h2>
          <div className="between">
            <button aria-pressed={!daily} onClick={() => change(false)}>
              <ChartColumn />
              Outlets
            </button>
            <button aria-pressed={daily} onClick={() => change(true)}>
              <CalendarDays />
              Days
            </button>
          </div>
        </div>
        <div className="book-scroll">
          <table>
            <thead>
              <tr>
                {[
                  daily ? 'Date' : 'Outlet',
                  'Orders',
                  'Order value',
                  'Covered',
                  'Still due',
                  'Delivered',
                  'Receipts',
                  'Executive',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>
                    {daily ? (
                      <button className="link" onClick={() => select(r.id)}>
                        {r.name} ↗
                      </button>
                    ) : (
                      r.name
                    )}
                  </td>
                  <td>{r.orders}</td>
                  {(['sales', 'paid', 'due', 'delivered', 'receipts', 'executive'] as const).map(
                    (k) => (
                      <td key={k} className={k === 'due' && r.due ? 'attention' : ''}>
                        {amount(r[k])}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Order value is after credits, by supplying outlet. Split orders can appear in multiple
          outlets but count once in the total. Delivered sales use delivery date. Receipts use
          capture date and collecting outlet. Executive orders are shown separately.
        </p>
      </section>
    </div>
  );
}
