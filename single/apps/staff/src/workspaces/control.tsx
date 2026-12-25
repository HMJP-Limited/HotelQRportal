import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ClipboardCheck, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import type { StoreData } from '../features/store-board.js';
import { statementRows, type Receipt } from './statement.js';
import './control.css';
type Metric = {
  name: string;
  revenue: number;
  cost: number;
  missing: number;
  units: number;
  expenses: number;
  due: number;
};
type Report = {
  from: string;
  through: string;
  today: string;
  currency: string;
  full: boolean;
  shared: number;
  setup?: {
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
  };
  departments: Metric[];
  products: (Metric & { outlet: string; sku: string; drink: boolean })[];
  positions: { location: string; value: number; missing: number; issues: number; loss: number }[];
  unpaid: { name: string; date: string; outlet: string; amount: number }[];
  bills: {
    location: string;
    name: string;
    side: string;
    ref: string;
    days: number | null;
    due: string;
    amount: number;
  }[];
  journal: { account: string; category: string; opening: number; delta: number; missing: number }[];
  budgets: {
    name: string;
    location: string;
    start: string;
    end: string;
    planned: number;
    spent: number;
  }[];
};
type Actions = {
  data?: StoreData;
  launch: (action: string, values?: Record<string, string>) => void;
  go: (page: string) => void;
};
function Table({
  title,
  cols,
  rows,
  empty = 'No records in this scope',
}: {
  title: string;
  cols: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  return (
    <section>
      <h3>
        {title} <small>{rows.length}</small>
      </h3>
      {rows.length ? (
        <div className="tc-scroll">
          <table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((x, j) => (
                    <td key={j}>{x}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{empty}</p>
      )}
    </section>
  );
}
function tabs(names: string[], pick: (v: string) => void, active: string) {
  return (
    <div className="tc-tabs">
      {names.map((n) => (
        <button key={n} aria-pressed={active === n} onClick={() => pick(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}
function tiles(rows: [string, ReactNode, string][]) {
  return (
    <div className="tc-kpi">
      {rows.map(([name, v, note]) => (
        <div key={name}>
          <small>{name}</small>
          <strong>{v}</strong>
          <span>{note}</span>
        </div>
      ))}
    </div>
  );
}
const alert = (s: string) => <span className="tc-warn">{s}</span>;
function Tasks({ actions, keys }: { actions: Actions; keys: string[] }) {
  return (
    <div className="tc-actions">
      {keys.map((k) => {
        const f = actions.data?.forms.find((f) => f.action === k);
        return f ? (
          <button key={k} onClick={() => actions.launch(k)}>
            {f.label}
            <ArrowUpRight size={15} />
          </button>
        ) : null;
      })}
    </div>
  );
}
export function FinanceControl({
  url,
  user,
  actions,
  day,
  receipts,
  close,
  controls,
}: {
  url: string;
  user: string;
  actions?: Actions;
  day?: string;
  receipts?: Receipt[];
  close?: ReactNode;
  controls?: boolean;
}) {
  const [view, pick] = useState('Performance'),
    [filter, find] = useState(''),
    [first, from] = useState(day?.slice(0, 7) + '-01'),
    [last, to] = useState(day || '');
  const path = day ? url + '&from=' + first + '&day=' + last : url;
  const q = useQuery({
    queryKey: ['trade-control', path, user],
    queryFn: () => api<Report>(path),
    gcTime: 0,
    retry: false,
    refetchInterval: 120000,
  });
  const bankUrl = url.replace('control=1&', '') + '&day=' + last;
  const bank = useQuery({
    queryKey: ['trade-control', bankUrl, user],
    queryFn: () => api<{ payments: Receipt[] }>(bankUrl),
    enabled: !!actions && view === 'Bank import' && last !== day && !!q.data,
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  const creditRows = last === day ? receipts : bank.data?.payments;
  const r = q.data;
  const number = new Intl.NumberFormat('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const cash = (n: number) => number.format(n / 100);
  const sum = (k: keyof Omit<Metric, 'name'>) => r?.departments.reduce((s, d) => s + d[k], 0) || 0;
  const gross = sum('revenue') - sum('cost'),
    profit = gross - sum('expenses') - (r?.shared || 0);
  const net = (d: Metric) =>
    d.missing ? alert(d.missing + ' uncosted') : cash(d.revenue - d.cost - d.expenses);
  const journal = r?.journal || [];
  const balance = (category: string) =>
    journal
      .filter((j) =>
        category === 'Cash'
          ? ['Cash', 'Bank', 'Petty cash'].includes(j.account)
          : j.category === category,
      )
      .reduce((n, j) => n + j.delta + j.opening, 0);
  const setup = r?.setup;
  const views = [
    'Performance',
    'Product margins',
    'Debts',
    'Cash & budgets',
    'Statements',
    'Inventory',
    ...(actions ? ['Bank import', 'Close & setup'] : []),
  ];
  const recap = (n: number) => (sum('missing') ? 'Cost incomplete' : cash(n));
  const incomplete = journal.some((x) => x.missing || x.category === 'Unclassified');
  const period = (category: string) =>
    journal.filter((x) => x.category === category).reduce((s, x) => s + x.delta, 0);
  return (
    <div className="trade-control">
      <div className="tc-bar">
        <h2>Financial control</h2>
        {day && (
          <>
            <label>
              From
              <input type="date" max={last} value={first} onChange={(e) => from(e.target.value)} />
            </label>
            <label>
              Through
              <input type="date" min={first} value={last} onChange={(e) => to(e.target.value)} />
            </label>
          </>
        )}
        <button onClick={() => q.refetch()} aria-label="Refresh financial control">
          <RefreshCw size={16} />
        </button>
      </div>
      {q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : !r ? (
        <p>Checking records…</p>
      ) : (
        <>
          <p>
            {r.currency} · {r.from} – {r.through} · {r.full ? 'Whole property' : 'Assigned outlets'}{' '}
            ·{' '}
            {setup?.certified
              ? 'Last certified month end ' + setup.certified
              : 'Provisional figures'}
          </p>
          {tiles([
            ['Net sales', cash(sum('revenue')), 'Excludes VAT, service, tips and executive orders'],
            [
              'Gross profit',
              recap(gross),
              sum('missing') ? sum('missing') + ' costs to review' : 'Sales less cost of goods',
            ],
            ['Operating result', recap(profit), 'After direct and scoped expenses'],
            ['Due on sales', cash(sum('due')), r.unpaid.length + ' open balances'],
          ])}
          {tabs(views, pick, view)}
          {view === 'Performance' && (
            <>
              <Table
                title="Department performance"
                cols={[
                  'Outlet',
                  'Units',
                  'Net sales',
                  'Cost of sales',
                  'Expenses',
                  'Result',
                  'Due',
                ]}
                rows={r.departments.map((d) => [
                  d.name,
                  d.units,
                  cash(d.revenue),
                  d.missing ? '—' : cash(d.cost),
                  cash(d.expenses),
                  net(d),
                  cash(d.due),
                ])}
              />
              <p>
                Delivered sales follow split allocations. Shared expenses of {cash(r.shared)} are
                included once in the total. Expenses use whole business dates. Results use recorded
                fulfilment or sale-time costs. Check the ledger for adjustments and other income.
              </p>
              <Table
                title="Needs attention"
                cols={['Review', 'Details']}
                rows={[
                  ...r.departments
                    .filter((d) => d.missing)
                    .map((d) => [d.name, d.missing + ' missing cost records']),
                  ...r.bills
                    .filter((b) => (b.days || 0) > 0)
                    .map((b) => [b.name, b.ref + ' · ' + b.days + ' days overdue']),
                  ...r.budgets
                    .filter((b) => b.spent > b.planned)
                    .map((b) => [b.name, 'Over budget by ' + cash(b.spent - b.planned)]),
                  ...r.positions
                    .filter((p) => p.loss || p.missing)
                    .map((p) => [
                      p.location,
                      p.missing ? 'Incomplete inventory costs' : 'Stock loss ' + cash(p.loss),
                    ]),
                ]}
              />
            </>
          )}
          {view === 'Product margins' && (
            <>
              <input
                placeholder="Item, SKU or outlet"
                aria-label="Filter products"
                value={filter}
                onChange={(e) => find(e.target.value)}
              />
              <Table
                title="Kitchen and beverage profitability"
                cols={[
                  'Product',
                  'Outlet',
                  'Units',
                  'Net sales',
                  'Saved cost',
                  'Gross profit',
                  'Margin',
                ]}
                rows={r.products
                  .filter((p) =>
                    (p.name + ' ' + p.sku + ' ' + p.outlet)
                      .toLowerCase()
                      .includes(filter.toLowerCase()),
                  )
                  .map((d) => [
                    d.name,
                    d.outlet,
                    d.units,
                    cash(d.revenue),
                    d.missing ? '—' : cash(d.cost),
                    net(d),
                    d.missing || d.revenue <= 0
                      ? '—'
                      : (((d.revenue - d.cost) * 100) / d.revenue).toFixed(1) + '%',
                  ])}
              />
            </>
          )}
          {view === 'Debts' && (
            <>
              <p>
                Outstanding supplier and company invoices as of {r.today}. The order list uses the
                selected sales period. Review related invoices before collecting a balance.
              </p>
              {(['Payable', 'Receivable'] as const).map((side) => {
                const bills = r.bills.filter((b) => b.side === side);
                return (
                  <div key={side}>
                    {tiles(
                      ['Current', '1–30', '31–60', '61+'].map((name, i) => [
                        side + ' · ' + name,
                        cash(
                          bills
                            .filter((b) => {
                              const a = b.days || 0;
                              return (a <= 0 ? 0 : a <= 30 ? 1 : a <= 60 ? 2 : 3) === i;
                            })
                            .reduce((s, b) => s + b.amount, 0),
                        ),
                        i ? 'Days overdue' : 'Not overdue',
                      ]),
                    )}
                    <Table
                      title={side === 'Payable' ? 'Supplier payments' : 'Company credit'}
                      cols={['Account', 'Outlet', 'Reference', 'Due', 'Reminder', 'Balance']}
                      rows={bills.map((b) => [
                        b.name,
                        b.location,
                        b.ref,
                        b.due,
                        (b.days || 0) > 0
                          ? alert(b.days + ' days late')
                          : b.days !== null && b.days >= -7
                            ? 'Due this week'
                            : 'Upcoming',
                        cash(b.amount),
                      ])}
                    />
                  </div>
                );
              })}
              {actions && (
                <Tasks
                  actions={actions}
                  keys={['Payment', 'Company', 'CreditSale', 'CompanyPayment', 'CreditLimit']}
                />
              )}
              <Table
                title="Outstanding orders"
                cols={['Order', 'Outlet', 'Delivered', 'Due']}
                rows={r.unpaid.map((x) => [x.name, x.outlet, x.date, cash(x.amount)])}
              />
            </>
          )}
          {view === 'Cash & budgets' && (
            <>
              <Table
                title="Cash position through period end"
                cols={['Account', 'Opening', 'Net movement', 'Closing']}
                rows={journal
                  .filter((x) =>
                    ['Bank', 'Cash', 'Settlement clearing', 'Petty cash'].includes(x.account),
                  )
                  .map((x) => [
                    x.account,
                    cash(x.opening),
                    cash(x.delta),
                    cash(x.opening + x.delta),
                  ])}
              />
              <p>
                Cash, bank and petty cash total {cash(balance('Cash'))}. Settlement clearing is
                excluded until matched. Budgets show approved spending for each full budget period.
              </p>
              <Table
                title="Budget variance"
                cols={['Budget', 'Scope', 'Period', 'Budget', 'Actual', 'Remaining']}
                rows={r.budgets.map((b) => [
                  b.name,
                  b.location,
                  b.start + ' – ' + b.end,
                  cash(b.planned),
                  cash(b.spent),
                  b.planned < b.spent
                    ? alert(cash(b.planned - b.spent))
                    : cash(b.planned - b.spent),
                ])}
              />
              {actions && <button onClick={() => actions.go('planning')}>Manage budgets</button>}
            </>
          )}
          {view === 'Inventory' && (
            <>
              <Table
                title="Current stock and period losses"
                cols={['Location', 'Inventory', 'Losses', 'Internal issues', 'Uncosted']}
                rows={r.positions.map((x) => [
                  x.location,
                  x.missing ? '—' : cash(x.value),
                  cash(x.loss),
                  cash(x.issues),
                  x.missing,
                ])}
              />
              <p>
                Stock values use the latest recorded average. Review missing costs before relying on
                subtotals.
              </p>
            </>
          )}
          {view === 'Statements' && (
            <>
              <p>
                Provisional ledger position. Revenue and costs follow posted events here. An outlet
                selection is a partial view. Review unmapped accounts before certification.
              </p>
              {tiles([
                ['Assets', cash(balance('Asset')), 'At period end'],
                ['Liabilities', cash(-balance('Liability')), 'At period end'],
                [
                  'Equity',
                  cash(-balance('Equity') - balance('Income') - balance('Expense')),
                  'Including earnings',
                ],
                [
                  'Ledger net result',
                  incomplete || sum('missing')
                    ? 'Review'
                    : cash(-period('Income') - period('Expense')),
                  'Income less expenses',
                ],
              ])}
              <Table
                title="Trial balance"
                cols={[
                  'Account',
                  'Class',
                  'Opening',
                  'Movement',
                  'Closing debit',
                  'Closing credit',
                ]}
                rows={journal.map((j) => [
                  j.account,
                  j.category,
                  cash(j.opening),
                  cash(j.delta),
                  j.missing ? alert('Review') : cash(Math.max(0, j.opening + j.delta)),
                  cash(Math.max(0, -j.opening - j.delta)),
                ])}
              />
              {actions && controls && (
                <button onClick={() => actions.go('controls')}>
                  Review and certify monthly statements
                </button>
              )}
            </>
          )}
          {view === 'Bank import' &&
            actions &&
            (creditRows ? (
              <Bank key={last} actions={actions} day={last} receipts={creditRows} />
            ) : (
              <p>
                {bank.isError
                  ? 'Receipt lookup failed. Reopen Bank import to retry.'
                  : 'Loading receipts…'}
              </p>
            ))}
          {view === 'Close & setup' && actions && (
            <>
              {close}
              {setup && (
                <>
                  <Table
                    title="Property onboarding"
                    cols={['Checkpoint', 'Recorded', 'Action']}
                    rows={[
                      [
                        'Product costs',
                        setup.costed + ' of ' + setup.products,
                        'Confirm unit costs and recipes',
                      ],
                      [
                        'Stock tracking',
                        setup.tracked + ' of ' + setup.products,
                        'Exclude non-stock services',
                      ],
                      ['Store duties', setup.duties, 'Check assignment limits'],
                      ['Suppliers', setup.suppliers, 'Verify supplier list'],
                      ['Opening stock movements', setup.openings, 'Approve the physical count'],
                      ['Reorder rules', setup.rules, 'Review minimums'],
                      ['Account mappings', setup.maps, 'Verify account codes and opening balances'],
                      ['Period closed through', setup.closed || 'None', 'Reconcile days and tills'],
                      [
                        'Last certified month',
                        setup.certified || 'None',
                        'Submit for independent review',
                      ],
                    ]}
                  />
                  <Tasks
                    actions={actions}
                    keys={[
                      'Account',
                      'OpeningLedger',
                      'Entry',
                      'DepositTill',
                      'Closing25',
                      'ClosePeriod',
                      'ReopenPeriod',
                    ]}
                  />
                  {controls && (
                    <button onClick={() => actions.go('controls')}>
                      Daily verification and month-end sign-off
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
function Bank({ actions, receipts, day }: { actions: Actions; receipts: Receipt[]; day: string }) {
  const [rows, set] = useState<ReturnType<typeof statementRows>>([]),
    [error, fail] = useState('');
  return (
    <section>
      <h3>Statement matching · {day}</h3>
      <p>
        Matches receipts captured on the Through date. Use the payment ID, provider reference or
        unique order number. Enter gross amount and fee in major currency units. One credit per row.
        Review each suggestion before submitting it for approval.
      </p>
      <code>reference,payment,amount,fee</code>
      <input
        type="file"
        aria-label="Import bank CSV"
        accept=".csv,text/csv"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          set([]);
          fail('');
          if (!file) return;
          try {
            if (file.size > 160000) throw Error('File exceeds 160 KB');
            set(statementRows(await file.text(), receipts));
          } catch (err) {
            fail((err as Error).message);
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      <Table
        title="Import review"
        cols={['Bank reference', 'Payment', 'Gross', 'Fee', 'Match']}
        rows={rows.map((r) => [
          r.reference,
          r.payment,
          r.amount,
          r.fee,
          r.reason ? (
            alert(r.reason)
          ) : actions.data?.forms.some((f) => f.action === 'BankBatch') ? (
            <button onClick={() => actions.launch('BankBatch', r.values)}>Review match</button>
          ) : (
            'Finance access required'
          ),
        ])}
      />
      <Tasks actions={actions} keys={['BankBatch', 'MatchBank', 'StatementCase']} />
      <Table
        title="Receipts to reconcile"
        cols={['Order', 'Payment ID', 'Balance']}
        rows={receipts
          .filter((t) => t.diff > 0)
          .map((t) => [t.number, t.id, (t.diff / 100).toFixed(2)])}
      />
    </section>
  );
}
export function StockControl({ actions }: { actions: Actions }) {
  const [view, pick] = useState('Replenishment'),
    [search, find] = useState(''),
    [location, limit] = useState('');
  const s = actions.data;
  if (!s?.dashboard || s.dashboard.blind) return null;
  const d = s.dashboard,
    products = new Map(s.products.map((p) => [p.id, p]));
  const q = search.trim().toLowerCase();
  const ids = new Set(d.codes?.filter((c) => c.code.toLowerCase() === q).map((c) => c.item));
  const items = (d.planning || [])
    .filter((r) => {
      const i = products.get(r.item);
      return (
        (!location || location === r.source) &&
        (!q ||
          ids.has(r.item) ||
          [i?.sku, i?.name, r.location].some((n) => n?.toLowerCase().includes(q)))
      );
    })
    .sort(
      (a, b) => b.atRisk - a.atRisk || b.reorder - a.reorder || b.risks.length - a.risks.length,
    );
  const risks = items.filter((x) => x.risks.length || x.blocked);
  const name = (id: string) => {
    const p = products.get(id);
    return (
      <>
        {p?.name}
        <small>
          {p?.sku} · {p?.unit}
        </small>
      </>
    );
  };
  const available = (key: string) => s.forms.some((f) => f.action === key);
  return (
    <div className="trade-control">
      <div className="tc-bar">
        <h2>Stock planning</h2>
        <span>As of {s.today}</span>
      </div>
      {tabs(
        ['Replenishment', 'Exceptions', 'Consumption & yield', 'Count floor', 'Setup'],
        pick,
        view,
      )}
      {['Replenishment', 'Exceptions', 'Count floor'].includes(view) && (
        <>
          <div className="tc-bar">
            <input
              type="search"
              aria-label="Search stock"
              placeholder="Scan code or find a product"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            <select
              value={location}
              aria-label="Limit stock to location"
              onChange={(e) => limit(e.target.value)}
            >
              <option value="">All locations</option>
              {s.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          {tiles([
            ['Stock positions', items.length, 'Products by location'],
            ['Reorder', items.filter((i) => i.reorder > 0).length, 'Below cover or minimum'],
            [
              'Expiry risk',
              items.filter((i) => i.atRisk > 0).length,
              'Lots unlikely to sell through',
            ],
            ['Review', risks.length, 'Positions needing attention'],
          ])}
        </>
      )}
      {view === 'Replenishment' && (
        <>
          <p>
            Demand weighs the last seven days and the preceding 23 days equally. At seven days of
            cover or the configured minimum, the planner suggests a 14-day target or the higher
            configured target, rounded up to whole packs. Check pending deliveries before requesting
            stock.
          </p>
          <Table
            title="Order recommendations"
            cols={[
              'Item',
              'Location',
              'Free',
              'Used · 7d',
              'Used · 30d',
              'Days left',
              'Pack',
              'Suggested units',
              'Review',
            ]}
            rows={items.map((i) => [
              name(i.item),
              i.location,
              i.free,
              i.recent,
              i.units,
              i.cover ?? '—',
              i.pack,
              i.reorder,
              i.blocked ? (
                alert('On hold')
              ) : i.reorder && available('Purchase') ? (
                <button
                  onClick={() =>
                    actions.launch('Purchase', {
                      item: i.item,
                      source: i.source,
                      qty: String(i.reorder),
                    })
                  }
                >
                  Request
                </button>
              ) : (
                '—'
              ),
            ])}
            empty="No balances in this selection. Check locations and opening counts under Setup."
          />
          <Tasks actions={actions} keys={['Rule', 'Purchase', 'Tender', 'SupplyRoute']} />
        </>
      )}
      {view === 'Exceptions' && (
        <>
          <p>
            At risk assumes earliest expiry first. Negative days indicate expired stock. A large
            issue exceeds both three units and four days of estimated demand.
          </p>
          <Table
            title="Risk review"
            cols={[
              'Product',
              'Department',
              'Days to expiry',
              'At risk',
              'Waste',
              'Adjustments',
              'Alert',
            ]}
            rows={risks.map((i) => [
              name(i.item),
              i.location,
              i.expires ?? '—',
              i.atRisk,
              i.waste,
              i.variance,
              alert([...i.risks, ...(i.blocked ? ['On hold'] : [])].join(' · ')),
            ])}
          />
          <Tasks actions={actions} keys={['AcknowledgeRisk', 'CaseFile', 'Waste', 'Count']} />
        </>
      )}
      {view === 'Consumption & yield' && (
        <>
          <Tasks
            actions={actions}
            keys={['UsageShift', 'BottleRound', 'ServingPlan', 'Recipe', 'Buffet']}
          />
          <Table
            title="Measured and theoretical usage"
            cols={[
              'Reference',
              'Date',
              'Item',
              'Department',
              'Status',
              'Measured difference',
              'Breakdown',
            ]}
            rows={s.records
              .filter((x) => ['UsageShift', 'BottleRound', 'BinRound'].includes(x.kind))
              .map((x) => [
                x.ref,
                x.date,
                x.product,
                x.location,
                x.state,
                x.details.gap ?? '—',
                x.details.report || 'Awaiting count',
              ])}
          />
          <Table
            title="Department use · last 30 days"
            cols={['Product', 'Department', 'Usage', 'Waste', 'Count variance']}
            rows={items
              .filter((i) => i.units || i.waste || i.variance)
              .map((i) => [name(i.item), i.location, i.units, i.waste, i.variance])}
          />
        </>
      )}
      {view === 'Count floor' && (
        <>
          <Tasks actions={actions} keys={['Stocktake', 'CountZone', 'BinRound', 'Count']} />
          <Table
            title="Shelf sessions"
            cols={['Session', 'Counted', 'Assigned']}
            rows={d.binProgress.map((b) => [b.document, b.done, b.total])}
          />
          <div className="tc-floor">
            {items.map((i) => (
              <section key={i.source + '-' + i.item}>
                <strong>{name(i.item)}</strong>
                <p>{i.location}</p>
                {available('Count') && (
                  <button
                    onClick={() => actions.launch('Count', { source: i.source, item: i.item })}
                  >
                    <ClipboardCheck size={16} />
                    Schedule count
                  </button>
                )}
              </section>
            ))}
          </div>
        </>
      )}
      {view === 'Setup' && (
        <>
          <Tasks
            actions={actions}
            keys={[
              'Location',
              'Delegate',
              'VendorImport',
              'Intake',
              'Classify',
              'CostSheet',
              'Recipe',
              'Opening',
              'Rule',
              'Certificate',
              'RouteStock',
            ]}
          />
          <Table
            title="Opening readiness"
            cols={['Location', 'Ready', 'Tracked', 'Shared', 'To complete']}
            rows={(s.activation || []).map((x) => [
              x.name,
              x.ready,
              x.total,
              x.shared,
              x.gaps.join(', ') || '—',
            ])}
          />
          <Table
            title="Product coverage"
            cols={['Product', 'Tracked', 'Code linked', 'Cost', 'Opening locations']}
            rows={s.products
              .filter((p) => p.active !== false)
              .map((p) => [
                name(p.id),
                p.tracked ? 'Yes' : 'No',
                p.coded ? 'Yes' : 'No',
                p.costMinor == null ? 'Check' : (p.costMinor / 100).toFixed(2),
                p.opened?.length || 0,
              ])}
          />
        </>
      )}
    </div>
  );
}
