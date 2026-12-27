import { isExecutive } from '../desktop/item-counts.js';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { Table, type Options, type Data } from './oversight.js';
export type Entry = {
  period: string;
  category: string;
  kind: string;
  amount: number;
  reference: string;
  evidence: string;
  actor?: string;
  recorded?: string;
};
const categories = ['VAT', 'WHT', 'PAYE', 'CIT', 'Development levy', 'State / local'];
const fields = [
  'Date',
  'Category',
  'Entry',
  'Tax amount',
  'Reference',
  'Evidence / basis',
  'Recorded by',
  'Recorded',
];
export function taxRows(items: Entry[]) {
  return [
    fields,
    ...items.map((i) => [
      i.period,
      i.category,
      i.kind,
      i.amount / 100,
      i.reference,
      i.evidence,
      i.actor ?? '',
      i.recorded ?? '',
    ]),
  ];
}
export function TaxPanel({
  r,
  o,
  base,
  cash,
}: {
  r: Data;
  o: Options;
  base: string;
  cash: (v: number) => string;
}) {
  const [tab, set] = useState('VAT position'),
    [pending, preview] = useState<Entry[]>([]),
    [message, say] = useState(''),
    [busy, wait] = useState(false);
  const client = useQueryClient();
  const items = r.register ?? [];
  const sum = (kind: string, category = 'VAT') =>
    items
      .filter((t) => t.kind === kind && t.category === category)
      .reduce((a, t) => a + t.amount, 0);
  const net = r.totals.vat + sum('Debit note') - sum('Credit note') - sum('Input VAT');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: o.zone }).format(new Date());
  const kinds = [
    ...(o.rights.includes('prepare')
      ? ['Input VAT', 'Credit note', 'Debit note', 'Assessment', 'Deadline', 'Tax treatment']
      : []),
    ...(o.rights.includes('file') ? ['Filed', 'Payment'] : []),
  ];
  const tabs = [
    'VAT position',
    'Sales VAT',
    'Executive consumption',
    'Review exceptions',
    ...(r.register
      ? ['Obligations', 'Register', 'Deadlines', ...(kinds.length ? ['Record / import'] : [])]
      : []),
  ];
  function review(lines: string[][]) {
    try {
      preview([]);
      say('');
      if (!lines.length || lines.length > 200) throw Error('Review between 1 and 200 rows.');
      preview(
        lines.map((row) => {
          const [period, category, kind, total, reference, evidence] = row.map((s) => s.trim());
          if (
            row.length !== 6 ||
            !period ||
            !category ||
            !kind ||
            !total ||
            !reference ||
            !evidence ||
            !categories.includes(category) ||
            !kinds.includes(kind) ||
            !/^\d+(\.\d{1,2})?$/.test(total)
          )
            throw Error('Check all six columns, category, permissions and amount.');
          return {
            period,
            category,
            kind,
            amount: Math.round(Number(total) * 100),
            reference,
            evidence,
          };
        }),
      );
    } catch (e) {
      say(String(e));
    }
  }
  return (
    <section className="ov-box">
      <h2>Tax workpapers · {r.currency}</h2>
      <p>
        Sales use order time. Register entries use calendar dates. Review supply dates, tax
        classifications, adjustments and supporting evidence before filing.
      </p>
      <div className="ov-row">
        {tabs.map((k) => (
          <button key={k} onClick={() => set(k)} aria-pressed={tab === k}>
            {k}
          </button>
        ))}
      </div>
      {!r.register && <p>Hotel-wide register unavailable for this outlet selection.</p>}
      {tab === 'VAT position' && (
        <Table
          columns={['Measure', 'Amount']}
          rows={[
            ['Output per orders', cash(r.totals.vat)],
            ...(r.register
              ? ['Debit note', 'Credit note', 'Input VAT'].map((k) => [k, cash(sum(k))])
              : []),
            ...(r.register
              ? [
                  ['Estimated VAT after recorded adjustments', cash(net)],
                  ['Filed', cash(sum('Filed'))],
                  ['Payments', cash(sum('Payment'))],
                  ['Estimated balance / (credit)', cash(net - sum('Payment'))],
                ]
              : []),
          ]}
        />
      )}
      {tab === 'Sales VAT' && (
        <Table
          columns={['Order', 'Status', 'Net sale', 'Recorded VAT', 'Credit']}
          rows={r.bills
            .filter((b) => !isExecutive(b))
            .map((b) => [b.number, b.status, cash(b.amount), cash(b.vat), cash(b.credit)])}
        />
      )}
      {tab === 'Executive consumption' && (
        <>
          <p>
            Recorded separately at zero POS tax. Finance should review any statutory obligations
            before filing.
          </p>
          <Table
            columns={['Reference', 'State', 'Recorded value', 'POS tax']}
            rows={r.bills
              .filter(isExecutive)
              .map((b) => [b.number, b.status, cash(b.amount), cash(0)])}
          />
        </>
      )}
      {tab === 'Review exceptions' && (
        <Table
          columns={['Order', 'Review reason', 'Recorded value']}
          rows={r.bills
            .filter((b) => !isExecutive(b) && (!b.vat || b.credit))
            .map((b) => [
              b.number,
              b.credit ? 'Check adjustment and VAT basis' : 'Check zero VAT or cancelled supply',
              cash(b.amount),
            ])}
        />
      )}
      {tab === 'Obligations' && (
        <Table
          columns={['Category', 'Assessed', 'Filed', 'Paid', 'Filed less paid']}
          rows={categories.map((c) => [
            c,
            cash(sum('Assessment', c)),
            cash(sum('Filed', c)),
            cash(sum('Payment', c)),
            cash(sum('Filed', c) - sum('Payment', c)),
          ])}
        />
      )}
      {tab === 'Register' && <Table columns={fields} rows={taxRows(items).slice(1)} />}
      {tab === 'Deadlines' && (
        <Table
          columns={['Due date', 'Tax', 'Reference', 'Status']}
          rows={items
            .filter((i) => i.kind === 'Deadline')
            .map((i) => [
              i.period,
              i.category,
              i.reference,
              items.some(
                (f) =>
                  f.category === i.category && f.kind === 'Filed' && f.reference === i.reference,
              )
                ? 'Filed'
                : i.period < today
                  ? 'Overdue'
                  : i.period === today
                    ? 'Due today'
                    : 'Upcoming',
            ])}
        />
      )}
      {tab === 'Record / import' && (
        <>
          <p>
            Use a unique reference and evidence location. Use the same reference to pair a filing
            with its deadline. Entries are permanent. Filing locks the selected category and month.
            An independent reviewer records the filing.
          </p>
          <form
            className="ov-row"
            onSubmit={(e) => {
              e.preventDefault();
              review([Array.from(new FormData(e.currentTarget).values(), String)]);
            }}
          >
            <label>
              Period / due date
              <input name="date" required type="date" defaultValue={today} />
            </label>
            <label>
              Category
              <select name="category">
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Entry
              <select name="kind">
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Tax amount
              <input name="total" required type="number" min="0" step="0.01" defaultValue="0" />
            </label>
            <label>
              Reference
              <input name="reference" required minLength={2} />
            </label>
            <label>
              Evidence location / basis
              <input name="evidence" required minLength={5} />
            </label>
            <button>Review entry</button>
          </form>
          <details>
            <summary>Bulk import from spreadsheet</summary>
            <p>
              Paste tab-separated rows without headings. Use YYYY-MM-DD, category, entry, amount,
              reference and evidence in that order.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                review(
                  String(new FormData(e.currentTarget).get('rows'))
                    .trim()
                    .split(/\r?\n/)
                    .map((s) => s.split('\t')),
                );
              }}
            >
              <textarea name="rows" required aria-label="Spreadsheet rows" />
              <button>Review import</button>
            </form>
          </details>
          {!!pending.length && (
            <>
              <Table columns={fields} rows={taxRows(pending).slice(1)} />
              <button
                disabled={busy}
                onClick={async () => {
                  wait(true);
                  try {
                    await api(base + '/register', {
                      method: 'POST',
                      body: JSON.stringify({ rows: pending }),
                    });
                    say('Saved to the register. Check the selected dates.');
                    preview([]);
                    await client.invalidateQueries({
                      predicate: (q) => String(q.queryKey[1]).startsWith(base + '/report'),
                    });
                  } catch (e) {
                    say(String(e));
                  } finally {
                    wait(false);
                  }
                }}
              >
                Confirm {pending.length} entries
              </button>
              <button onClick={() => preview([])}>Discard</button>
            </>
          )}
          <p role="status">{message}</p>
        </>
      )}
    </section>
  );
}
