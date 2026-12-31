import { useState } from 'react';
export type Row = Record<string, string>;
type Form = { kind: string; title: string };
export type OpenTask = (kind: string, values?: Row) => void;
const steps = [
  ['Policy', 'Tools'],
  ['Employee', 'Profile'],
  ['Employee', 'FileReview'],
  ['Grade', 'Contract'],
  ['ClockRule', 'Balance'],
  ['OpeningTrial', 'ParallelLedger'],
  ['Grant'],
  ['ParallelCheck', 'ParallelSignoff', 'Acceptance'],
];
export function Launch({ rows, forms, open }: { rows: Row[]; forms: Form[]; open: OpenTask }) {
  const [selection, pick] = useState('');
  const current =
    rows.find((r) => r.step === selection) ?? rows.find((r) => r.next !== 'Complete') ?? rows[0];
  if (!current) return null;
  const i = rows.indexOf(current),
    done = rows.filter((r) => r.next === 'Complete').length;
  const ids = steps[i] ?? [];
  return (
    <section className="pp-batch">
      <h2>
        Hotel commissioning · {done} of {rows.length} verified
      </h2>
      <progress aria-label="Verified stages" max={rows.length} value={done} />
      <nav aria-label="Setup stages">
        {rows.map((r, j) => (
          <button
            key={r.step}
            type="button"
            aria-pressed={i === j}
            onClick={() => pick(r.step ?? '')}
          >
            {j + 1}. {r.step} {r.next === 'Complete' ? '✓' : ''}
          </button>
        ))}
      </nav>
      <h3>
        {current.step} · {current.next}
      </h3>
      <p>
        Owner · {current.owner} · Evidence expiry · {current.renew}
      </p>
      <p>
        {
          [
            'Confirm employer identity, currency and enabled payroll rules.',
            'Check employment types and departments on every active file.',
            'Match each person to a unique staff login. Record exceptions for offline staff.',
            'Compare active contracts against approved salary grades.',
            'Check leave balances and clock tolerances against policy.',
            'Reconcile the trial balance with signed opening figures. Retain the reconciliation reference.',
            'Confirm two independent, unexpired reviewers.',
            'Compare each employee and resolve variances before independent sign-off.',
          ][i]
        }
      </p>
      {forms
        .filter((f) => ids.includes(f.kind))
        .map((f) => (
          <button type="button" key={f.kind} onClick={() => open(f.kind)}>
            {f.title}
          </button>
        ))}
      {!forms.some((f) => ids.includes(f.kind)) && (
        <p>Ask the responsible department to supply source evidence.</p>
      )}
      {forms.some((f) => f.kind === 'LaunchStep') && (
        <button
          type="button"
          onClick={() => open('LaunchStep', { launchTask: current.step ?? '' })}
        >
          Record evidence
        </button>
      )}
      {done === rows.length && forms.some((f) => f.kind === 'LaunchControl') && (
        <button type="button" onClick={() => open('LaunchControl')}>
          Review activation
        </button>
      )}
      <button
        type="button"
        disabled={i >= rows.length - 1}
        onClick={() => pick(rows[i + 1]?.step ?? '')}
      >
        Next stage
      </button>
    </section>
  );
}
export function MyDesk({
  forms,
  open,
  rows,
  requests,
}: {
  forms: Form[];
  open: OpenTask;
  rows: Row[];
  requests: string[];
}) {
  return (
    <section className="pp-batch">
      <h2>My HR desk</h2>
      <p>
        Check deadlines and send a dated request for review. Keep account numbers and identity
        documents out of the reference.
      </p>
      {rows.map((r) => (
        <p key={r.item}>
          <strong>{r.item}</strong> · {r.status} · {r.due}
        </p>
      ))}
      {forms.some((f) => f.kind === 'MyContacts') && (
        <button onClick={() => open('MyContacts')}>Update profile</button>
      )}
      {[
        'Document renewal',
        'Employment verification letter',
        'Payslip correction',
        'Payslip acknowledgement',
        'Roster acknowledgement',
        'Policy acknowledgement',
        'Attendance dispute',
        'Missed shift',
      ]
        .filter((x) => requests.includes(x))
        .map((x) => (
          <button key={x} onClick={() => open('Request', { requestType: x })}>
            {x}
          </button>
        ))}
    </section>
  );
}
export function FollowUp({ rows, open }: { rows: Row[]; open: OpenTask }) {
  const [q, set] = useState(''),
    [all, show] = useState(false);
  const list = rows.filter(
    (r) =>
      (all || r.status !== 'Completed') &&
      Object.values(r).join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <section className="pp-batch">
      <h2>Management follow-up · {list.length}</h2>
      <input
        aria-label="Search escalation queue"
        placeholder="Owner, priority or issue"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      <label>
        <input type="checkbox" checked={all} onChange={(e) => show(e.target.checked)} /> Include
        completed
      </label>
      {list.map((r) => (
        <p key={r.code}>
          <strong>
            {r.status} · {r.reason}
          </strong>{' '}
          · {r.priority} · {r.owner} · Due {r.deadline}{' '}
          <button
            type="button"
            onClick={() =>
              open('ActionCase', {
                issueCode: r.code ?? '',
                owner: r.owner === 'Unassigned' ? '' : (r.owner ?? ''),
                securitySeverity: r.priority ?? '',
              })
            }
          >
            Update {r.code}
          </button>
        </p>
      ))}
      <button type="button" onClick={() => open('ActionCase')}>
        Record another issue
      </button>
    </section>
  );
}
const exercises: Record<string, string> = {
  'HR file review':
    'Use two sample employees with the same name. Verify identifiers, expiry warnings and restricted document access.',
  'Accountant parallel payroll':
    'Import a reference pay run. Include offsetting variances and check each exception before signing.',
  'Supervisor attendance':
    'Compare an overnight duty, missing clock-out and overtime request. Check approved minutes before payroll.',
  'Manager operations':
    'Match the signed daily summary to the register. Check both split directions and assign one discrepancy.',
  'Director oversight':
    'Trace a disputed exception to the owner, deadline and independent decision in history.',
  'QR Admin recovery':
    'Review key escrow and backup dates. Record escalation and owner for an overdue drill.',
  'Year-end reconciliation':
    'Match gross, deductions, net and employer cost across the final month and next opening balances.',
  'Transfer interruption':
    'Simulate a lost acknowledgement. Verify the original reference before retry and confirm a single payment.',
  'Backup restore':
    'Restore an encrypted sample to an isolated database. Compare record counts and sign the evidence.',
};
export function Acceptance({ rows, open }: { rows: Row[]; open: OpenTask }) {
  const [team, set] = useState('');
  const selected = team || rows[0]?.serviceTeam,
    list = rows.filter((r) => r.serviceTeam === selected);
  if (!list.length) return null;
  return (
    <section className="pp-batch">
      <h2>Department training and acceptance</h2>
      <progress
        aria-label="Current department checks"
        value={list.filter((r) => r.status === 'Verified').length}
        max={list.length}
      />
      <details>
        <summary>Practice guide · {selected}</summary>
        {list.map((r) => (
          <p key={r.trialArea}>
            <strong>{r.trialArea}</strong> · {r.trialArea && exercises[r.trialArea]}
          </p>
        ))}
      </details>
      <select
        aria-label="Department to verify"
        value={selected}
        onChange={(e) => set(e.target.value)}
      >
        {Array.from(new Set(rows.map((r) => r.serviceTeam))).map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <p>
        {list.filter((r) => r.status === 'Verified').length} of {list.length} current. Rehearse
        using sample records. Compare actual and expected results, attach a signed training
        reference and obtain independent review. Repeat expired tests before activation.
      </p>
      {list.map((r) => (
        <p key={r.trialArea}>
          <strong>{r.trialArea}</strong> · {r.status} · {r.owner} · {r.through}{' '}
          <button
            type="button"
            aria-label={'Record evidence for ' + r.trialArea}
            onClick={() =>
              open('DepartmentTrial', { serviceTeam: selected!, trialArea: r.trialArea! })
            }
          >
            Record evidence
          </button>
        </p>
      ))}
    </section>
  );
}
