import { useState } from 'react';
type Row = {
  kind: string;
  decision: string | null;
  id: string;
  title: string;
  fields: Record<string, string>;
};
type Form = { description?: string; kind: string; title: string; area: string };
const tracks = {
  'Employee onboarding': [
    'Employee',
    'Profile',
    'Contract',
    'Induction',
    'JoinCheck',
    'Declaration',
    'Bank',
    'FileReview',
  ],
  'Pay and allowances': [
    'Policy',
    'Grade',
    'Salary',
    'Premium',
    'DutyPay',
    'WorkRate',
    'Recurring',
    'PayReview',
  ],
  Attendance: [
    'StationKey',
    'ClockDevice',
    'Duty',
    'PublishDuty',
    'Time',
    'AttendanceCase',
    'AttendanceCheck',
  ],
  'Trial payroll': ['ParallelLedger', 'Run', 'ParallelCheck', 'LedgerCheck', 'ParallelSignoff'],
  'Accounts and close': [
    'CostCentre',
    'PayMapping',
    'LedgerCheck',
    'Statement',
    'Reconcile',
    'Remittance',
    'CloseTrial',
    'PayrollClose',
  ],
  'Launch evidence': ['Assurance', 'LaunchStep', 'Acceptance', 'LaunchControl'],
};
type Track = keyof typeof tracks;
const practical: Record<Track, string> = {
  'Employee onboarding':
    'HR · Select one staff file. Verify identity against the source document, match the account, check contract dates and have a second reviewer verify the bank record.',
  'Pay and allowances':
    'Payroll · Match the salary to the approved grade. Inspect override dates and compare shift, service and duty allowances with the signed roster.',
  Attendance:
    'Supervisor · Record a test clock-in and clock-out. Reconnect the kiosk, verify a single interval, then review missed punches and overnight shifts.',
  'Trial payroll':
    'Accountant · Use a closed month. Match the independent register to payslips and the journal. Record each difference and obtain independent review before any live run.',
  'Accounts and close':
    'Finance · Verify opening balances, match settlement references and compare costs by department. Check the closing statement against the next opening and resolve differences.',
  'Launch evidence':
    'QR Admin · Demonstrate an allowed task and a denied task for each role. Restore a backup in isolation and verify counts. Record the reference and an independent reviewer.',
};
export function Commission({
  records,
  forms,
  open,
}: {
  records: Row[];
  forms: Form[];
  open: (form: Form, id: string) => void;
}) {
  const available = (Object.keys(tracks) as Track[]).filter((k) =>
    forms.some((f) => tracks[k].includes(f.kind)),
  );
  const [tab, select] = useState<Track>(),
    [employee, pick] = useState(''),
    [period, month] = useState('');
  if (!available.length) return null;
  const active = tab && available.includes(tab) ? tab : available[0]!,
    personal = active === 'Employee onboarding';
  const people = records.filter((r) => r.kind === 'Employee' && r.decision === 'Approved');
  const tasks = tracks[active].flatMap((kind) => {
    const f = forms.find((v) => v.kind === kind);
    if (!f) return [];
    const rows = records.filter(
      (r) =>
        r.kind === kind &&
        (!personal || !employee || (kind === 'Employee' ? r.id : r.fields.employee) === employee) &&
        (!period ||
          personal ||
          !(r.fields.period || r.fields.payPeriod) ||
          (r.fields.period || r.fields.payPeriod) === period),
    );
    return [
      {
        f,
        approved: rows.filter((r) => r.decision === 'Approved').length,
        pending: rows.filter((r) => !r.decision || r.decision === 'Pending').length,
      },
    ];
  });
  return (
    <details className="pp-batch">
      <summary>Setup assistant · {active}</summary>
      <section aria-label="Workflow readiness">
        <h3>Commissioning status</h3>
        <p>
          Counts reflect all visible files. Select a workflow below for employee or period checks.
        </p>
        <table>
          <thead>
            <tr>
              <th>Workflow</th>
              <th>Steps with approved records</th>
              <th>Open requests</th>
              <th>First gap</th>
            </tr>
          </thead>
          <tbody>
            {available.map((track) => {
              const steps = tracks[track].flatMap((k) => forms.filter((f) => f.kind === k));
              const gaps = steps.filter(
                (f) => !records.some((r) => r.kind === f.kind && r.decision === 'Approved'),
              );
              const pending = records.filter(
                (r) => tracks[track].includes(r.kind) && (!r.decision || r.decision === 'Pending'),
              );
              return (
                <tr key={track}>
                  <td>
                    <button type="button" onClick={() => select(track)}>
                      {track}
                    </button>
                  </td>
                  <td>
                    {steps.length - gaps.length} / {steps.length}
                  </td>
                  <td>{pending.length}</td>
                  <td>{gaps[0]?.title ?? 'Verify evidence'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <label>
        Workflow
        <select
          value={active}
          onChange={(e) => select(available.find((track) => track === e.target.value))}
        >
          {available.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {personal ? (
        <label>
          Employee
          <select value={employee} onChange={(e) => pick(e.target.value)}>
            <option value="">All visible files</option>
            {people.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label>
          Filter dated registers
          <input type="month" value={period} onChange={(e) => month(e.target.value)} />
        </label>
      )}
      <p>
        Counts use visible records. Check dates and evidence before signing. Open a step to review
        the form. Only submission creates a request.
      </p>
      {personal && (
        <p>
          Start with Employee files. For bulk onboarding, select existing accounts, fill missing
          fields and resolve duplicate staff numbers before sending for independent review.
        </p>
      )}
      {active === 'Trial payroll' && (
        <p>
          Enter an independent reference register, compare calculations and investigate each
          variance. Payment dispatch is separate.
        </p>
      )}
      <p>{practical[active]}</p>
      <details>
        <summary>Training guide · {active}</summary>
        <ol>
          {tasks.map(({ f }) => (
            <li key={f.kind}>
              <strong>{f.title}</strong>
              <p>{f.description}</p>
            </li>
          ))}
        </ol>
        <p>
          Use the same employee or period across steps. Attach independent evidence to each request.
          If any step fails, review its history before retrying. Record outstanding issues on the
          checklist and keep the signed copy.
        </p>
      </details>
      <button
        type="button"
        onClick={() => {
          const lines = [
            'LadyLynx POS · Commissioning review',
            active,
            personal
              ? people.find((x) => x.id === employee)?.title || 'All visible staff'
              : period || 'All visible periods',
            new Date().toISOString(),
            practical[active],
            ...tasks.map(
              ({ f }, i) =>
                String(i + 1) +
                '. ' +
                f.title +
                ' · ' +
                (f.description || 'Review evidence before approval.'),
            ),
            'Evidence checklist',
            'Visible records only. Undated setup records apply across periods. Counts do not certify completion.',
            ...tasks.map(
              ({ f, approved, pending }) =>
                '[  ] ' + f.title + ' · ' + approved + ' approved · ' + pending + ' pending',
            ),
            'Exceptions and supporting references ___________________________',
            'I independently checked the marked steps against the evidence above.',
            'Reviewer __________ Signature __________ Date __________',
          ];
          const w = window.open('', '_blank');
          if (w) {
            w.opener = null;
            const style = w.document.createElement('style');
            style.textContent =
              '@page{size:A4;margin:18mm} body{font:11pt/1.45 sans-serif;color:#102843}h1{color:#145d55;font-size:19pt;border-bottom:3px solid #145d55;padding-bottom:8pt}p{break-inside:avoid}h2{font-size:16pt}';
            w.document.head.appendChild(style);
            w.document.title = 'LadyLynx POS · Commissioning review';
            for (const [i, line] of lines.entries()) {
              const el = w.document.createElement(i === 0 ? 'h1' : i === 1 ? 'h2' : 'p');
              el.textContent = line;
              w.document.body.appendChild(el);
            }
            w.print();
          } else {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([lines.join('\n\n')], { type: 'text/plain' }));
            a.download = 'commissioning.txt';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          }
        }}
      >
        Print guide and independent review checklist
      </button>
      <progress value={tasks.filter((x) => x.approved).length} max={tasks.length} />{' '}
      {tasks.filter((x) => x.approved).length} of {tasks.length} steps have approved records
      <table>
        <thead>
          <tr>
            <th>Step</th>
            <th>Approved</th>
            <th>Pending</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map(({ f, approved, pending }, i) => (
            <tr key={f.kind}>
              <td>
                {i + 1}. {f.title}
              </td>
              <td>{approved}</td>
              <td>{pending}</td>
              <td>
                <button
                  type="button"
                  onClick={() => open(f, personal && f.kind !== 'Employee' ? employee : '')}
                >
                  Open {f.title}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
