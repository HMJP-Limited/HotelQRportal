import { useState } from 'react';

const lessons = [
  [
    'Employee',
    'HR · New employee',
    'Match the staff number and login. Check the supervisor, emergency details, signed contract and effective date before sending the file for review.',
    'Two accounts match the same name.',
    'Choose the first match',
    'Verify the staff number with HR',
  ],
  [
    'Grade',
    'QR Admin · Pay scales',
    'Use a unique grade and step code. Review the base pay and allowances against the approved range before linking dated contracts.',
    'A raise starts next month.',
    'Create a new dated scale',
    'Overwrite historic pay',
  ],
  [
    'Duty',
    'Supervisor · Attendance',
    'Compare the rota and clock events. Check overnight shifts, breaks, missing departures and duplicate events. Keep evidence for exceptions.',
    'A shift has no departure.',
    'Assume the rostered end',
    'Request a verified correction',
  ],
  [
    'ParallelLedger',
    'Accountant · Parallel run',
    'Import one independent row per employee and month. Match gross, pension, PAYE, other deductions, net and employer cost. Resolve every difference before certification.',
    'Net agrees but pension differs.',
    'Reconcile the components',
    'Certify the run',
  ],
  [
    'Rehearsal',
    'Treasury · Interrupted payout',
    'Check available funds and beneficiary verification. Query the original reference after a delay. Reconcile the wallet, bank and employee entry before closing.',
    'A gateway times out.',
    'Send another transfer',
    'Trace the original reference',
  ],
  [
    'Calendar',
    'Compliance · Filing',
    'Check the authority, scheme, period, schedule and payment evidence. Retain the receipt and have a second officer verify the submission.',
    'The portal has no receipt yet.',
    'Track the outstanding receipt',
    'Mark verified',
  ],
  [
    'DepartmentTrial',
    'Department lead · Independent verification',
    'Run the scenarios for your team. Record the owner, dated evidence and expiry. A separate eligible reviewer must check the evidence.',
    'Your own trial is complete.',
    'Approve it yourself',
    'Send it to an independent reviewer',
  ],
  [
    'Acceptance',
    'QR Admin · Recovery',
    'Restore a verified backup in isolation. Compare counts, balances and access controls. Record elapsed time, exceptions and the drill reference.',
    'The restore passes but totals differ.',
    'Investigate before sign-off',
    'Declare recovery complete',
  ],
] as const;

const solution = (key: string) =>
  ['Employee', 'Duty', 'Rehearsal', 'DepartmentTrial'].includes(key) ? 1 : 0;
export function Practice({ kinds }: { kinds: string[] }) {
  const [answers, answer] = useState<Record<string, number>>({});
  const allowed = lessons.filter(([k]) => kinds.includes(k));
  if (!allowed.length) return null;
  return (
    <details className="pp-batch">
      <summary>
        Role practice · {allowed.filter(([k]) => answers[k] === solution(k)).length} of{' '}
        {allowed.length} correct
      </summary>
      <p>Practice only. Answers stay on this page and do not sign off any checks.</p>
      {allowed.map(([key, title, guide, question, ...options]) => {
        const correct = solution(key);
        return (
          <fieldset key={key}>
            <legend>{title}</legend>
            <p>{guide}</p>
            <strong>{question}</strong>
            <div>
              {options.map((option, i) => (
                <button
                  type="button"
                  key={option}
                  aria-pressed={answers[key] === i}
                  onClick={() => answer({ ...answers, [key]: i })}
                >
                  {option}
                </button>
              ))}
            </div>
            <span role="status">
              {answers[key] === undefined
                ? ''
                : answers[key] === correct
                  ? 'Correct'
                  : 'Review the steps and try again'}
            </span>
          </fieldset>
        );
      })}
      <button type="button" onClick={() => answer({})}>
        Restart practice
      </button>
    </details>
  );
}
