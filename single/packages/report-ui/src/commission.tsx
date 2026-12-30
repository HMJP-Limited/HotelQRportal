import { useState } from 'react';
type Row = {
  kind: string;
  decision: string | null;
  id: string;
  title: string;
  fields: Record<string, string>;
};
type Form = { kind: string; title: string; area: string };
const tracks: Record<string, string[]> = {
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
export function Commission({
  records,
  forms,
  open,
}: {
  records: Row[];
  forms: Form[];
  open: (form: Form, id: string) => void;
}) {
  const available = Object.keys(tracks).filter((k) =>
    forms.some((f) => tracks[k].includes(f.kind)),
  );
  const [tab, select] = useState(''),
    [employee, pick] = useState(''),
    [period, month] = useState('');
  if (!available.length) return null;
  const active = available.includes(tab) ? tab : available[0],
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
      <label>
        Workflow
        <select value={active} onChange={(e) => select(e.target.value)}>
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
