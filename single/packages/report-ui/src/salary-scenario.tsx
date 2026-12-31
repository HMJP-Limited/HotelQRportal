import { useState } from 'react';
import { project } from './scenario';
export function SalaryScenario({ rates }: { rates: Record<string, string>[] }) {
  const [base, set] = useState(''),
    [result, show] = useState('');
  return (
    <details className="pp-batch">
      <summary>Grade progression and retroactive pay simulator</summary>
      <p>
        NGN per person for full months. Compare monthly amounts before tax and pension. No payroll
        entries are created.
      </p>
      {rates.length > 0 && (
        <label>
          Current employee rate
          <select
            defaultValue=""
            onChange={(e) => {
              set(e.target.value);
              show('');
            }}
          >
            <option value="">Custom</option>
            {rates
              .filter((r) => r.monthly !== '—')
              .map((r) => (
                <option key={r.number} value={r.monthly}>
                  {r.number} · {r.grade} · {r.department}
                </option>
              ))}
          </select>
        </label>
      )}
      <form
        onChange={() => show('')}
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          const amount = (k: string) => Math.round(100 * Number(d.get(k)));
          try {
            const x = project({
              base: amount('base'),
              next: amount('next'),
              addition: amount('addition'),
              deduction: amount('deduction'),
              headcount: Number(d.get('staff')),
              months: Number(d.get('months')),
            });
            const fmt = (v: number) =>
              (v / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });
            show(
              [
                'Gross ' + fmt(x.gross),
                'After custom deductions ' + fmt(x.monthly),
                'Arrears (+) or recovery (−) per person ' + fmt(x.adjustment),
                'Department gross per month ' + fmt(x.budget),
                'Annual budget ' + fmt(x.annual),
                'Monthly change after deductions ' + fmt(x.delta),
              ].join(' · '),
            );
          } catch {
            show('Check the amounts. Deductions cannot exceed gross pay.');
          }
        }}
      >
        <div className="pp-fields">
          <label>
            Previous monthly amount
            <input
              name="base"
              value={base}
              onChange={(e) => set(e.target.value)}
              type="number"
              min="0"
              step=".01"
              required
            />
          </label>
          {[
            ['next', 'Proposed grade'],
            ['addition', 'Monthly allowances'],
            ['deduction', 'Monthly deductions'],
            ['months', 'Backdated months'],
            ['staff', 'Staff on this rate'],
          ].map(([k, t]) => (
            <label key={k}>
              {t}
              <input
                type="number"
                name={k}
                step={['months', 'staff'].includes(k!) ? 1 : 0.01}
                min={k === 'staff' ? 1 : 0}
                required
                defaultValue={k === 'staff' ? 1 : 0}
              />
            </label>
          ))}
        </div>
        <button>Calculate impact</button>
        <p role="status">{result}</p>
      </form>
    </details>
  );
}
