import { useState } from 'react';
import { sheetDownload } from './spreadsheet';
type Fields = Record<string, string>;
export function Lab({
  models,
  run,
}: {
  models?: string[];
  run: (fields: Fields) => Promise<{ results: Fields[] }>;
}) {
  const [result, set] = useState<Fields[]>([]),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const title = models ? 'Attendance simulator' : 'Payroll sandbox';
  return (
    <details className="pp-batch">
      <summary>{title}</summary>
      <p>
        Synthetic records only. No live clock, ledger, bank or filing writes.{' '}
        {models
          ? 'Test authenticated clock events at ₦600 per hour with a 30 minute break. These are interface tests, not hardware certification.'
          : 'Monthly payroll estimates for 2026. Every sixth employee exits after June. Other employees receive a July pay revision.'}
      </p>
      <form
        onChange={() => set([])}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Fields;
          wait(true);
          fail('');
          set([]);
          try {
            set((await run(f)).results);
          } catch (err) {
            fail((err as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          {models ? (
            <label>
              Clock model
              <select name="model">
                {['All', ...models].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label>
                Employees
                <input name="count" type="number" min="1" max="30" defaultValue="8" required />
              </label>
              <label>
                Months
                <input name="months" type="number" min="1" max="12" defaultValue="12" required />
              </label>
              <label>
                Base pay (NGN)
                <input
                  name="base"
                  type="number"
                  min="100000"
                  max="10000000"
                  defaultValue="180000"
                  required
                />
              </label>
              {Object.entries({
                housing: ['Housing', 60000],
                transport: ['Transport', 30000],
                meal: ['Meals', 5000],
                holiday: ['Holiday pay', 0],
                pool: ['Team service pool', 0],
                hours: ['Overtime hours', 0],
                hourly: ['Overtime rate', 0],
                unpaid: ['Unpaid days', 0],
              }).map(([key, [label, value]]) => (
                <label key={key}>
                  {label} per month{' '}
                  {key === 'hours' || key === 'unpaid'
                    ? ''
                    : key === 'hourly'
                      ? '(NGN/hour)'
                      : '(NGN)'}
                  <input
                    name={key}
                    type="number"
                    min="0"
                    max={key === 'hours' ? 200 : key === 'unpaid' ? 20 : 10000000}
                    defaultValue={value}
                    required
                  />
                </label>
              ))}
              <label>
                Payment scenario
                <select name="scenario">
                  {[
                    'Success',
                    'Failed',
                    'Partial',
                    'Reversed',
                    'Corrected',
                    'Delayed',
                    'Replay',
                    'Switch requested',
                    'Statement mismatch',
                    'Provider offline',
                    'Timeout',
                    'Mixed batch',
                    'Destination changed',
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <button type="submit">{busy ? 'Testing…' : 'Run ' + title}</button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {!!result.length && (
        <>
          <button type="button" onClick={() => sheetDownload(title, result, 'xlsx')}>
            Download {result.length} test rows
          </button>
          {models && (
            <section>
              <h3>Station commissioning</h3>
              <p>
                Confirm the outlet and device serial, enrol a test user, compare local time, capture
                a shift, disconnect and replay once. Verify the attendance ledger and retire the
                test user before live use.
              </p>
              <button
                type="button"
                disabled={!result.every((x) => x.check === 'Pass' && !!x.model) || busy}
                onClick={() =>
                  sheetDownload(
                    'LadyLynx POS simulated compatibility certificate',
                    [...new Set(result.map((x) => x.model ?? ''))].map((model) => ({
                      issuer: 'LadyLynx POS',
                      scope: 'Virtual interface only · physical commissioning pending',
                      model,
                      generated: new Date().toISOString(),
                      passed: String(result.filter((x) => x.model === model).length),
                      scenarios: result
                        .filter((x) => x.model === model)
                        .map((x) => x.scenario)
                        .join(', '),
                      hardware: 'Untested',
                      reviewer: '________________',
                      signature: '________________',
                    })),
                    'xlsx',
                  )
                }
              >
                Download simulation certificate
              </button>
            </section>
          )}
          <div style={{ maxHeight: 420, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  {Object.keys(result[0] ?? {}).map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.map((r, i) => (
                  <tr key={i}>
                    {Object.values(r).map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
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
