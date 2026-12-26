import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { CheckCircle2, Clock, RefreshCw, FileDown, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import './rollout.css';
type Row = { id: string; name: string; values: string[] };
type Area = 'accounts' | 'stock';
type Action = Area | 'start';
type Report = {
  access: Record<Area | 'manage' | 'financial' | 'owner', boolean>;
  today: string;
  end: string;
  zone: string;
  currency: string;
  version: string;
  ready: boolean;
  active: boolean;
  allowed: boolean;
  started?: string;
  opening: string | null;
  gates: [string, boolean][];
  gaps: string[][];
  days: {
    day: string;
    signed: boolean;
    clear: boolean;
    counted: boolean;
    accountsOK: boolean;
    stockOK: boolean;
  }[];
  exceptions: {
    name: string;
    status: string;
    pending: number;
    unmatched: number;
    variance: number;
    issues: number;
  }[];
  accounts: Row[];
  stock: Row[];
  entries: {
    at: string;
    code: string;
    name: string;
    reference: string;
    revision: number;
    differences?: string;
    evidence?: (Row & { amounts: string[] })[];
  }[];
};
type Input = {
  action: Action;
  reference: string;
  values: { id: string; amounts: string[] }[];
  through: string;
  version: string;
};
const columns = { accounts: ['Net cash', 'POS', 'Transfer', 'Other receipts'], stock: ['Units'] };
const format = (n: string) => Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 });
export function Rollout({ p, user, finance }: { p: string; user: string; finance: boolean }) {
  const [through, date] = useState('');
  const [message, notify] = useState('');
  const path = '/api/v1/staff/hotel-controls/' + p + '/rollout';
  const query = useQuery({
    queryKey: ['rollout', p, user, through],
    queryFn: () => api<Report>(path + (through ? '?through=' + through : '')),
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (input: Input) => api(path, { method: 'POST', body: JSON.stringify(input) }),
    retry: false,
    networkMode: 'always',
    onSuccess: async (_, input) => {
      if (input.action === 'start') date(query.data!.today);
      await query.refetch();
      notify('Recorded. Review the checks and history below.');
    },
  });
  const r = query.data;
  if (!r || query.isError)
    return (
      <main className="run">
        <p>
          {query.isError
            ? 'Unable to load the hotel controls. Check your access and connection.'
            : 'Checking hotel records…'}
        </p>
        <button onClick={() => void query.refetch()}>Retry</button>
      </main>
    );
  const last = r.days[r.days.length - 1];
  const financial = r.access.financial;
  const canEdit = !save.isPending && !query.isFetching;
  const submit = (action: Action, reference: string, values: Input['values'] = []) => {
    notify('');
    save.mutate({ action, reference, values, through: r.end, version: r.version });
  };
  const actions: { action: Action; caption: string; hint: string }[] = [];
  if (!r.started && r.access.manage)
    actions.push({
      action: 'start',
      caption: 'Start parallel run',
      hint: 'Begin today. Keep independent cash sheets and physical counts for each hotel day. This does not change orders or stock.',
    });
  return (
    <main className="run">
      <div className="run-row">
        <div>
          <small>
            ENTIRE HOTEL · {r.zone} · {r.currency}
          </small>
          <h1>Parallel operations</h1>
        </div>
        <input
          aria-label="Through date"
          type="date"
          value={r.end}
          max={r.today}
          disabled={!canEdit}
          onChange={(e) => {
            date(e.target.value);
            notify('');
            save.reset();
          }}
        />
        <button disabled={!canEdit} onClick={() => void query.refetch()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <div className="run-status">
        <b>
          {r.active
            ? 'Production active'
            : r.started
              ? 'Parallel since ' + r.started
              : 'Preparation'}
        </b>
        <span>
          {r.days.filter((d) => d.stockOK && (!financial || d.accountsOK)).length} / 7 verified days
        </span>
        {r.opening !== null && (
          <span>
            Opening journal · {r.currency} {format(r.opening)}
          </span>
        )}
      </div>
      <p>
        Compare independent records with HotelQR. Recording checks never posts a second sale,
        payment or inventory movement.
      </p>
      <section>
        <h2>Readiness</h2>
        <div className="run-gates">
          {r.gates.map(([name, ok]) => (
            <div key={name} data-pass={ok}>
              {ok ? <CheckCircle2 size={19} /> : <Clock size={19} />}
              <span>{name}</span>
              <strong>{ok ? 'Verified' : 'Pending'}</strong>
            </div>
          ))}
        </div>
        {r.gaps.length > 0 && (
          <details>
            <summary>{r.gaps.length} inventory gaps</summary>
            {r.gaps.map((x, i) => (
              <p key={i}>{x.join(' · ')}</p>
            ))}
          </details>
        )}
      </section>
      <section>
        <h2>Daily checks</h2>
        <div className="run-week">
          {r.days.map((d) => (
            <button
              key={d.day}
              disabled={!canEdit}
              aria-pressed={d.day === r.end}
              onClick={() => {
                date(d.day);
                notify('');
                save.reset();
              }}
            >
              <b>{d.day.slice(5)}</b>
              {financial && (
                <span>
                  Books ·{' '}
                  {d.accountsOK
                    ? 'Verified'
                    : d.signed
                      ? 'Compare'
                      : d.clear
                        ? 'Sign day'
                        : 'Review'}
                </span>
              )}
              <span>Stock · {d.stockOK ? 'Verified' : d.counted ? 'Compare' : 'Count'}</span>
            </button>
          ))}
        </div>
        {financial && (
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  {[
                    'Outlet',
                    'Business day',
                    'Open orders',
                    'Unmatched',
                    'Till variance*',
                    'Issues',
                  ].map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.exceptions.map((o, i) => (
                  <tr key={i}>
                    <td>{o.name}</td>
                    <td>{o.status}</td>
                    <td>{o.pending}</td>
                    <td>{o.unmatched}</td>
                    <td>{o.variance ? 'Review' : '—'}</td>
                    <td>{o.issues}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              * Review includes open or uncounted tills. Complete daily sign-off in Hotel controls.
            </small>
          </div>
        )}
      </section>
      {actions.map((a) => (
        <Confirm {...a} key={a.action + r.version} disabled={!canEdit} submit={submit} />
      ))}
      {!r.active && r.started && !r.allowed && (
        <p>Choose a date on or after {r.started} to enter checks.</p>
      )}
      {r.allowed &&
        ((finance ? ['accounts', 'stock'] : ['stock', 'accounts']) as Area[])
          .filter((k) => r.access[k])
          .map((k) => (
            <section key={k + r.version}>
              <h2>{k === 'stock' ? 'Physical stock comparison' : 'Receipt comparison'}</h2>
              {k === 'stock' && !last.counted ? (
                <p>
                  Complete and countersign a stock certificate for each tracked location on {r.end}.
                </p>
              ) : (
                <Compare area={k} rows={r[k]} day={r.end} disabled={!canEdit} submit={submit} />
              )}
            </section>
          ))}
      {save.error && <p role="alert">{save.error.message} Refresh and review before retrying.</p>}
      {message && <p role="status">{message}</p>}
      <section>
        <h2>Verification history</h2>
        {!r.entries.length && <p>No checks recorded yet.</p>}
        {r.entries.map((e) => (
          <details key={e.code}>
            <summary>
              {e.code} · {e.name} · {new Date(e.at).toLocaleString('en-GB', { timeZone: r.zone })}{' '}
              {e.differences !== undefined ? ' · ' + e.differences + ' differences' : ''}
            </summary>
            <p>
              Revision {e.revision} · {e.reference}
            </p>
            {e.evidence?.map((row) => (
              <p key={row.id}>
                {row.name} · Independent {row.amounts.join(' / ')} · HotelQR{' '}
                {row.values.join(' / ')}
              </p>
            ))}
          </details>
        ))}
      </section>
    </main>
  );
}
type Submit = (action: Action, ref: string, values?: Input['values']) => void;
function Confirm({
  action,
  caption,
  hint,
  disabled,
  submit,
  values = [],
}: {
  action: Action;
  caption: string;
  hint: string;
  disabled: boolean;
  submit: Submit;
  values?: Input['values'];
}) {
  const [ref, set] = useState('');
  const [confirmed, check] = useState(false);
  return (
    <section>
      <h2>{caption}</h2>
      <p>{hint}</p>
      <div className="run-row">
        <input
          type="text"
          aria-label={caption + ' evidence'}
          placeholder="Evidence reference"
          maxLength={200}
          value={ref}
          onChange={(e) => {
            set(e.target.value);
            check(false);
          }}
        />
        <label>
          <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} /> I
          have reviewed these records
        </label>
        <button
          className="run-cta"
          disabled={disabled || !confirmed || ref.trim().length < 5}
          onClick={() => submit(action, ref, values)}
        >
          {caption}
          <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}
function Compare({
  area,
  rows,
  day,
  disabled,
  submit,
}: {
  area: Area;
  rows: Row[];
  day: string;
  disabled: boolean;
  submit: Submit;
}) {
  const cols = columns[area],
    initial = rows.map((row) => ({ id: row.id, amounts: cols.map(() => '') }));
  const [values, set] = useState(initial);
  const [error, fail] = useState('');
  const [review, show] = useState(false);
  const numeric = area === 'stock' ? /^\d{1,10}$/ : /^-?\d{1,12}(\.\d{1,2})?$/;
  const valid = !!rows.length && values.every((r) => r.amounts.every((v) => numeric.test(v)));
  const header = ['ID', 'Label', ...cols].join(',');
  function template() {
    const text = [
      header,
      ...rows.map((x) =>
        [
          x.id,
          x.name.replace(/[\r\n,"]/g, ' ').replace(/^[=+@-]/, "'"),
          ...cols.map(() => ''),
        ].join(','),
      ),
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = area + '-' + day + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function load(file: File) {
    try {
      if (file.size > 1000000) throw Error();
      const [head, ...lines] = (await file.text())
        .replace(/\r/g, '')
        .replace(/\n+$/, '')
        .split('\n');
      const byId = new Map(
        lines.map((line) => {
          const [id, , ...amounts] = line.split(',');
          return [id, amounts.map((a) => a.trim())];
        }),
      );
      if (head !== header || byId.size !== rows.length || lines.length !== rows.length)
        throw Error();
      const parsed = rows.map(({ id }) => {
        const amounts = byId.get(id);
        if (!amounts || amounts.length !== cols.length || !amounts.every((v) => numeric.test(v)))
          throw Error();
        return { id, amounts };
      });
      set(parsed);
      fail('');
    } catch {
      fail(
        'Check the template, IDs and numeric cells. Include every row exactly once, with no thousands separators. No entries were imported.',
      );
    }
  }
  return (
    <>
      <p>
        Enter every value, including zero. You can also fill out the CSV template and import it for
        review.
      </p>
      {!review && (
        <div className="run-row">
          <button onClick={template}>
            <FileDown size={17} />
            Blank CSV
          </button>
          <input
            type="file"
            aria-label={'Import ' + area}
            accept=".csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void load(file);
              e.target.value = '';
            }}
          />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="run-table">
        <table>
          <thead>
            <tr>
              <th>{area === 'stock' ? 'Location · SKU' : 'Outlet'}</th>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                {values[i].amounts.map((v, j) => (
                  <td key={j}>
                    {review ? (
                      <span data-pass={Number(v) === Number(r.values[j])}>
                        {v} / {r.values[j]} · Δ {format(String(Number(v) - Number(r.values[j])))}
                      </span>
                    ) : (
                      <input
                        aria-label={r.name + ' ' + cols[j]}
                        inputMode="decimal"
                        value={v}
                        onChange={(e) => {
                          const next = structuredClone(values);
                          next[i].amounts[j] = e.target.value;
                          set(next);
                          fail('');
                        }}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button disabled={!!error || !valid || disabled} onClick={() => show(!review)}>
        {review ? 'Edit values' : 'Review comparison'}
      </button>
      {review && (
        <Confirm
          action={area}
          caption="Record comparison"
          hint="Independent / HotelQR · Δ is the difference. Variances remain open for review."
          values={values}
          disabled={disabled}
          submit={submit}
        />
      )}
    </>
  );
}
