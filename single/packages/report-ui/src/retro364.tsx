import { useState } from 'react';
type Values = Record<string, string>;
export function Retro({ run }: { run: (v: Values) => Promise<{ results: Values[] }> }) {
  const [feedback, set] = useState(''),
    [rows, show] = useState<Values[]>([]),
    [busy, wait] = useState(false);
  return (
    <section className="pp-batch">
      <button
        type="button"
        disabled={busy}
        onClick={async (e) => {
          const form = e.currentTarget.form!;
          const data = () => {
            const v = Object.fromEntries(new FormData(form)) as Values;
            delete v.reason;
            return v;
          };
          const input = data();
          show([]);
          wait(true);
          set('Calculating…');
          try {
            const result = await run(input);
            if (JSON.stringify(data()) !== JSON.stringify(input)) {
              set('Inputs changed. Preview again.');
              return;
            }
            set(
              input.period +
                ' · ' +
                input.treatment +
                ' · NGN ' +
                input.value +
                ' · ' +
                input.reference,
            );
            show(result.results);
          } catch (err) {
            set((err as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        Preview arrears or recovery
      </button>
      <p role="status">{feedback}</p>
      {rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>NGN</th>
              <th>Before</th>
              <th>After</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.metric}>
                <th>{r.metric}</th>
                <td>{r.before}</td>
                <td>{r.after}</td>
                <td>{r.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
