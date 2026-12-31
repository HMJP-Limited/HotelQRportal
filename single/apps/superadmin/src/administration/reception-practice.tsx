import { useState } from 'react';
const tasks = [
  [
    'Direct arrival or reservation',
    'Match the reference, verify availability and accept the agreed rate',
    'Create a second stay for an existing reservation',
    0,
  ],
  [
    'Guest register',
    'Record consent and check identity before issuing a key',
    'Copy the guest identity into public notes',
    0,
  ],
  [
    'Room 103 awaits inspection',
    'Wait for release, then allocate the verified room',
    'Use the room before safety clearance',
    0,
  ],
  [
    'Advance received',
    'Verify and post the ₦15,000 advance once',
    'Treat a pending transfer as a settled advance',
    -15000,
  ],
  [
    'First night',
    'Post the agreed ₦30,000 room charge',
    'Record an additional deposit as revenue',
    30000,
  ],
  [
    'Move to 104',
    'Verify release and transfer the same stay and folio',
    'Duplicate the stay and advance',
    0,
  ],
  [
    'Extend the stay',
    'Check conflicts and post another ₦30,000 night',
    'Extend past another confirmed arrival',
    30000,
  ],
  [
    'Restaurant and bar',
    'Match tickets, then post ₦7,000 and ₦3,000 once',
    'Repost both after a delayed response',
    10000,
  ],
  [
    'Connection lost',
    'Retain the original ID, reconnect and verify acknowledgement',
    'Repeat the transaction with a new ID',
    0,
  ],
  [
    'Company credit',
    'Check agreement and mandate before transferring ₦20,000 to receivables',
    'Mark the company amount paid in cash',
    -20000,
  ],
  [
    'Departure',
    'Collect and verify the remaining guest balance before checkout',
    'Print a zero balance before collection',
    -35000,
  ],
  [
    'Checkout documents',
    'Issue the receipt and mark any replacement as a copy',
    'Replace the original entry',
    0,
  ],
  [
    'Room turnover',
    'Assign cleaning, record inspection and block a broken lock',
    'Release the room despite the lock fault',
    0,
  ],
  [
    'Maintenance',
    'Confirm repair and repeat inspection before releasing room 104',
    'Close the repair without inspection',
    0,
  ],
  [
    'Night audit',
    'Match revenue, collections and company debt, then hand over outstanding items',
    'Remove the company balance to force a match',
    0,
  ],
] as const;
export const rehearsalTotal = (step: number) => tasks.slice(0, step).reduce((s, r) => s + r[3], 0);
export function ReceptionPractice() {
  const [step, next] = useState(0),
    [errors, fail] = useState(0),
    [msg, say] = useState('');
  const current = tasks[step];
  return (
    <details>
      <summary>Rehearse a stay · training only</summary>
      <p>
        Example stay QA-104 · No live bookings, guest records or payments are created. Complete the
        checks using the fictional case below.
      </p>
      <progress max={tasks.length} value={step} /> {step} / {tasks.length} · Guest balance ₦
      {rehearsalTotal(step).toLocaleString()}
      {current ? (
        <>
          <h3>{current[0]}</h3>
          {(step % 3 === 0 ? ([2, 1] as const) : ([1, 2] as const)).map((i) => (
            <button
              type="button"
              key={i}
              onClick={() => {
                if (i === 2) {
                  fail(errors + 1);
                  say('Review the control before continuing.');
                  return;
                }
                if (
                  step === 10 &&
                  Number(window.prompt('Enter the remaining balance in naira without commas')) !==
                    rehearsalTotal(step)
                ) {
                  fail(errors + 1);
                  say('Reconcile the charges, deposit and company account first.');
                  return;
                }
                say(current[0] + ' verified');
                next(step + 1);
              }}
            >
              {current[i]}
            </button>
          ))}
          <p role="status">{msg}</p>
        </>
      ) : (
        <>
          <h3>
            Practice certificate ·{' '}
            {errors ? 'Completed with corrections' : 'Passed on first attempt'}
          </h3>
          <p>
            15 checks · {errors} corrections · ₦70,000 revenue · ₦50,000 collected · ₦20,000 company
            receivable. Training evidence only.
          </p>
          <button
            type="button"
            onClick={() => {
              const a = document.createElement('a');
              a.href =
                'data:text/plain;charset=utf-8,' +
                encodeURIComponent(
                  [
                    'LadyLynx POS • Reception rehearsal QA-104',
                    new Date().toISOString(),
                    ...tasks.map((t) => t[0] + ' • ' + t[1]),
                    'Corrections: ' + errors,
                    'Final guest balance: 0. Training only.',
                    'Trainee ___________________  Independent observer ___________________',
                  ].join('\n'),
                );
              a.download = 'Reception-rehearsal.txt';
              a.click();
            }}
          >
            Download practice certificate
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() => {
          next(0);
          fail(0);
          say('');
        }}
      >
        Restart exercise
      </button>
    </details>
  );
}
