import { billFilters, billFilter, BankImport } from './reconciliation.js';
import { OperationsAnalysis, analysis } from './operations-analysis.js';
import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { caseState, suggestCredit, type CloseReview, type CloseItem } from '@hotelqr/contracts';
import { api } from '../lib/api.js';
import { downloadStock } from '../features/store-board.js';
import { CalendarCheck, FileDown, RefreshCw } from 'lucide-react';
import './rollout.css';
import './daily-review.css';
import type { Section } from '../features/a4-report.js';
type Props = {
  p: string;
  user: string;
  match?: (v: Record<string, string>) => void;
  go?: (id: string) => void;
};
const categories = [
  'Orders',
  'Collections',
  'Credited sales',
  'Cash movements',
  'Sales journal',
  'Till controls',
  'Combined receipts',
  'Closing calendar',
  'Executive orders',
  'Adjustments',
  'Expenses',
  'Stock readiness',
  'Shift deductions',
  'Stock losses',
  'Breakfast',
  'Service queue',
  'Dispatch alerts',
];
export function DailyLink({ p, user }: Props) {
  const [open, toggle] = useState(false);
  const q = useQuery({
    queryKey: ['daily-access', p, user],
    queryFn: () => api<{ visible: boolean }>('/api/v1/staff/hotel-controls/' + p + '/daily/access'),
  });
  if (!q.data?.visible) return null;
  return (
    <>
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        <CalendarCheck size={17} />{' '}
        {open ? 'Hide daily review' : 'Daily operations & reconciliation'}
      </button>
      {open && <DailyReview p={p} user={user} key={p + user} />}
    </>
  );
}
const sum = (a: CloseItem[], key: 'value' | 'due' = 'value') => a.reduce((n, r) => n + r[key], 0);
export function DailyReview({ p, user, match, go }: Props) {
  const [range, setRange] = useState(''),
    [category, pick] = useState('Orders'),
    [outlet, site] = useState(''),
    [search, find] = useState(''),
    [status, filter] = useState(''),
    [page, turn] = useState(0),
    [selected, focus] = useState(''),
    [msg, say] = useState(''),
    [batch, select] = useState<string[]>([]),
    [only, setOnly] = useState('');
  const path = '/api/v1/staff/hotel-controls/' + p + '/daily';
  const q = useQuery({
    queryKey: ['daily-review', p, user, range],
    queryFn: () => api<CloseReview>(path + range),
    refetchInterval: (q) =>
      (category === 'Service queue' || category === 'Paid orders awaiting completion') &&
      !selected &&
      q.state.data?.through === q.state.data?.hotel.today
        ? 60000
        : false,
  });
  const mutation = useMutation({
    mutationFn: (body: object) => api(path, { method: 'POST', body: JSON.stringify(body) }),
    onError: (e) => say(e.message),
    onSuccess: async () => {
      say('Decision recorded. Financial balances are calculated from the source records.');
      focus('');
      await q.refetch();
    },
  });
  const r = q.data;
  if (!r || q.isError)
    return (
      <div role="status">
        <button onClick={() => setRange('')}>Last 7 completed days</button>
        {q.isError ? (
          <>
            <p>{String(q.error)}</p>
            <button onClick={() => void q.refetch()}>Try again</button>
          </>
        ) : (
          'Checking daily records…'
        )}
      </div>
    );
  const { hotel: h, items, cases, rights } = r,
    allowed = rights.accounts || rights.manage,
    busy = q.isFetching || mutation.isPending;
  const currency = new Intl.NumberFormat('en-NG', { style: 'currency', currency: h.currency });
  const cash = (n: number) => currency.format(n / 100);
  const group = items.filter((i) => !outlet || i.outlet === outlet);
  const list = (name: string) => group.filter((i) => i.category === name);
  const byKey = new Map(cases.map((c) => [c.id, c]));
  const state = (i: CloseItem) => caseState(i, byKey.get(i.id), h.today);
  const insights = analysis(group, cash, r, !outlet);
  const service = list('Service queue');
  const assignments = group.filter((i) => byKey.has(i.id));
  const escalated = group.filter(
    (i) =>
      ['Reopened', 'Overdue'].includes(state(i)) ||
      (i.overdue &&
        state(i) === 'Unassigned' &&
        ['Service queue', 'Dispatch alerts'].includes(i.category)),
  );
  const alerts = list('Dispatch alerts');
  const awaiting = list('Orders')
    .filter((i) => i.pending && i.due === 0 && i.value > 0)
    .sort((a, b) => (b.ageMinutes ?? 0) - (a.ageMinutes ?? 0));
  const current =
      category === 'Paid orders awaiting completion'
        ? awaiting
        : category === 'Money received'
          ? group.filter((i) => ['Collections', 'Cash movements'].includes(i.category))
          : category === 'Needs attention'
            ? escalated
            : list(category),
    orders = list('Orders'),
    payments = list('Collections'),
    collected = sum(payments) + sum(list('Cash movements')),
    pending = orders.filter((x) => x.pending),
    unmatched = payments.filter((i) => i.status !== 'Matched');
  const shown = current.filter(
    (i) =>
      (!status ||
        billFilter(i, status) ||
        (status === 'Stock exceptions' && i.action === 'StockReview') ||
        (status === 'Uncosted' &&
          i.category === 'Shift deductions' &&
          i.info.includes('Missing unit cost')) ||
        (status === 'All balances' && i.due > 0) ||
        (status === 'Pending service' && i.pending) ||
        (status === 'Past service target' && i.overdue) ||
        (status === 'Verify service' && i.action === 'Service') ||
        (status === 'Service holds' && i.pending && !i.action) ||
        (status === 'Bank exceptions' && i.status !== 'Matched') ||
        i.status === status ||
        i.info.split(' · ')[0] === status) &&
      (!only || state(i) === only) &&
      [i.reference, i.status, i.at, i.outlet, i.info, byKey.get(i.id)?.note]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  );
  const last = Math.max(0, Math.ceil(shown.length / 40) - 1),
    index = Math.min(last, page);
  const row = shown.find((i) => i.id === selected),
    c = row && byKey.get(row.id);
  const navigate = (name: string, st = '') => {
    pick(name);
    turn(0);
    focus('');
    find('');
    filter(st);
    setOnly('');
    say('');
    select([]);
  };
  const folder = 'Daily review ' + r.from + ' to ' + r.through;
  const desc = [h.name, h.zone, outlet || 'All outlets', r.from + ' – ' + r.through].join(' · ');
  const summary = [
    ['Order value after adjustments', cash(sum(orders))],
    ['Collections, net of refunds', cash(collected)],
    ['Adjusted VAT', cash(insights.vat)],
    ['Reopened or overdue', String(escalated.length)],
    ['Combined receipts', 'Reference only. Already allocated to individual checks.'],
    ['Customer balance', cash(sum(orders, 'due'))],
    ['Covered but service pending', String(pending.filter((i) => !i.due).length)],
    ['Unmatched allocations', String(unmatched.length)],
    ['Absolute unmatched amount', cash(unmatched.reduce((a, i) => a + Math.abs(i.due), 0))],
  ];
  const section = (title: string, rows: CloseItem[]): Section => ({
    title: title + ' · ' + rows.length,
    headers: ['Local date', 'Outlet / record', 'Status / detail', 'Value', 'Due or gap'],
    widths: [2, 3, 5, 2, 2],
    rows: rows.map((i) => [
      i.at,
      i.outlet + ' · ' + i.reference,
      [
        i.status,
        i.info,
        i.category === 'Orders'
          ? [
              'VAT ' + cash(i.vat ?? 0),
              'Journal ' + cash(i.ledger ?? 0),
              'Posted VAT ' + cash(i.ledgerVat ?? 0),
            ].join(' · ')
          : '',
        i.serviceHold,
        i.pending ? i.ageMinutes + ' min' : '',
        byKey.has(i.id) ? state(i) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      cash(i.value),
      cash(i.due),
    ]),
  });
  async function report(pdf: boolean, full: boolean) {
    try {
      const sections: Section[] = full
        ? [
            {
              title: 'Control totals',
              headers: ['Measure', 'Result'],
              widths: [5, 2],
              rows: summary,
            },
            ...insights.sections,
            {
              title: 'Follow-up register',
              headers: ['Record', 'Owner', 'Deadline', 'State', 'Latest note'],
              widths: [2, 2, 2, 2, 4],
              rows: assignments.map((i) => {
                const c = byKey.get(i.id)!;
                return [
                  i.reference,
                  r!.people.find((x) => x.id === c.owner)?.name ?? c.owner,
                  c.due,
                  state(i),
                  c.note,
                ];
              }),
            },
            ...categories.map((k) => section(k, list(k))),
          ]
        : [section(category, shown)];
      if (pdf) {
        const { saveA4 } = await import('../features/a4-report.js');
        await saveA4({
          hotel: h.name,
          title: 'Daily operations',
          description: desc,
          zone: h.zone,
          sections,
          name: folder,
        });
      } else
        downloadStock(
          [
            [desc],
            ...sections.flatMap((s) => [
              [s.title],
              s.headers,
              ...s.rows.map((a) => a.map((x) => String(x ?? ''))),
              [],
            ]),
          ],
          folder,
          true,
        );
    } catch (e) {
      say(String(e));
    }
  }
  const checks = payments.filter((i) => batch.includes(i.id));
  const dueDate = (v: string) => (v < h.today ? h.today : v);
  return (
    <div className="run daily" aria-label="Daily operations">
      <div className="run-row">
        <div>
          <h1>Daily operations</h1>
          <small>{desc}</small>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            select([]);
            void q.refetch();
          }}
        >
          <RefreshCw size={15} /> Refresh
        </button>
        {rights.export && (
          <>
            <button onClick={() => void report(true, true)}>
              <FileDown size={15} /> Management PDF
            </button>
            <button onClick={() => void report(false, true)}>Excel</button>
          </>
        )}
      </div>
      <form
        className="run-row"
        key={r.from + r.through}
        onSubmit={(e) => {
          e.preventDefault();
          const v = new FormData(e.currentTarget);
          navigate(category);
          setRange('?from=' + v.get('start') + '&through=' + v.get('end'));
        }}
      >
        <label>
          From
          <input type="date" required max={h.today} name="start" defaultValue={r.from} />
        </label>
        <label>
          Through
          <input required type="date" name="end" max={h.today} defaultValue={r.through} />
        </label>
        <button disabled={busy}>Apply dates</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            navigate('Service queue');
            setRange('?from=' + h.today + '&through=' + h.today);
          }}
        >
          Today’s service queue
        </button>
        <select
          aria-label="Review outlet"
          value={outlet}
          onChange={(e) => {
            site(e.target.value);
            navigate(category);
          }}
        >
          <option value="">All outlets</option>
          {[...new Set(items.map((i) => i.outlet))].sort().map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <small>Up to 31 days · {h.zone}</small>
      </form>
      <div className="daily-cards">
        {(
          [
            ['Order value', cash(sum(orders)), 'Orders', ''],
            ['Balance due', cash(sum(orders, 'due')), 'Orders', 'All balances'],
            ['Awaiting service', pending.length, 'Orders', 'Pending service'],
            ['Net collections', cash(collected), 'Collections', ''],
            ['Bank exceptions', unmatched.length, 'Collections', 'Bank exceptions'],
            [
              'Missing days',
              list('Closing calendar').filter((i) => i.status === 'Missing').length,
              'Closing calendar',
              'Missing',
            ],
          ] as const
        ).map(([label, value, tab, key]) => (
          <button key={label} onClick={() => navigate(tab, key)}>
            <span>{label}</span>
            <strong>{value}</strong>
          </button>
        ))}
      </div>
      <p>
        Order value follows placement. Collections follow capture. Unmatched allocations need bank
        evidence. They do not establish a cash shortage.
      </p>
      {alerts.length > 0 && (
        <section className="run-row" aria-label="Report and notification health">
          <button onClick={() => navigate('Dispatch alerts')}>
            Report and notification alerts · {alerts.length}
          </button>
          <strong>{alerts.filter((i) => state(i) === 'Unassigned').length} unassigned</strong>
          <small>
            Acknowledging takes responsibility for follow-up. It never resends a message.
          </small>
        </section>
      )}
      {service.length > 0 && (
        <section className="run-row" aria-label="Service follow-up">
          <button onClick={() => navigate('Service queue')}>
            Open service tasks · {service.length}
          </button>
          <button onClick={() => navigate('Service queue', 'Past service target')}>
            Escalate · {service.filter((i) => i.overdue).length}
          </button>
          <small>
            Stations have 5 minutes to acknowledge. Failed prints and station issues need immediate
            attention.
          </small>
        </section>
      )}
      {awaiting.length > 0 && (
        <section className="run-row" aria-label="Paid orders">
          <button onClick={() => navigate('Paid orders awaiting completion')}>
            Paid orders awaiting completion · {awaiting.length}
          </button>
          <strong>{cash(sum(awaiting))} covered</strong>
          <span>
            Awaiting posting · {cash(awaiting.reduce((t, i) => t + i.value - (i.ledger ?? 0), 0))} ·
            VAT {cash(awaiting.reduce((t, i) => t + (i.vat ?? 0) - (i.ledgerVat ?? 0), 0))}
          </span>
          <small>
            Balanced shifts close eligible paid bills automatically. Review holds, unassigned bills
            and exceptions. Do not collect again.
          </small>
        </section>
      )}
      {pending.length > 0 && (
        <section aria-label="Fulfilment exceptions" className="run-row">
          <strong>Service target · {r.serviceMinutes ?? 60} min</strong>
          {(['Past service target', 'Verify service', 'Service holds'] as const).map((label, k) => (
            <button key={label} onClick={() => navigate('Orders', label)}>
              {label} ·{' '}
              {pending.filter((i) => (k === 0 ? i.overdue : k === 1 ? i.action : !i.action)).length}
            </button>
          ))}
          <small>
            Oldest pending · {pending.reduce((n, i) => Math.max(n, i.ageMinutes ?? 0), 0)} min.
            Check service evidence before completion.
          </small>
        </section>
      )}
      {escalated.length > 0 && (
        <button type="button" onClick={() => navigate('Needs attention')}>
          Review overdue or reopened cases · {escalated.length}
        </button>
      )}
      <div className="run-row">
        <strong>Reconcile</strong>
        <button onClick={() => navigate('Orders', 'Journal differences')}>
          Bill and journal differences ·{' '}
          {orders.filter((i) => billFilter(i, 'Journal differences')).length}
        </button>
        <button onClick={() => navigate('Sales journal', 'Outside placements')}>
          Other placement dates ·{' '}
          {list('Sales journal').filter((i) => i.status === 'Outside placements').length}
        </button>
        <button onClick={() => navigate('Shift deductions', 'Stock exceptions')}>
          Stock discrepancies ·{' '}
          {list('Shift deductions').filter((r) => r.action === 'StockReview').length}
        </button>
        <button onClick={() => navigate('Till controls')}>
          Tills to check · {list('Till controls').filter((i) => i.status !== 'Balanced').length}
        </button>
        <button onClick={() => navigate('Closing calendar')}>Closing calendar</button>
      </div>
      <p>
        Figures are provisional. The journal follows service and adjustment dates. Posted VAT can
        differ from adjusted bill VAT. Check timing and tax allocations before sign-off.
      </p>
      <OperationsAnalysis
        data={insights}
        cash={cash}
        drill={(day, tab) => {
          navigate(tab);
          find(day);
          document.getElementById('daily-table')?.scrollIntoView({ block: 'start' });
        }}
      />
      {go && (
        <div className="run-row">
          {[
            ['financial-statements', 'Statements'],
            ['inventory-onboarding', 'Stock readiness'],
            ['certification', 'Opening certification'],
          ].map(([id, label]) => (
            <button key={id} onClick={() => go(id!)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {rights.owner && (
        <details>
          <summary>Closing and service policy</summary>
          <form
            className="run-row"
            onSubmit={(e) => {
              e.preventDefault();
              const v = new FormData(e.currentTarget);
              mutation.mutate({
                decision: 'Policy',
                id: 'policy',
                owner: user,
                revision: r.policyRevision,
                version: '',
                from: r.from,
                through: r.through,
                due: h.today,
                note: v.get('reason'),
                cutoff: Number(v.get('hour')),
                quick: v.has('quick'),
                priorService: v.has('priorService'),
                serviceMinutes: Number(v.get('minutes')),
              });
            }}
          >
            <label>
              Review by hour next day (0–23)
              <input type="number" name="hour" required min={0} max={23} defaultValue={r.cutoff} />
            </label>
            <label>
              Service target (minutes)
              <input
                name="minutes"
                type="number"
                min={5}
                max={1440}
                defaultValue={r.serviceMinutes ?? 60}
                required
              />
            </label>
            <label>
              <input name="priorService" type="checkbox" defaultChecked={r.priorService ?? true} />{' '}
              Allow verified prior-day service
            </label>
            <label>
              <input name="quick" type="checkbox" defaultChecked={r.quick} /> Allow same-day
              verified bar pickup
            </label>
            <input
              aria-label="Reason for policy"
              required
              minLength={6}
              maxLength={400}
              name="reason"
              placeholder="Reason"
            />
            <button disabled={busy}>Save policy</button>
          </form>
        </details>
      )}
      <section id="daily-table" style={{ scrollMarginTop: 135 }}>
        <div className="run-row">
          {[
            ...categories,
            'Paid orders awaiting completion',
            'Money received',
            'Needs attention',
          ].map((k) => (
            <button key={k} aria-pressed={category === k} onClick={() => navigate(k)}>
              {k} ·{' '}
              {k === 'Paid orders awaiting completion'
                ? awaiting.length
                : k === 'Needs attention'
                  ? escalated.length
                  : k === 'Money received'
                    ? payments.length + list('Cash movements').length
                    : list(k).length}
            </button>
          ))}
        </div>
        <div className="run-row">
          <input
            type="search"
            placeholder="Find record, staff or method"
            aria-label="Find record"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              turn(0);
            }}
          />
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              turn(0);
            }}
          >
            <option value="">Every status</option>
            {category === 'Service queue' && <option>Past service target</option>}
            {category === 'Orders' && (
              <>
                <option>All balances</option>
                {billFilters.map((x) => (
                  <option key={x}>{x}</option>
                ))}
                <option>Pending service</option>
                <option>Past service target</option>
                <option>Verify service</option>
                <option>Service holds</option>
              </>
            )}
            {category === 'Shift deductions' && (
              <>
                <option>Stock exceptions</option>
                <option>Uncosted</option>
              </>
            )}
            {category === 'Collections' && <option>Bank exceptions</option>}
            {[
              ...new Set(
                current.flatMap((i) => [
                  i.status,
                  ...(category === 'Orders' ? [i.info.split(' · ')[0]!] : []),
                ]),
              ),
            ]
              .sort()
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
          <select
            aria-label="Follow-up"
            value={only}
            onChange={(e) => {
              setOnly(e.target.value);
              turn(0);
            }}
          >
            <option value="">All follow-ups</option>
            {[...new Set(current.map(state))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          {rights.export && (
            <>
              <button onClick={() => void report(true, false)}>Filtered PDF</button>
              <button onClick={() => void report(false, false)}>Filtered Excel</button>
            </>
          )}
        </div>
        {category === 'Collections' && match && rights.accounts && (
          <details>
            <summary>
              Import statement or match deposit · {checks.length} selected ·{' '}
              {cash(sum(checks, 'due'))}
            </summary>
            <BankImport
              key={p + r.from + r.through + outlet}
              payments={payments}
              match={match}
              currency={h.currency}
            />
            <form
              className="run-row"
              onSubmit={(e) => {
                e.preventDefault();
                const v = new FormData(e.currentTarget);
                const candidate = suggestCredit(
                  payments,
                  String(v.get('ref')),
                  Math.round(100 * Number(v.get('sum'))),
                );
                if (!candidate || candidate.due <= 0 || candidate.status === 'Refund review') {
                  say('No unique outstanding match. Check the original receipt.');
                  return;
                }
                select([...new Set([...batch, candidate.id])]);
                say('Proposed ' + candidate.reference + ' for review. No deposit posted.');
              }}
            >
              <input required name="ref" placeholder="Order or payment reference" />
              <input required name="sum" type="number" min="0.01" step=".01" placeholder="Amount" />
              <button>Suggest match</button>
            </form>
            <p>
              Review the allocations against one bank credit. Use the batch editor for actual fees,
              partial amounts and the statement reference. A separate reviewer must approve.
            </p>
            {checks.map((i) => (
              <button key={i.id} onClick={() => select(batch.filter((x) => x !== i.id))}>
                {i.reference} · {cash(i.due)} ×
              </button>
            ))}
            <button
              className="run-cta"
              disabled={
                !checks.length ||
                new Set(checks.map((i) => i.source)).size !== 1 ||
                checks.length > 200 ||
                checks.some((i) => i.due <= 0 || i.status === 'Refund review')
              }
              onClick={() =>
                match({
                  source: checks[0]!.source!,
                  allocation: checks
                    .map((i) => i.payment + ',' + (i.due / 100).toFixed(2))
                    .join('\n'),
                  fees: '0.00',
                  net: (sum(checks, 'due') / 100).toFixed(2),
                  note: 'Daily reconciliation ' + r.through,
                })
              }
            >
              Review single-outlet deposit
            </button>
          </details>
        )}
        {category === 'Service queue' && (
          <p>
            Open a record to assign follow-up. Complete the task in the original station, breakfast
            or delivery workflow. The queue follows order placement and breakfast service dates.
            Today’s queue refreshes every minute while no record is selected.
          </p>
        )}
        {category === 'Shift deductions' && (
          <p>
            Values use current unit costs for deducted quantities. A dash can mean a missing cost.
            Confirm the supplying outlet, physical count and movement records. Approving evidence
            never changes stock.
          </p>
        )}
        {msg && <p role="status">{msg}</p>}
        {row && (
          <div className="daily-detail" key={row.id + row.version + c?.revision}>
            <div className="run-row">
              <div>
                <h2>
                  {row.reference} · {row.outlet}
                </h2>
                {row.at} · {row.status} · {cash(row.value)} · Due or gap {cash(row.due)}
              </div>
              <button onClick={() => focus('')}>Close</button>
            </div>
            <p>{row.info}</p>
            {row.category === 'Orders' && (
              <p>
                Original {cash(row.original ?? row.value)} including VAT{' '}
                {cash(row.originalVat ?? 0)} · Adjusted {cash(row.value)} including VAT{' '}
                {cash(row.vat ?? 0)} · This period’s journal {cash(row.ledger ?? 0)} including
                posted VAT {cash(row.ledgerVat ?? 0)}.{' '}
                {row.pending
                  ? 'Awaiting fulfilment.'
                  : billFilter(row, 'Journal differences')
                    ? 'Check service dates, credits and tax allocation.'
                    : ''}
              </p>
            )}
            {row.pending && (
              <p>
                <strong>
                  {row.ageMinutes} min · {row.overdue ? 'Past target' : 'Within target'}
                </strong>{' '}
                · {row.serviceHold}
              </p>
            )}
            <p>
              {row.action === 'StockReview'
                ? 'Record the physical count reference, cause and authorised adjustment if needed. An independent manager must review this evidence. The original discrepancy remains visible.'
                : row.action === 'Service'
                  ? 'Submit only after verifying every item and portion was served. Approval records fulfilment and settles remaining reservations once. No payment will be recorded.'
                  : row.action === 'NoTrade'
                    ? 'Check the trading log. A second manager must independently confirm no trading. New activity invalidates the decision.'
                    : 'Follow-up only. Use the original order, bank or till workflow to change the underlying record.'}
            </p>
            {c && (
              <>
                <strong>
                  {state(row)} · Due {c.due} ·{' '}
                  {r.people.find((x) => x.id === c.owner)?.name ?? 'Management'}
                </strong>
                {c.history.map((line, k) => (
                  <div key={k}>{line}</div>
                ))}
              </>
            )}
            {allowed &&
              !['Credited sales', 'Cash movements', 'Combined receipts'].includes(row.category) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = new FormData(e.currentTarget);
                    const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                      'value',
                    );
                    if (!decision) return;
                    mutation.mutate({
                      from: r.from,
                      through: r.through,
                      owner: decision === 'Acknowledge' ? user : v.get('owner'),
                      due: decision === 'Acknowledge' ? h.today : v.get('due'),
                      decision,
                      ...(decision === 'Submit' &&
                        row.action === 'StockReview' && {
                          recount: v.get('recount') !== '' ? Number(v.get('recount')) : undefined,
                          movement: v.get('movement') || undefined,
                        }),
                      note: v.get('note'),
                      id: row.id,
                      version: row.version,
                      revision: c?.revision ?? 0,
                    });
                  }}
                >
                  <div className="run-row">
                    <label>
                      Responsible colleague
                      <select name="owner" defaultValue={c?.owner ?? user}>
                        {r.people.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Due
                      <input
                        required
                        type="date"
                        name="due"
                        min={h.today}
                        defaultValue={dueDate(c?.due ?? h.today)}
                      />
                    </label>
                    <label>
                      Reason and evidence
                      <input
                        required
                        minLength={6}
                        maxLength={400}
                        name="note"
                        placeholder="Evidence reference"
                      />
                    </label>
                  </div>
                  <div className="run-row">
                    {row.action === 'StockReview' &&
                      !(c?.state === 'Submitted' && c.version === row.version) && (
                        <>
                          <label>
                            Physical recount
                            <input type="number" min="0" step="1" name="recount" />
                          </label>
                          {!!row.links?.length && (
                            <label>
                              Historical adjustment
                              <select name="movement">
                                <option value="">No link</option>
                                {row.links.map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.label} · Link {l.units}
                                  </option>
                                ))}
                              </select>
                              Link only with the original count sheet. Stock will not change.
                            </label>
                          )}
                        </>
                      )}
                    {c?.state === 'Submitted' && c.version === row.version ? (
                      rights.manage && user !== c.author ? (
                        <>
                          <button value="Return">Return</button>
                          <button value="Approve" className="run-cta" disabled={busy}>
                            {row.action === 'Service'
                              ? 'Confirm all service complete'
                              : row.action === 'NoTrade'
                                ? 'Confirm no trading'
                                : 'Approve follow-up'}
                          </button>
                        </>
                      ) : (
                        'Waiting for an independent manager.'
                      )
                    ) : (
                      <>
                        {['Service queue', 'Dispatch alerts'].includes(row.category) &&
                          (!c ||
                            c.version !== row.version ||
                            (c.owner === user && c.state === 'Assigned')) && (
                            <button value="Acknowledge" disabled={busy}>
                              Acknowledge and take today
                            </button>
                          )}
                        <button value="Assign" disabled={busy}>
                          Assign
                        </button>
                        <button value="Submit" disabled={busy}>
                          Submit evidence
                        </button>
                        {!row.action && (
                          <button value="Resolve" disabled={busy}>
                            Resolve follow-up only
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </form>
              )}
          </div>
        )}
        <div className="run-row">
          <div>
            {shown.length} records · Page {index + 1} of {last + 1}
          </div>
          <button disabled={!index} onClick={() => turn(index - 1)}>
            Previous
          </button>
          <button disabled={index >= last} onClick={() => turn(index + 1)}>
            Next
          </button>
        </div>
        <div className="run-table">
          <table>
            <thead>
              <tr>
                {['Record', 'Outlet', 'Status', 'Value', 'Due / gap', 'Follow-up'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(index * 40, index * 40 + 40).map((i) => (
                <tr key={i.id}>
                  <td>
                    {match && i.payment && i.due > 0 && i.status !== 'Refund review' && (
                      <input
                        aria-label={'Select ' + i.reference}
                        type="checkbox"
                        checked={batch.includes(i.id)}
                        onChange={(e) =>
                          select(
                            e.target.checked ? [...batch, i.id] : batch.filter((k) => k !== i.id),
                          )
                        }
                      />
                    )}
                    <button
                      aria-pressed={row?.id === i.id}
                      onClick={() => {
                        focus(i.id);
                        say('');
                        requestAnimationFrame(() =>
                          document
                            .querySelector('.daily-detail')
                            ?.scrollIntoView({ block: 'center' }),
                        );
                      }}
                    >
                      {i.reference}
                    </button>
                    <small>{i.at}</small>
                  </td>
                  <td>{i.outlet}</td>
                  <td>
                    {i.status}
                    <small>{i.info.split(' · ')[0]}</small>
                    {i.pending && (
                      <small>
                        {i.ageMinutes} min · {i.overdue ? 'Past target · ' : ''}
                        {i.category === 'Service queue'
                          ? 'Follow up'
                          : i.action
                            ? 'Verify service'
                            : 'On hold'}
                      </small>
                    )}
                  </td>
                  <td>{i.value ? cash(i.value) : '—'}</td>
                  <td>{i.due ? cash(i.due) : '—'}</td>
                  <td>
                    {state(i)}
                    <small>{byKey.get(i.id)?.due}</small>
                    {category === 'Paid orders awaiting completion' && (
                      <small>
                        {r.people.find((x) => x.id === byKey.get(i.id)?.owner)?.name ??
                          'Unassigned'}{' '}
                        · {i.serviceHold}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
