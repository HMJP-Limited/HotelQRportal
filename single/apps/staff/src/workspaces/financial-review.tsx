import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FileDown, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { downloadStock } from '../features/store-board.js';
import type { Section } from '../features/a4-report.js';
import './rollout.css';
import './financial-review.css';

type Line = { account: string; value: string };
type Review = {
  hotel: { name: string; currency: string; today: string; zone: string };
  version: string;
  entries: number;
  status: string;
  from: string;
  through: string;
  previous: string;
  canReview: boolean;
  canSubmit: boolean;
  blockers: [string, number][];
  history: { at: string; action: string; name: string; note: string }[];
  billing: {
    orders: number;
    sales: string;
    pending: string;
    open: number;
    vat: string;
    due: string;
    exceptions: { number: string; status: string; due: string; issues: string[] }[];
  };
  merged: {
    id: string;
    reference: string;
    source: string;
    orders: string;
    total: number;
    available: boolean;
  }[];
  bank: {
    captures: number;
    net: string;
    outstanding: string;
    unmatched: number;
    exceptions: { number: string; reference: string; method: string; balance: string }[];
  };
  book: {
    trial: {
      account: string;
      category: string;
      period: string;
      prior: string;
      debit: string;
      credit: string;
      opening: string;
      closing: string;
      position: string;
    }[];
    income: string;
    cost: string;
    gross: string;
    expense: string;
    result: string;
    previous: string;
    debit: string;
    credit: string;
    assets: string;
    liabilities: string;
    retained: string;
    equity: string;
    netEquity: string;
    variance: string;
    openingCash: string;
    closingCash: string;
    flow: string;
    flows: Line[];
    receivables: Line[];
  };
};
type Decision = 'submit' | 'approve' | 'return';
const amount = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const minor = (n: string) => amount((Number(n) / 100).toFixed(2));
const tabs = [
  'Reconciliation',
  'Profit and loss',
  'Balance sheet',
  'Cash flow',
  'Trial balance',
  'Management review',
];
function sections(r: Review): Section[][] {
  const { book: b, billing: o, bank } = r;
  const total = (title: string, rows: string[][]): Section => ({
    title,
    headers: ['Description', r.hotel.currency],
    widths: [3, 1],
    rows,
  });
  const receivable = b.trial.find((t) => t.account === 'Guest receivables');
  const pp = new Date(r.from + 'T00:00:00Z');
  pp.setUTCDate(pp.getUTCDate() - 1);
  const pnl = (category: string) =>
    b.trial
      .filter((t) => t.category === category)
      .map((t) => [t.account, amount(t.period), amount(t.prior)]);
  const bs = (category: string) =>
    b.trial.filter((t) => t.category === category).map((t) => [t.account, amount(t.position)]);
  return [
    [
      total('Customer orders placed in the period', [
        ['Adjusted bills including VAT · ' + o.orders, minor(o.sales)],
        ['VAT included', minor(o.vat)],
        ['Awaiting fulfilment · ' + o.open, minor(o.pending)],
        ['Still due on these bills today', minor(o.due)],
      ]),
      total('Guest receivables · posted movements', [
        ['Opening balance', amount(receivable?.opening ?? '0.00')],
        ...b.receivables.map((l) => [l.account, amount(l.value)]),
        ['Closing balance', amount(receivable?.closing ?? '0.00')],
      ]),
      total('Electronic payments captured in the period', [
        ['Allocations after refunds · ' + bank.captures, minor(bank.net)],
        ['Absolute unmatched value · ' + bank.unmatched, minor(bank.outstanding)],
      ]),
      {
        title: 'Merged receipts · included in allocations',
        headers: ['Reference', 'Orders', 'Total', 'Bank review'],
        widths: [2, 4, 2, 2],
        rows: r.merged.map((g) => [
          g.reference,
          g.orders,
          minor(String(g.total)),
          g.available ? 'Open' : 'Matched or adjusted',
        ]),
      },
      {
        title: 'Orders for review',
        headers: ['Order', 'Status', 'Due', 'Checks'],
        widths: [3, 2, 2, 3],
        rows: o.exceptions.map((x) => [
          x.number,
          x.status,
          minor(x.due),
          x.issues.join(', ') || '—',
        ]),
      },
      {
        title: 'Settlement exceptions',
        headers: ['Order', 'Reference', 'Method', 'Unmatched'],
        widths: [3, 3, 2, 2],
        rows: bank.exceptions.map((x) => [
          x.number,
          x.reference,
          x.method.replace('manual_', ''),
          minor(x.balance),
        ]),
      },
    ],
    [
      {
        title: 'Income and expenses',
        headers: ['Account', 'Period', 'Prior period'],
        widths: [3, 2, 2],
        rows: [
          ...pnl('Income'),
          ['Total income', amount(b.income), ''],
          ['Less cost of sales', amount(b.cost), ''],
          ['Gross result', amount(b.gross), ''],
          ...pnl('Expense').filter(([a]) => a !== 'Cost of sales'),
          ['Total expenses including cost of sales', amount(b.expense), ''],
          ['Net result', amount(b.result), amount(b.previous)],
        ],
      },
      {
        title: 'Comparison dates',
        headers: ['Period', 'From', 'Through'],
        widths: [2, 2, 2],
        rows: [
          ['Current', r.from, r.through],
          ['Prior', r.previous, pp.toISOString().slice(0, 10)],
        ],
      },
    ],
    [
      total('Assets', [...bs('Asset'), ['Total assets', amount(b.assets)]]),
      total('Liabilities', [...bs('Liability'), ['Total liabilities', amount(b.liabilities)]]),
      total('Equity and earnings', [
        ...bs('Equity'),
        ['Prior earnings', amount(b.retained)],
        ['Current result', amount(b.result)],
        ['Total equity', amount(b.netEquity)],
        ['Assets less liabilities and equity', amount(b.variance)],
      ]),
    ],
    [
      total('Cash, bank and petty cash · by counterparty account', [
        ['Opening funds', amount(b.openingCash)],
        ...b.flows.map((l) => [l.account, amount(l.value)]),
        ['Net movement', amount(b.flow)],
        ['Closing funds', amount(b.closingCash)],
      ]),
    ],
    [
      {
        title: 'Trial balance · credits shown as negative in balances',
        headers: ['Account', 'Class', 'Opening', 'Debit', 'Credit', 'Closing'],
        widths: [2, 1.3, 1.4, 1.4, 1.4, 1.4],
        rows: [
          ...b.trial.map((t) => [
            t.account,
            t.category,
            amount(t.opening),
            amount(t.debit),
            amount(t.credit),
            amount(t.closing),
          ]),
          ['Period totals', '', '', amount(b.debit), amount(b.credit), ''],
        ],
      },
    ],
    [
      {
        title: 'Approval checks',
        headers: ['Outstanding control', 'Count'],
        widths: [4, 1],
        rows: r.blockers.length ? r.blockers : [['All checks clear', 0]],
      },
      {
        title: 'Review history',
        headers: ['Date', 'Reviewer', 'Action', 'Evidence or reason'],
        widths: [2, 2, 1.5, 3],
        rows: r.history.map((h) => [
          new Date(h.at).toLocaleString('en-GB', { timeZone: r.hotel.zone }),
          h.name,
          h.action,
          h.note,
        ]),
      },
    ],
  ];
}
function ReviewTable({ t }: { t: Section }) {
  const [page, turn] = useState(0);
  const [query, search] = useState('');
  const rows = t.rows.filter((row) =>
    row.join(' ').toLowerCase().includes(query.toLowerCase().trim()),
  );
  const last = Math.max(0, Math.ceil(rows.length / 50) - 1),
    index = Math.min(last, page);
  return (
    <>
      {t.rows.length > 10 && (
        <div className="run-row">
          <input
            aria-label={'Filter ' + t.title}
            type="search"
            value={query}
            placeholder="Find in this table"
            onChange={(e) => {
              search(e.target.value);
              turn(0);
            }}
          />
          <button disabled={!index} onClick={() => turn(index - 1)}>
            Previous
          </button>
          {rows.length} rows · {index + 1} / {last + 1}
          <button disabled={index >= last} onClick={() => turn(index + 1)}>
            Next
          </button>
        </div>
      )}
      <div className="run-table">
        <table>
          <thead>
            <tr>
              {t.headers.map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(index * 50, index * 50 + 50).map((row, i) => (
              <tr key={i}>
                {row.map((x, j) => (
                  <td key={j}>{x}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
export function FinancialReview({
  week,
  p,
  user,
  match,
}: {
  p: string;
  week?: string;
  user: string;
  match?: (init: Record<string, string>) => void;
}) {
  const pair = week?.match(/^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/);
  const [range, setRange] = useState(pair ? '?from=' + pair[1] + '&through=' + pair[2] : ''),
    [tab, choose] = useState(0),
    [message, tell] = useState(''),
    [note, edit] = useState('');
  const path = '/api/v1/staff/hotel-controls/' + p + '/statements';
  const q = useQuery({
    queryKey: ['statements', p, user, range],
    queryFn: () => api<Review>(path + range),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: (data: {
      action: Decision;
      from: string;
      through: string;
      version: string;
      note: string;
    }) => api(path, { method: 'POST', body: JSON.stringify(data) }),
    networkMode: 'always',
    retry: false,
    onSuccess: async () => {
      edit('');
      await q.refetch();
      tell('Decision recorded. Review history updated.');
    },
    onError: async (e) => {
      tell(e.message);
      edit('');
      await q.refetch();
    },
  });
  const r = q.data;
  if (!r || q.isError)
    return (
      <main className="run">
        <p>{q.isError ? q.error.message : 'Reconciling the hotel ledger…'}</p>
        <button
          onClick={() => {
            setRange('');
            void q.refetch();
          }}
        >
          Reload current month
        </button>
      </main>
    );
  const { hotel: h, book: b, bank, billing } = r,
    tables = sections(r),
    busy = q.isFetching || save.isPending;
  const title = r.status === 'Approved' ? 'Approved' : 'Provisional · ' + r.status;
  const name = 'statements-' + r.from + '-' + r.through,
    description = [
      r.from + ' – ' + r.through,
      h.currency,
      title,
      r.blockers.length + ' unresolved controls',
    ].join('  ·  ');
  const submit = (action: Decision) => {
    tell('');
    save.mutate({
      action,
      from: r.from,
      through: r.through,
      version: r.version,
      note: note.trim(),
    });
  };
  const pdf = async () => {
    try {
      const { saveA4 } = await import('../features/a4-report.js');
      tell(
        (await saveA4({
          hotel: h.name,
          title: 'Financial statements',
          description,
          zone: h.zone,
          name,
          sections: tables.flat(),
        })) || 'PDF prepared.',
      );
    } catch {
      tell('Unable to save PDF. Check your connection and try again.');
    }
  };
  return (
    <main className="run financial-review">
      <div className="run-row">
        <div>
          <h1>Financial statements</h1>
          <span>
            {h.name} · {h.currency} · {h.zone}
          </span>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            edit('');
            void q.refetch();
          }}
        >
          <RefreshCw size={16} /> Refresh
        </button>
        <button onClick={() => void pdf()}>
          <FileDown size={16} /> PDF
        </button>
        <button
          onClick={() =>
            downloadStock(
              [
                [h.name, description],
                ...tables
                  .flat()
                  .flatMap((t) => [
                    [t.title],
                    t.headers,
                    ...t.rows.map((row) => row.map((x) => String(x ?? ''))),
                    [],
                  ]),
              ],
              name,
              true,
            )
          }
        >
          Excel
        </button>
      </div>
      <form
        key={range}
        className="run-row"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          edit('');
          tell('');
          setRange('?from=' + d.get('from') + '&through=' + d.get('through'));
        }}
      >
        <label>
          From
          <input
            name="from"
            type="date"
            required
            min="2000-01-01"
            max={h.today}
            defaultValue={r.from}
          />
        </label>
        <label>
          Through
          <input name="through" type="date" required max={h.today} defaultValue={r.through} />
        </label>
        <button disabled={busy}>Apply dates</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setRange('');
            edit('');
            tell('');
          }}
        >
          This month
        </button>
      </form>
      <div className="run-status">
        <strong>
          {title} · {r.from} – {r.through}
        </strong>
        <span>
          {r.entries} entries · {r.blockers.length} unresolved controls
        </span>
      </div>
      <div className="books-metrics">
        {[
          ['Adjusted orders', minor(billing.sales)],
          ['Due now', minor(billing.due)],
          ['Unmatched', minor(bank.outstanding)],
          ['Ledger result', amount(b.result)],
        ].map(([label, value]) => (
          <div key={label}>
            {label}
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {r.blockers.some(([v]) => /cost|opening/i.test(v)) && (
        <p className="books-warning">
          Opening balances or costs are incomplete. The ledger result may overstate profit. Review
          the outstanding controls before relying on it.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <div className="run-row">
        {tabs.map((t, i) => (
          <button key={t} aria-pressed={i === tab} onClick={() => choose(i)}>
            {t}
          </button>
        ))}
      </div>
      <p>
        {
          [
            'Bills follow the order date. Sales post on fulfilment. Earlier payments reduce receivables and can make them negative. Each merged payment is counted through its allocations only.',
            'Income excludes VAT, tips and service liabilities. The comparison uses the same number of preceding calendar days.',
            'Closing balances include earnings from earlier periods. A zero difference alone does not establish readiness.',
            'Positive values are inflows. Transfers between cash accounts cancel out. Card and transfer receipts remain in clearing until posted to the bank.',
            'The trial balance includes all classified and unclassified accounts. Totals are calculated before display rounding.',
            'Accounts prepares the statements. A different manager reviews them with identity verification. Approval applies to these figures only and does not close the period.',
          ][tab]
        }
      </p>
      {tab === 0 && match && r.merged.some((g) => g.available) && (
        <section>
          <h2>Match one bank credit</h2>
          <p>
            Open a merged receipt to review its allocations. Enter the bank reference, fees and
            actual deposit before submitting for approval.
          </p>
          <div className="run-row">
            {r.merged
              .filter((g) => g.available)
              .map((g) => (
                <button
                  key={g.id}
                  disabled={busy}
                  onClick={() =>
                    match({
                      source: g.source,
                      allocation: 'MERGED/' + g.id,
                      fees: '0.00',
                      net: (g.total / 100).toFixed(2),
                      note: 'Merged receipt ' + g.reference,
                    })
                  }
                >
                  {g.reference} · {minor(String(g.total))}
                </button>
              ))}
          </div>
        </section>
      )}
      {tables[tab]?.map((t) => (
        <section key={t.title}>
          <h2>{t.title}</h2>
          {!t.rows.length ? (
            <p>No entries.</p>
          ) : (
            <ReviewTable t={t} key={r.from + r.through + t.title} />
          )}
        </section>
      ))}
      {tab === 5 && (r.canSubmit || r.canReview) && (
        <section>
          <h2>
            <ShieldCheck size={18} /> {r.canSubmit ? 'Prepare for review' : 'Independent review'}
          </h2>
          <label>
            Evidence reference or return reason
            <input
              value={note}
              disabled={busy}
              minLength={5}
              maxLength={300}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <div className="run-row">
            {r.canSubmit ? (
              <button
                className="run-cta"
                disabled={busy || note.trim().length < 5}
                onClick={() => submit('submit')}
              >
                Submit for review
              </button>
            ) : (
              <>
                <button disabled={busy || note.trim().length < 5} onClick={() => submit('return')}>
                  Return to Accounts
                </button>
                <button
                  className="run-cta"
                  disabled={busy || !!r.blockers.length || note.trim().length < 5}
                  onClick={() => submit('approve')}
                >
                  Approve statements
                </button>
              </>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
