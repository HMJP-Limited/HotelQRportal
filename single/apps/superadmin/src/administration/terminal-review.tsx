import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
const money = (amount: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(amount / 100);
export function statementLines(raw: string) {
  const [header, ...lines] = raw.trim().split(/\r?\n/);
  if (
    header?.trim().toLowerCase() !== 'reference,terminal,channel,amount,currency' ||
    !lines.length ||
    lines.length > 500
  )
    throw Error('Use the five template columns and 1–500 receipts.');
  return lines.map((line, i) => {
    const cells = line.split(',').map((s) => s.trim());
    const [reference, terminal, channel, value, currency] = cells;
    if (
      cells.length !== 5 ||
      !value ||
      !/^\d{1,8}(\.\d{1,2})?$/.test(value) ||
      !reference ||
      !terminal ||
      currency !== 'NGN' ||
      !['transfer', 'card'].includes(channel ?? '')
    )
      throw Error('Check statement row ' + (i + 1) + '.');
    const [whole, decimal = ''] = value.split('.');
    return {
      reference,
      terminal,
      channel,
      amount: Number(whole) * 100 + Number(decimal.padEnd(2, '0')),
      currency,
    };
  });
}
type Report = {
  matched: number;
  total: number;
  digest: string;
  rows: Array<{
    line: number;
    reference: string;
    order?: string;
    terminal: string;
    amount: number;
    status: string;
  }>;
};
export function TerminalReview({ path }: { path: string }) {
  const [exceptions, filter] = useState(false);
  const review = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > 128000) throw Error('Choose a CSV under 128 KB.');
      const rows = statementLines(await file.text());
      return ownerApi<Report>(path + '/statement', { method: 'POST', body: JSON.stringify(rows) });
    },
  });
  const data = review.data;
  return (
    <details className="mp-editor">
      <summary>Reconcile Moniepoint statement</summary>
      <p>
        Compare up to 500 NGN receipts against captured payments and saved terminal mappings. Enter
        amounts in naira and channel as card or transfer. Omit card numbers and personal data. This
        check records an audit summary and never posts money.
      </p>
      <a
        download="terminal-statement.csv"
        href="data:text/csv;charset=utf-8,reference%2Cterminal%2Cchannel%2Camount%2Ccurrency%0A"
      >
        Download CSV template
      </a>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const file = new FormData(e.currentTarget).get('statement');
          if (file instanceof File && !review.isPending) review.mutate(file);
        }}
      >
        <input
          type="file"
          required
          name="statement"
          aria-label="Terminal statement CSV"
          accept=".csv"
          disabled={review.isPending}
          onChange={() => review.reset()}
        />
        <button disabled={review.isPending}>
          {review.isPending ? 'Checking…' : 'Check statement'}
        </button>
      </form>
      {review.error && <p role="alert">{review.error.message}</p>}
      {data && (
        <>
          <strong>
            {data.matched} matched · {money(data.total)} · {data.rows.length - data.matched}{' '}
            exceptions
          </strong>
          <p>Audit reference {data.digest.slice(0, 16)}</p>
          <label>
            <input
              type="checkbox"
              checked={exceptions}
              onChange={(e) => filter(e.target.checked)}
            />{' '}
            Exceptions only
          </label>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  {['Row', 'Terminal', 'Reference ending', 'Amount', 'Order', 'Result'].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows
                  .filter((r) => !exceptions || r.status !== 'Matched')
                  .map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td>{r.terminal}</td>
                      <td>{r.reference}</td>
                      <td>{money(r.amount)}</td>
                      <td>{r.order ?? '—'}</td>
                      <td>{r.status}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </details>
  );
}
