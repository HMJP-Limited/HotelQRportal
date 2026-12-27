import { useState } from 'react';
import type { CloseItem } from '@hotelqr/contracts';
import type { Section } from '../features/a4-report.js';
import { statementRows } from './statement.js';

export const billFilters = [
  'Fulfilled',
  'Adjusted bills',
  'Journal differences',
  'Calculation review',
];
export function billFilter(r: CloseItem, key: string) {
  if (r.category !== 'Orders' || ['voided', 'cancelled', 'expired'].includes(r.status))
    return false;
  switch (key) {
    case 'Fulfilled':
      return !r.pending;
    case 'Adjusted bills':
      return r.original !== undefined && r.original !== r.value;
    case 'Journal differences':
      return r.ledger !== r.value || r.ledgerVat !== r.vat;
    case 'Calculation review':
      return !!r.exceptions?.length;
    default:
      return false;
  }
}
export function bridge(items: CloseItem[], cash: (n: number) => string): Section {
  const orders = items.filter(
    (i) => i.category === 'Orders' && !['cancelled', 'voided', 'expired'].includes(i.status),
  );
  const totals = (rows: CloseItem[], gross = false) =>
    rows.reduce(
      ([n, t]: [number, number], i): [number, number] => [
        n + (gross ? (i.original ?? i.value) : i.value),
        t + ((gross ? i.originalVat : i.vat) ?? 0),
      ],
      [0, 0] as [number, number],
    );
  const line = (name: string, rows: CloseItem[], gross = false) => [
    name,
    rows.length,
    ...totals(rows, gross).map(cash),
  ];
  const booked = items.filter((i) => i.category === 'Sales journal');
  const [net, vat] = totals(orders),
    [ledger, tax] = totals(booked);
  return {
    title: 'Sales and VAT reconciliation',
    headers: ['Basis', 'Bills', 'Value', 'VAT'],
    widths: [4, 1, 2, 2],
    rows: [
      line('Before adjustments', orders, true),
      line('After adjustments', orders),
      line(
        'Fulfilled',
        orders.filter((i) => !i.pending),
      ),
      line(
        'Covered, awaiting service',
        orders.filter((i) => i.pending && !i.due),
      ),
      line(
        'Unpaid, awaiting service',
        orders.filter((i) => i.pending && i.due),
      ),
      line('Sales journal for period', booked),
      line(
        'Of which placed outside range',
        booked.filter((i) => i.status === 'Outside placements'),
      ),
      ['Adjusted less journal', '', cash(net - ledger), cash(vat - tax)],
    ],
  };
}
export function BankImport({
  payments,
  match,
  currency,
}: {
  payments: CloseItem[];
  match: (v: Record<string, string>) => void;
  currency: string;
}) {
  const [text, set] = useState(''),
    [problem, fail] = useState('');
  let preview: ReturnType<typeof statementRows> = [];
  let error = problem;
  try {
    if (text)
      preview = statementRows(
        text,
        payments.map((r) => ({
          id: r.payment!,
          number: r.reference,
          providerRef: r.providerRef,
          location: r.source!,
          diff: r.due,
          status: r.status,
        })),
      );
  } catch (e) {
    error = (e as Error).message;
  }
  const flagged = preview.filter((r) => r.reason).length;
  return (
    <section>
      <h3>Bank statement · {currency}</h3>
      <p>
        Use one credit per line. Match by payment ID, provider reference or unique order number.
        Gross and fee must be in {currency}. Review each suggestion against the original statement.
      </p>
      <div className="run-row">
        <a
          download="bank-statement.csv"
          href="data:text/csv,reference%2Cpayment%2Camount%2Cfee%0D%0A"
        >
          Download CSV template
        </a>
        <input
          type="file"
          aria-label="Preview statement CSV"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            set('');
            fail('');
            if (!f) return;
            try {
              if (!f.size || f.size > 160000) throw Error('Choose a nonempty CSV up to 160 KB.');
              set(await f.text());
            } catch (err) {
              fail((err as Error).message);
            }
          }}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {preview.length > 0 && (
        <>
          <p role="status">
            {preview.length - flagged} suggested · {flagged} exceptions · No funds posted by import
          </p>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  {['Credit', 'Payment', 'Gross', 'Fee', 'Review'].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i}>
                    <td>{r.reference}</td>
                    <td>{r.payment}</td>
                    <td>{r.amount}</td>
                    <td>{r.fee}</td>
                    <td>
                      {r.reason || (
                        <button onClick={() => match(r.values)}>Review net {r.values.net}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
