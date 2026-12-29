import type { Entry } from './owner-orders.js';
import './executive-report.css';

export const executiveLabels = {
  overview: 'Overview',
  inbox: 'Review queue',
  mine: 'My statement',
  requests: 'My submissions',
  all: 'Order register',
  reports: 'Reports',
  audit: 'Audit history',
  accounts: 'Beneficiaries',
  policy: 'Release limits',
};
export type ExecutivePage = keyof typeof executiveLabels;
type Access = {
  canOpen?: boolean;
  admin?: boolean;
  canReport?: boolean;
  canBenefit?: boolean;
  canSubmit?: boolean;
  entries?: { own: boolean; mine: boolean }[];
};
export function executivePages(d?: Access) {
  if (!d?.canOpen) return [];
  const access: Record<ExecutivePage, boolean> = {
    overview: true,
    inbox: true,
    mine: d.canBenefit ?? !!d.entries?.some((r) => r.mine),
    requests: !!d.canSubmit || !!d.entries?.some((r) => r.own),
    all: !!d.canReport,
    reports: !!d.canReport,
    audit: !!d.canReport,
    accounts: !!d.admin,
    policy: !!d.admin,
  };
  return (Object.keys(executiveLabels) as ExecutivePage[])
    .filter((id) => access[id])
    .map((id) => ({ id, label: executiveLabels[id] }));
}
const pending = (r: Entry) => ['requested', 'correction', 'released', 'disputed'].includes(r.state);
const amount = (v: number) => '₦' + (v / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
const total = (rows: Entry[]) => rows.reduce((n, r) => n + r.amount, 0);
const dimensions = [
  'Beneficiary',
  'Outlet',
  'Purpose',
  'Entered by',
  'Order date',
  'Decision',
  'Item',
];
const display = (v: string) => v.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
export function breakdown(rows: Entry[], dimension: string, day: (s: string) => string) {
  const map = new Map<string, { label: string; orders: Entry[] }>();
  for (const r of rows) {
    const label =
      (
        {
          Beneficiary: r.name,
          Outlet: r.outlet,
          Purpose: r.purpose,
          'Entered by': r.creatorName,
          'Order date': day(r.created),
          Decision: display(r.state),
        } as Record<string, string>
      )[dimension] || 'Unknown';
    const key = dimension === 'Beneficiary' ? r.beneficiaryId : label;
    const group = map.get(key) ?? { label, orders: [] };
    group.orders.push(r);
    map.set(key, group);
  }
  return [...map.values()]
    .sort((a, b) =>
      dimension === 'Order date'
        ? b.label.localeCompare(a.label)
        : total(b.orders) - total(a.orders),
    )
    .map(({ label, orders }) => [
      label,
      String(orders.length),
      amount(total(orders)),
      amount(total(orders.filter(pending))),
      ...['approved', 'covered', 'personal', 'waste'].map((state) =>
        amount(total(orders.filter((r) => r.state === state))),
      ),
    ]);
}
type Sheet = { title: string; columns: string[]; lines: string[][] };
function Table({ sheet }: { sheet: Sheet }) {
  return (
    <div className="eo-table">
      <table>
        <caption>{sheet.title}</caption>
        <thead>
          <tr>
            {sheet.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.lines.length ? (
            sheet.lines.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={sheet.columns.length}>No matching records in this period.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function executiveCSV(rows: string[][]) {
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map(
            (cell) =>
              '"' + (/^[\s]*[=+@-]/.test(cell) ? "'" : '') + cell.replaceAll('"', '""') + '"',
          )
          .join(','),
      )
      .join('\r\n')
  );
}
export function ExecutiveReport({
  rows,
  view,
  hotel,
  zone,
  start,
  end,
  dimension,
  setDimension,
  save,
  notify,
  orderTable,
}: {
  orderTable?: import('react').ReactNode;
  rows: Entry[];
  view: string;
  hotel: string;
  zone: string;
  start: string;
  end: string;
  dimension: string;
  setDimension: (v: string) => void;
  save?: (lines: string[]) => Promise<string>;
  notify: (v: string) => void;
}) {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }),
    day = (s: string) => date.format(new Date(s));
  const stamp = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  });
  const created = rows.filter((r) => r.addition);
  const by = (key: string): Sheet => ({
    title: 'Orders by ' + key.toLowerCase(),
    columns: [key, 'Orders', 'Requested', 'Pending', 'Approved', 'Covered', 'Personal', 'Waste'],
    lines: breakdown(created, key, day),
  });
  const states = [
    ['Awaiting approval', 'requested'],
    ['Released for review', 'released'],
    ['Correction needed', 'correction'],
    ['Disputed', 'disputed'],
    ['Approved', 'approved'],
    ['Covered', 'covered'],
    ['Personal payment', 'personal'],
    ['Waste', 'waste'],
    ['Rejected', 'rejected'],
    ['Cancelled', 'cancelled'],
    ['Replaced', 'replaced'],
  ];
  const metrics: [string, Entry[]][] = [
    ['All requests', created],
    ['Pending decisions', created.filter(pending)],
    ['Approved & covered', created.filter((r) => ['approved', 'covered'].includes(r.state))],
    ['Personal payment', created.filter((r) => r.state === 'personal')],
  ];
  const items = () => {
    const counts = new Map<
      string,
      { qty: number; value: number; covered: number; pending: number }
    >();
    for (const r of created)
      for (const line of r.lines) {
        const group = counts.get(line.name) ?? { qty: 0, value: 0, covered: 0, pending: 0 };
        group.qty += line.qty;
        group.value += line.amount;
        if (r.state === 'covered') group.covered += line.amount;
        if (pending(r)) group.pending += line.amount;
        counts.set(line.name, group);
      }
    return {
      title: 'Requested items before order-level charges',
      columns: ['Item', 'Units requested', 'Line value', 'Pending', 'Covered'],
      lines: [...counts]
        .sort((a, b) => b[1].value - a[1].value)
        .map(([name, item]) => [
          name,
          String(item.qty),
          amount(item.value),
          amount(item.pending),
          amount(item.covered),
        ]),
    };
  };
  const audit = view === 'audit';
  const summary: Sheet = {
    title: 'Decision breakdown',
    columns: ['Status', 'Orders', 'Value'],
    lines: states.map(([label, state]) => {
      const set = created.filter((r) => r.state === state);
      return [label!, String(set.length), amount(total(set))];
    }),
  };
  const balance: Sheet = {
    title: 'Exception movement',
    columns: ['Period', 'Orders', 'Value'],
    lines: (
      [
        ['Opening', rows.filter((r) => r.opening)],
        ['New requests', created],
        ['Resolved', rows.filter((r) => (r.opening || r.addition) && !r.closing)],
        ['Closing', rows.filter((r) => r.closing)],
      ] as [string, Entry[]][]
    ).map(([label, set]) => [label, String(set.length), amount(total(set))]),
  };
  const waiting: Sheet = {
    title: 'Unresolved at period end · oldest first',
    columns: ['Created', 'Order', 'Beneficiary', 'Outlet', 'Current decision', 'Value'],
    lines: rows
      .filter((r) => r.closing)
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))
      .map((r) => [
        stamp.format(new Date(r.created)),
        r.number || r.id,
        r.name,
        r.outlet,
        display(r.state),
        amount(r.amount),
      ]),
  };
  const sheets: Sheet[] = audit
    ? [
        {
          title: 'Order activity',
          columns: [
            'Date & time',
            'Order',
            'Outlet',
            'Actor',
            'Action',
            'Beneficiary',
            'Reason / batch',
          ],
          lines: rows
            .flatMap((r) =>
              r.history
                .filter((h) => !start || (day(h.at) >= start && day(h.at) <= end))
                .map((h) => ({
                  at: h.at,
                  cells: [
                    stamp.format(new Date(h.at)),
                    r.number || r.id,
                    r.outlet,
                    h.name + (h.authority === 'group_admin' ? ' (Super Admin)' : ''),
                    display(h.action),
                    h.fromName ? h.fromName + ' → ' + h.toName : r.name,
                    [h.reason, h.batchId].filter(Boolean).join(' · '),
                  ],
                })),
            )
            .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
            .map((x) => x.cells),
        },
      ]
    : view === 'overview'
      ? [
          { ...summary, lines: summary.lines.filter((line) => line[1] !== '0') },
          balance,
          by('Beneficiary'),
          by('Outlet'),
          waiting,
        ]
      : [
          dimension === 'Item' ? items() : by(dimension),
          {
            title: 'Order detail',
            columns: ['Created', 'Order', 'Beneficiary', 'Outlet', 'Purpose', 'Status', 'Amount'],
            lines: created.map((r) => [
              stamp.format(new Date(r.created)),
              r.number || r.id,
              r.name,
              r.outlet,
              r.purpose,
              display(r.state),
              amount(r.amount),
            ]),
          },
        ];
  const period = hotel + ' · ' + (start ? start + ' – ' + end : 'All dates') + ' · ' + zone;
  const exportRows = () => [
    [period],
    [
      audit
        ? 'Event dates · current beneficiary unless moved'
        : 'Order creation dates · current decisions',
    ],
    ...sheets.flatMap((t) => [[t.title], t.columns, ...t.lines, []]),
  ];
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([executiveCSV(exportRows())], { type: 'text/csv;charset=utf-8' }),
    );
    link.download = 'Executive-' + view + '-' + (start || 'history') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <article className="eo-report">
      <div className="eo-actions">
        <div>
          <strong>{period}</strong>
          <small>
            {audit
              ? 'Events in this period. Beneficiaries are current unless a move is shown.'
              : 'Requests created in this period, grouped by current decision. Requested value includes declined orders.'}
          </small>
        </div>
        {view === 'reports' && (
          <label>
            Group by
            <select value={dimension} onChange={(e) => setDimension(e.target.value)}>
              {dimensions.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
        <button onClick={download}>Export CSV</button>
        <button
          className="oo-green"
          onClick={() =>
            save
              ? void save(exportRows().map((r) => r.join(' | ')))
                  .then(notify)
                  .catch(() => notify('Could not save report.'))
              : window.print()
          }
        >
          {save ? 'Save PDF' : 'Print / PDF'}
        </button>
      </div>
      {!audit && (
        <div className="eo-cards">
          {metrics.map(([title, set]) => (
            <div key={title}>
              <span>{title}</span>
              <strong>{amount(total(set))}</strong>
              <small>
                {set.length} {set.length === 1 ? 'order' : 'orders'}
              </small>
            </div>
          ))}
        </div>
      )}
      {orderTable}
      <div className={view === 'overview' ? 'eo-overview' : ''}>
        {sheets.map((s) => (
          <Table key={s.title} sheet={s} />
        ))}
      </div>
    </article>
  );
}
