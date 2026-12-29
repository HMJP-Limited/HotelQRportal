import { useState, useEffect, Fragment, type FormEvent } from 'react';
import { Users, RefreshCw, ChevronRight, ClipboardCheck, Search, LockKeyhole } from 'lucide-react';
import './people.css';

type Fields = Record<string, string>;
type Field = {
  key: string;
  type: string;
  initial?: string;
  choices?: [string, string][];
  options?: string[];
  optional: boolean;
};
type Form = { kind: string; title: string; area: string; description: string; fields: Field[] };
type Item = {
  id: string;
  kind: string;
  title: string;
  area: string;
  fields: Fields;
  created: string;
  decision: string | null;
  canReview: boolean;
  submittedBy: string;
  reviewedBy: string;
  reason: string;
  comment?: string;
  lines?: { number: string; details: Fields }[];
};
type State = {
  today: string;
  personal: Fields[];
  summary?: Fields;
  audit?: Fields[];
  balances: { number: string; type: string; days: number }[];
  records: Item[];
  forms: Form[];
};
const labels: Fields = {
  number: 'Staff number',
  login: 'Linked staff account',
  end: 'Through',
  start: 'Effective from',
  code: 'Grade code',
  other: 'Other fixed pay',
  floor: 'Band minimum',
  ceiling: 'Band maximum',
  employeeRate: 'Employee pension %',
  employerRate: 'Employer pension %',
  coverRate: 'Employer health %',
  healthRate: 'Employee health %',
  trainingRate: 'ITF %',
  housingRate: 'NHF %',
  compensationRate: 'NSITF %',
  minimum: 'Monthly minimum (NGN)',
  verifiedThrough: 'Next verification',
  percent: 'Pension rate % (otherwise 0)',
  reference: 'Evidence or case reference',
  taxId: 'Tax ID',
  rsa: 'RSA PIN',
  pfa: 'Pension administrator',
  period: 'Pay month',
  annual: 'Annual PAYE',
  chargeable: 'Annual chargeable income',
  rent: 'Annual eligible rent',
  value: 'Amount (NGN)',
  allocation: 'Cost allocation reference',
  providerLines: 'Provider results',
  payDay: 'Payday (1–31)',
  preview: 'Monthly preview',
  statements: 'Private preview slips',
};
const label = (k: string) =>
  labels[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());
const display = (v: string) =>
  /^\d+\.\d\d$/.test(v) ? Number(v).toLocaleString('en-NG', { minimumFractionDigits: 2 }) : v;
function Facts({ fields }: { fields: Fields }) {
  return (
    <dl>
      {Object.entries(fields).map(([k, v]) => (
        <div key={k}>
          <dt>{label(k)}</dt>
          <dd>{display(v) || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
function Input({ f }: { f: Field }) {
  const opts = f.choices ?? f.options?.map((x) => [x, x]);
  const common = { name: f.key, required: !f.optional, defaultValue: f.initial ?? '' };
  return (
    <label>
      {label(f.key)}
      {f.optional ? ' (optional)' : ''}
      {opts ? (
        <select {...common}>
          <option value="">{opts.length ? 'Select…' : 'No eligible records'}</option>
          {opts.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      ) : f.type === 'textarea' ? (
        <textarea rows={5} maxLength={12000} {...common} />
      ) : (
        <input
          {...common}
          type={f.type}
          min={f.type === 'number' ? 0 : undefined}
          maxLength={180}
          step={f.type === 'number' ? '0.01' : undefined}
        />
      )}
    </label>
  );
}
function Breakdown({ item }: { item: Item }) {
  const lines = item.lines;
  if (!lines) return null;
  const sum = (...names: string[]) =>
    lines.reduce(
      (n, line) => n + names.reduce((a, k) => a + Math.round(Number(line.details[k]) * 100), 0),
      0,
    );
  const ledger = [
    ['Salary expense', sum('gross'), 0],
    ['Employer contributions', sum('employerCost') - sum('gross'), 0],
    ['Net payable', 0, sum('net')],
    ['PAYE', 0, sum('paye')],
    ['Pensions', 0, sum('employeePension', 'employerPension')],
    ['Housing and health', 0, sum('nhf', 'health', 'employerHealth')],
    ['NSITF and ITF', 0, sum('nsitf', 'itf')],
    ['Other deductions', 0, sum('recovery')],
  ] as const;
  const keys = ['gross', 'deductions', 'net', 'employerCost'];
  return (
    <div className="pp-scroll">
      <h3>NGN · Parallel run</h3>
      <details>
        <summary>Journal preview · no postings</summary>
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Debit</th>
              <th>Credit</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map(([name, d, c]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{display((d / 100).toFixed(2))}</td>
                <td>{display((c / 100).toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <table>
        <thead>
          <tr>
            <th>Staff number</th>
            {keys.map((k) => (
              <th key={k}>{label(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((x) => (
            <tr key={x.number}>
              <td>{x.number}</td>
              {keys.map((k) => (
                <td key={k}>{display(x.details[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            {keys.map((k) => (
              <th key={k}>
                {display(
                  (
                    lines.reduce((n, x) => n + Math.round(Number(x.details[k]) * 100), 0) / 100
                  ).toFixed(2),
                )}
              </th>
            ))}
          </tr>
        </tfoot>
      </table>
      {lines.map((x) => (
        <details key={x.number}>
          <summary>{x.number} · View calculation</summary>
          <Facts fields={x.details} />
        </details>
      ))}
    </div>
  );
}
export function People({
  property,
  api,
  admin = false,
}: {
  property: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
  admin?: boolean;
}) {
  const url = '/api/v1/staff/hotel-controls/' + property + '/people';
  const [state, set] = useState<State>(),
    [epoch, reload] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [area, choose] = useState(admin ? 'QR Admin' : 'Overview'),
    [edit, editForm] = useState(''),
    [open, view] = useState(''),
    [q, search] = useState(''),
    [message, notify] = useState('');
  useEffect(() => {
    let live = true;
    set(undefined);
    fail('');
    api<State>(url, { cache: 'no-store' })
      .then((data) => {
        if (live) set(data);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [url, epoch, api]);
  function reset() {
    reload((n) => n + 1);
    editForm('');
    view('');
    search('');
  }
  async function submit(e: FormEvent<HTMLFormElement>, kind: string, id?: string) {
    e.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Fields;
    const reason = fields.reason;
    delete fields.reason;
    wait(true);
    fail('');
    notify('');
    try {
      await api(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          kind,
          reason,
          fields: id ? { id } : fields,
        }),
      });
      reset();
      notify(id ? 'Review recorded.' : 'Submitted for independent review.');
    } catch (ex) {
      fail((ex as Error).message);
    } finally {
      wait(false);
    }
  }
  const records = state?.records ?? [],
    forms = state?.forms ?? [];
  const pending = records.filter((r) => r.canReview);
  const areas = Array.from(
    new Set(['Overview', 'Reviews', ...forms.map((x) => x.area), ...records.map((x) => x.area)]),
  );
  const shown = (
    area === 'Reviews' ? pending : records.filter((r) => area === 'Overview' || area === r.area)
  ).filter((r) =>
    [r.title, ...Object.values(r.fields), r.decision || 'Pending']
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const form = forms.find((f) => f.kind === edit);
  const reason = (
    <label>
      Reason or review note
      <input required name="reason" minLength={5} maxLength={300} />
    </label>
  );
  const overdue = records.filter(
    (r, index) =>
      !records
        .slice(0, index)
        .some(
          (x) =>
            x.decision === 'Approved' &&
            x.kind === 'Profile' &&
            x.fields.employee === (r.fields.number || r.fields.employee) &&
            ['Employee', 'Profile'].includes(r.kind),
        ) &&
      r.decision === 'Approved' &&
      (r.fields.verifiedThrough || r.fields.deadline) < (state?.today ?? '') &&
      !records.some(
        (x) => x.kind === 'Filing' && x.fields.calendar === r.id && x.decision === 'Approved',
      ),
  );
  return (
    <div className="pp-module">
      <div className="pp-heading">
        <div>
          <small>
            <LockKeyhole size={14} /> Private workspace · NGN
          </small>
          <h1>People &amp; Payroll</h1>
        </div>
        <button disabled={busy} onClick={reset}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      <p className="pp-preview">
        Parallel testing only · Annualised estimates. No bank transfers or statutory filings. Use
        secure references for supporting documents.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!state && !error && <p>Loading your workspace…</p>}
      {state && (
        <>
          <nav aria-label="People and payroll">
            {areas.map((a) => (
              <button
                key={a}
                aria-pressed={a === area}
                onClick={() => {
                  choose(a);
                  editForm('');
                  search('');
                  view('');
                  notify('');
                }}
              >
                {a}
                {a === 'Reviews' ? ' (' + pending.length + ')' : ''}
              </button>
            ))}
          </nav>
          {area === 'Overview' && (
            <div className="pp-metrics">
              <button onClick={() => choose('Reviews')}>
                <ClipboardCheck />
                Awaiting my review<strong>{pending.length}</strong>
              </button>
              <div>
                <Users />
                Approved files in view
                <strong>
                  {records.filter((x) => x.kind === 'Employee' && x.decision === 'Approved').length}
                </strong>
              </div>
              <div>
                Past review dates<strong>{overdue.length}</strong>
              </div>
            </div>
          )}
          {area === 'Overview' && state.summary && (
            <details open>
              <summary>Staffing and labour costs · latest reconciled preview</summary>
              <Facts fields={state.summary} />
            </details>
          )}
          {area === 'Overview' && overdue.length > 0 && (
            <details>
              <summary>Review dates that have passed</summary>
              {overdue.map((r) => (
                <p key={r.id}>
                  {r.title} · {r.fields.number || r.fields.employee || r.fields.scheme} ·{' '}
                  {r.fields.verifiedThrough || r.fields.deadline}
                </p>
              ))}
            </details>
          )}
          {area === 'Overview' && state.audit && (
            <details>
              <summary>Access log · 50 most recent events</summary>
              {state.audit.map((row, i) => (
                <p key={i}>
                  {row.recorded} · {row.actor} · {row.action}
                </p>
              ))}
            </details>
          )}
          {area === 'Self service' && (
            <>
              <h2>My payroll previews</h2>
              {!state.personal.length && <p>No reconciled previews available.</p>}
              {state.personal.map((x) => (
                <details key={x.period}>
                  <summary>
                    {x.period} · Estimated net NGN {display(x.net)}
                  </summary>
                  <Facts fields={x} />
                </details>
              ))}
            </>
          )}
          {['Self service', 'Attendance'].includes(area) &&
            state.balances.map((x) => (
              <p key={x.number + x.type}>
                {x.number} · {x.type} · {x.days} days remaining
              </p>
            ))}
          {area !== 'Overview' && area !== 'Reviews' && (
            <div className="pp-actions">
              {forms
                .filter((x) => area === x.area)
                .map((x) => (
                  <button
                    key={x.kind}
                    aria-pressed={edit === x.kind}
                    onClick={() => editForm(edit === x.kind ? '' : x.kind)}
                  >
                    {x.title}
                    <ChevronRight size={15} />
                  </button>
                ))}
            </div>
          )}
          {form && (
            <form key={edit} autoComplete="off" onSubmit={(e) => submit(e, edit)}>
              <h2>{form.title}</h2>
              <p>{form.description}</p>
              <div className="pp-fields">
                {form.fields.map((f) => (
                  <Input key={f.key} f={f} />
                ))}
                {reason}
              </div>
              <div className="pp-actions">
                <button className="pp-primary" disabled={busy}>
                  Submit for review
                </button>
                <button type="button" onClick={() => editForm('')}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="pp-heading">
            <h2>
              {area === 'Reviews' ? 'Independent reviews' : 'Records'} · {shown.length}
            </h2>
            <label className="pp-search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search records"
                placeholder="Find a record"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </div>
          <div className="pp-scroll">
            <table>
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Record</th>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>{new Date(r.created).toLocaleDateString('en-GB')}</td>
                      <td>
                        <b>{r.title}</b>
                      </td>
                      <td>
                        {r.fields.number ||
                          r.fields.employee ||
                          r.fields.period ||
                          r.fields.code ||
                          r.fields.reference}
                      </td>
                      <td>
                        <span data-status={r.decision || 'Pending'}>{r.decision || 'Pending'}</span>
                      </td>
                      <td>
                        <button
                          aria-expanded={open === r.id}
                          onClick={() => view(open === r.id ? '' : r.id)}
                        >
                          {open === r.id ? 'Close' : r.canReview ? 'Review' : 'View'}
                        </button>
                      </td>
                    </tr>
                    {open === r.id && (
                      <tr>
                        <td colSpan={5}>
                          <Facts
                            fields={{
                              ...r.fields,
                              submittedBy: r.submittedBy,
                              reviewedBy: r.reviewedBy,
                              reason: r.reason,
                              review: r.comment ?? '',
                            }}
                          />
                          <Breakdown item={r} />
                          {r.canReview && (
                            <form
                              onSubmit={(e) =>
                                submit(
                                  e,
                                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ||
                                    'Decline',
                                  r.id,
                                )
                              }
                            >
                              {reason}
                              <div className="pp-actions">
                                <button value="Approve" disabled={busy} className="pp-primary">
                                  Approve
                                </button>
                                <button value="Decline" disabled={busy}>
                                  Decline
                                </button>
                              </div>
                            </form>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {!shown.length && (
              <p>
                {area === 'Reviews'
                  ? 'No records awaiting your review.'
                  : 'No matching records. Select an available task to get started.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
