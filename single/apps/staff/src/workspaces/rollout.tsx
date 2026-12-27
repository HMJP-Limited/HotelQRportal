import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { CheckCircle2, Clock, RefreshCw, FileDown, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import './rollout.css';
type Row = { id: string; name: string; values: string[] };
type Area = 'accounts' | 'stock';
type Action = Area | 'start' | 'certify' | 'approve' | 'return' | 'activate';
type Report = {
  name: string;
  access: Record<Area | 'manage' | 'financial' | 'owner', boolean>;
  devices?: {
    id: string;
    name: string;
    platform: string;
    version: string | null;
    target: string | null;
    seen: string | null;
    action: string;
  }[];
  deployment?: Array<{
    platform: string;
    tracked: number;
    assigned: number;
    verified: number;
    waiting: number;
    issues: number;
    stale: number;
    enrolling: number;
  }>;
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
  effective?: string;
  certification: null | {
    certificateId: string | null;
    periodDays?: Report['days'];
    proof: null | {
      from: string;
      through: string;
      version: string;
      status: string;
      entries: number;
      dueMinor: string;
      unmatched: number;
      blockers: [string, number][];
      signers: { action: string; name: string; at: string; note: string }[];
    };
    certified: boolean;
    approved: boolean;
    canCertify: boolean;
    canApprove: boolean;
    canReturn: boolean;
    canActivate: boolean;
    totals: Row[];
    statement: {
      account: string;
      category: string;
      balance: string;
      verified: boolean;
      mapping?: { code: string };
    }[];
  };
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
  confirmation?: string;
  action: Action;
  reference: string;
  values: { id: string; amounts: string[] }[];
  through: string;
  version: string;
};
const columns = { accounts: ['Net cash', 'POS', 'Transfer', 'Other receipts'], stock: ['Units'] };
const format = (n: string) => Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 });
export function Rollout({
  go,
  p,
  user,
  finance,
  approval,
}: {
  go: (page: string, record?: string) => void;
  approval: boolean;
  p: string;
  user: string;
  finance: boolean;
}) {
  const [exporting, setExporting] = useState(false);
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
  const submit = (
    action: Action,
    reference: string,
    values: Input['values'] = [],
    confirmation?: string,
  ) => {
    notify('');
    save.mutate({ action, reference, values, confirmation, through: r.end, version: r.version });
  };
  const actions: { action: Action; caption: string; hint: string }[] = [];
  const c = r.certification;
  const proof = c?.proof;
  const verified = r.gates.filter(([, ok]) => ok).length;
  const state = r.active
    ? 'Production active'
    : c?.approved
      ? 'Awaiting activation'
      : c?.certified
        ? 'Awaiting management'
        : r.ready
          ? 'Ready for certification'
          : 'Preparation incomplete';
  const due = proof
    ? (Number(proof.dueMinor) / 100).toLocaleString('en-GB', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : '';
  async function download() {
    if (!r || !c || !proof || exporting) return;
    setExporting(true);
    try {
      const { saveA4 } = await import('../features/a4-report.js');
      notify(
        (await saveA4({
          hotel: r.name,
          zone: r.zone,
          name: 'readiness-' + proof.from + '-' + proof.through,
          title: r.active ? 'Production activation record' : 'Production readiness review',
          description: proof.from + ' – ' + proof.through + '  ·  ' + state + '  ·  ' + r.currency,
          sections: [
            {
              title: 'Certification record',
              headers: ['Evidence', 'Result'],
              widths: [1, 3],
              rows: [
                ['Certificate revision', c.certificateId || 'No current certificate'],
                ['Activation', r.effective || 'Pending'],
                [
                  'Financial review',
                  proof.status +
                    ' · ' +
                    proof.entries +
                    ' entries · ' +
                    r.currency +
                    ' ' +
                    due +
                    ' due',
                ],
                ['Statement revision', proof.version],
                ...c.totals.map((t) => [t.name, t.values[0]]),
              ],
            },
            {
              title: 'Checks',
              headers: ['Control', 'Result'],
              widths: [4, 1],
              rows: r.gates.map(([a, ok]) => [a, ok ? 'Verified' : 'Pending']),
            },
            {
              title: 'Current device checks · last 24 hours',
              headers: [
                'Platform',
                'Approved',
                'Assigned',
                'Confirmed',
                'Waiting',
                'Stale',
                'Review',
                'Enrolling',
              ],
              widths: [2, 1, 1, 1, 1, 1, 1, 1],
              rows: (r.deployment ?? []).map((d) =>
                [
                  d.platform,
                  d.tracked,
                  d.assigned,
                  d.verified,
                  d.waiting,
                  d.stale,
                  d.issues,
                  d.enrolling,
                ].map(String),
              ),
            },
            {
              title: 'Parallel operations',
              headers: ['Hotel date', 'Accounts', 'Stock'],
              widths: [2, 1, 1],
              rows: (c.periodDays || r.days).map((d) => [
                d.day,
                d.accountsOK ? 'Matched' : 'Pending',
                d.stockOK ? 'Matched' : 'Pending',
              ]),
            },
            ...(proof.blockers.length
              ? [
                  {
                    title: 'Statement exceptions',
                    headers: ['Check', 'Count'],
                    widths: [4, 1],
                    rows: proof.blockers,
                  },
                ]
              : []),
            {
              title: 'Recorded decisions · prior decisions may have been superseded',
              headers: ['Action', 'Staff', 'Hotel time', 'Reference'],
              widths: [1, 1.5, 1.5, 2],
              rows: [
                ...proof.signers.map((x) => [
                  'Statement ' + x.action,
                  x.name,
                  new Date(x.at).toLocaleString('en-GB', { timeZone: r.zone }),
                  x.note,
                ]),
                ...r.entries
                  .filter((e) => !e.code.includes('/'))
                  .map((e) => [
                    e.code,
                    e.name,
                    new Date(e.at).toLocaleString('en-GB', { timeZone: r.zone }),
                    e.reference,
                  ]),
              ],
            },
            {
              title: 'Trial balance · ' + r.currency,
              headers: ['Ledger account', 'Mapping', 'Balance', 'Verified'],
              widths: [3, 2, 2, 1],
              rows: c.statement.map((a) => [
                a.account,
                a.mapping?.code || 'Unmapped',
                format(String(Number(a.balance) / 100)),
                a.verified ? 'Yes' : 'Pending',
              ]),
            },
          ],
        })) || 'PDF prepared.',
      );
    } catch {
      notify('Could not prepare the readiness PDF. Refresh and try again.');
    } finally {
      setExporting(false);
    }
  }
  if (approval && c?.canApprove)
    actions.push({
      action: 'approve',
      caption: 'Management sign-off',
      hint: 'Confirm the signed trial balance, bank reconciliation, physical counts, supplier and customer balances, cash floats and independent registers. Use the management approval reference.',
    });
  if (approval && c?.canActivate)
    actions.push({
      action: 'activate',
      caption: 'Activate production',
      hint: 'This permanently seals opening entries and requires verified period closes. New deliveries use receipts. Corrections require approval. This does not deploy terminals or change payment settings.',
    });
  if (approval && c?.canReturn)
    actions.push({
      action: 'return',
      caption: 'Return for correction',
      hint: 'Explain the discrepancy. Certification and management approval must be repeated.',
    });
  if (!approval && !r.started && r.access.manage)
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
          <h1>{approval ? 'Opening certification' : 'Parallel operations'}</h1>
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
        {approval && proof && (
          <button disabled={!canEdit || exporting} onClick={download}>
            <FileDown size={16} />
            {exporting ? 'Preparing PDF…' : 'Readiness PDF'}
          </button>
        )}
        <button disabled={!canEdit} onClick={() => void query.refetch()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <div className="run-status">
        <b>
          {r.active
            ? 'Production active · ' + r.effective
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
      {approval && proof && (
        <section className="run-proof">
          <div className="run-row">
            <div>
              <small>
                {proof.from} – {proof.through} ·{' '}
                {r.active ? 'Activation record' : 'Seven-day review'}
              </small>
              <h2>{state}</h2>
            </div>
            <button
              disabled={!canEdit}
              onClick={() => go('financial-statements', proof.from + '_' + proof.through)}
            >
              Review statements <ArrowRight size={16} />
            </button>
          </div>
          {r.deployment && (
            <section className="run-gates" aria-label="Current device checks">
              <h3>Device checks · last 24 hours</h3>
              <p>
                Confirmed devices reported their assigned version in the last day. Stale devices may
                also be waiting. Check pauses, failures and recoveries in QR Admin. Device checks
                are separate from financial sign-off.
              </p>
              {!!r.devices?.length && (
                <details>
                  <summary>Check individual devices · {r.devices.length}</summary>
                  {r.devices.map((d) => (
                    <p key={d.id}>
                      <strong>
                        {d.name} · {d.platform}
                      </strong>{' '}
                      · {d.version ?? 'Unknown'} → {d.target ?? 'Unassigned'} ·{' '}
                      {d.seen ? new Date(d.seen).toLocaleString() : 'Never seen'}
                      <br />
                      {d.action}
                    </p>
                  ))}
                </details>
              )}
              {!r.deployment.length && <p>No approved or pending devices.</p>}
              {r.deployment.map((d) => (
                <div key={d.platform}>
                  <strong>
                    {d.platform} · {d.verified} of {d.assigned} confirmed
                  </strong>
                  <p>
                    {d.tracked} approved · {d.enrolling} pending approval · {d.waiting} waiting ·{' '}
                    {d.stale} stale · {d.issues} for review
                  </p>
                </div>
              ))}
            </section>
          )}
          <div className="run-measures">
            <div>
              Readiness checks
              <strong>
                {verified} / {r.gates.length}
              </strong>
              <progress aria-label="Verified checks" value={verified} max={r.gates.length} />
            </div>
            <div>
              Financial review<strong>{proof.status}</strong>
              {proof.entries} journal entries
            </div>
            <div>
              Customer balance
              <strong>
                {r.currency} {due}
              </strong>
              For orders in this period
            </div>
            <div>
              Unmatched allocations<strong>{proof.unmatched}</strong>Review original payment
              evidence
            </div>
          </div>
          {proof.blockers.length > 0 && (
            <details open>
              <summary>Resolve {proof.blockers.length} financial checks before approval</summary>
              <div className="run-gates">
                {proof.blockers.map(([a, n]) => (
                  <div key={a}>
                    <Clock size={16} />
                    <span>{a}</span>
                    <strong>{n}</strong>
                  </div>
                ))}
              </div>
            </details>
          )}
          {proof.status === 'Changed' && (
            <p>
              Evidence or signing authority changed. Submit the updated statements for a fresh
              review.
            </p>
          )}
          {proof.signers.map((x) => (
            <p key={x.action}>
              {x.action === 'approve' ? 'Approved' : 'Submitted'} by {x.name} ·{' '}
              {new Date(x.at).toLocaleString('en-GB', { timeZone: r.zone })}
            </p>
          ))}
          {c.certificateId && <p>Certificate revision · {c.certificateId}</p>}
          {!r.active && (
            <p>
              Complete the checks below, then have Accounts submit the seven-day statements for
              independent approval. Publishing a desktop update leaves these decisions unchanged.
            </p>
          )}
        </section>
      )}
      {approval && c ? (
        <section>
          <h2>Production approval</h2>
          <p>
            Certification requires the last seven completed hotel days and three different people. A
            change to the evidence before activation requires a fresh review.
          </p>
          <div className="run-gates">
            {(
              [
                ['1 · Accountant certification', c.certified],
                ['2 · Management sign-off', c.approved],
                ['3 · Super admin activation', r.active],
              ] as const
            ).map(([text, done]) => (
              <div key={text} data-pass={done}>
                {done ? <CheckCircle2 size={18} /> : <Clock size={18} />} {text}
                <strong>{done ? 'Signed' : 'Pending'}</strong>
              </div>
            ))}
          </div>
          <h2>{r.active ? 'Certified balances' : 'Trial balance for review'}</h2>
          <div className="run-table">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Mapping</th>
                  <th>Debit</th>
                  <th>Credit</th>
                  <th>Verified</th>
                </tr>
              </thead>
              <tbody>
                {c.statement.map((a) => (
                  <tr key={a.account}>
                    <td>{a.account}</td>
                    <td>{a.mapping?.code || 'Unmapped'}</td>
                    <td>{Number(a.balance) > 0 ? format(String(Number(a.balance) / 100)) : '—'}</td>
                    <td>
                      {Number(a.balance) < 0 ? format(String(-Number(a.balance) / 100)) : '—'}
                    </td>
                    <td>{a.verified ? 'Yes' : 'Pending'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.totals.map((row) => (
            <p key={row.id}>
              {row.name} · {r.currency} {format(row.values[0])}
            </p>
          ))}
          {c.canCertify && (
            <Certify key={r.version} disabled={!canEdit} rows={c.totals} submit={submit} />
          )}
          {!r.active && !r.ready && (
            <p>
              Resolve the checks below. Complete comparisons in Parallel operations and return to
              the last completed hotel day.
            </p>
          )}
        </section>
      ) : (
        <p>
          Compare independent records with LadyLynx POS. Recording checks never posts a second sale,
          payment or inventory movement.
        </p>
      )}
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
      {!approval &&
        r.allowed &&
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
type Submit = (
  action: Action,
  ref: string,
  values?: Input['values'],
  confirmation?: string,
) => void;
function Certify({ rows, disabled, submit }: { rows: Row[]; disabled: boolean; submit: Submit }) {
  const [entries, set] = useState<Record<string, string>>({});
  const matches = rows.every(
    (r) =>
      /^\d{1,12}(\.\d{1,2})?$/.test(entries[r.id] || '') &&
      Number(entries[r.id]) === Number(r.values[0]),
  );
  return (
    <>
      <div className="run-row">
        {rows.map((r) => (
          <label key={r.id}>
            {r.name}
            <br />
            <input
              inputMode="decimal"
              placeholder="Signed amount"
              value={entries[r.id] || ''}
              onChange={(e) => set({ ...entries, [r.id]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {matches ? (
        <Confirm
          action="certify"
          caption="Certify opening balances"
          hint="Confirm the signed opening journal and inventory valuation. Attach the reference of your reconciliation pack."
          values={rows.map((r) => ({ id: r.id, amounts: [entries[r.id]] }))}
          disabled={disabled}
          submit={submit}
        />
      ) : (
        <p>Both independently entered amounts must match the records before certification.</p>
      )}
    </>
  );
}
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
  const [phrase, type] = useState('');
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
        {action === 'activate' && (
          <label>
            Type ACTIVATE{' '}
            <input
              value={phrase}
              onChange={(e) => {
                type(e.target.value);
                check(false);
              }}
            />
          </label>
        )}
        <label>
          <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} /> I
          have reviewed these records
        </label>
        <button
          className="run-cta"
          disabled={
            disabled ||
            (action === 'activate' && phrase !== 'ACTIVATE') ||
            !confirmed ||
            ref.trim().length < 5
          }
          onClick={() => submit(action, ref, values, action === 'activate' ? phrase : undefined)}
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
