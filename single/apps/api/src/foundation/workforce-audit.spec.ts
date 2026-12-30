import { it, expect } from 'vitest';
import * as audit from './workforce-audit.js';
const row = (kind: string, fields: Record<string, string>, id = '1') => ({ kind, fields, id });
it('flags both duplicate identities without exposing login ids', () => {
  const a = row('Employee', { number: ' x ', login: 'hidden' });
  const list = audit.linkExceptions(
    [a, row('Employee', { number: 'X', login: 'hidden' }), { ...a, decision: 'Declined' }],
    [{ id: 'hidden' }],
  );
  expect(list).toHaveLength(2);
  expect(JSON.stringify(list)).not.toContain('hidden');
});

it('uses current override and flags minimum', () => {
  const fields = { employee: '1', start: '2026-01-01', grade: 'A' };
  expect(
    audit.rates(
      [
        row('Employee', { number: 'x' }),
        row('Contract', fields),
        row('Grade', { ...fields, code: 'A', basic: '300' }),
        row('Salary', { ...fields, basic: '10' }),
      ],
      '2026-02-01',
      { minimum: '20' },
    )[0],
  ).toMatchObject({ monthly: '10.00', next: 'Below minimum' });
});

it('detects incorrect net even if register totals offset', () => {
  const details = {
    employeePension: '1',
    paye: '0',
    nhf: '0',
    health: '0',
    recovery: '0',
    gross: '20',
    net: '20',
    deductions: '0',
  };
  expect(
    audit.verifyLines([
      { ...row('Run', { period: '2026-01' }), lines: [{ employee: 'a', number: '1', details }] },
    ])[0].next,
  ).toBe('Investigate deductions');
});

it('finds overnight gaps after cover substitution', () => {
  const f = {
    reference: 'A',
    arrival: '2026-01-01T23:00',
    departure: '2026-01-02T06:00',
    employee: 'a',
  };
  expect(
    audit.coverage(
      [
        row('Duty', f),
        row('Cover', { dutyRef: 'A', employee: 'b' }),
        row('Time', { ...f, employee: 'b', arrival: '2026-01-02T00:00' }),
      ],
      '2026-01-03',
    ),
  ).toMatchObject([{ from: f.arrival, to: '2026-01-02T00:00' }]);
});

it('separates unallocated costs from imbalances', () => {
  const lines = [
    {
      employee: 'a',
      number: 'x',
      details: { employerCost: '10', net: '8', deductions: '1', employerPension: '1' },
    },
  ];
  expect(audit.costs([], [{ ...row('Run', { period: '2026-01' }), lines }])[0]).toMatchObject({
    variance: '0.00',
    next: 'Assign department',
  });
});

it('checks annual registration without exporting private PINs', () => {
  const rows = ['a', 'b'].map((employee) =>
    row('Declaration', { year: '2026', pfa: 'Example', employee, rsa: 'PRIVATE' }),
  );
  const result = audit.pensionChecks(rows, [
    {
      ...row('Run', { period: '2026-12' }),
      lines: [
        { employee: 'a', number: '1', details: { employeePension: '2', employerPension: '3' } },
      ],
    },
  ]);
  expect(result[0]).toMatchObject({ contribution: '5.00', next: 'Resolve duplicate registration' });
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
});

it('never suggests retry on uncertain settlement', () => {
  expect(audit.recoveryAction('cleared', 'disputed', 7)).toContain('Freeze');
  expect(audit.recoveryAction('attention', 'normal', 3)).toContain('do not resend');
});

it('requires fresh recovery evidence', () => {
  const items = audit.readiness([], '2026-01-01');
  expect(items.find((i) => i.test === 'Backup restore')?.priority).toContain('Verify');
});

it('stages missing accounts without silently matching reversed names', () => {
  expect(
    audit
      .migrationBatch(
        [row('Employee', { legalName: 'B A', number: 'X' })],
        [
          { id: 'a', name: 'A B' },
          { id: 'b', name: 'B A' },
        ],
      )
      .map((x) => x.number),
  ).toEqual(['', '']);
});

it('checks employment continuity across year end', () => {
  const f = { employee: 'x', start: '2026-01-01', end: '2026-12-31', grade: 'B' };
  expect(
    audit.renewals(
      [row('Contract', f), row('Contract', { ...f, start: '2027-01-02', end: '' })],
      '2026-12-01',
    )[0].next,
  ).toBe('Review coverage gap');
});

it('keeps touching clocks separate but catches double capture', () => {
  const f = { employee: '1', arrival: '2026-12-01T22:00', departure: '2026-12-02T06:00' };
  expect(
    audit.collisions(
      [
        row('Time', f),
        row('Time', f),
        row('Time', { ...f, arrival: f.departure, departure: '2026-12-02T08:00' }),
      ],
      '2026-12-02',
    ),
  ).toHaveLength(1);
});

it('keeps payees omitted from the next register visible', () => {
  const run = (period: string, number: string) => ({
    ...row('Run', { period }),
    lines: [{ number, employee: number, details: { net: '40' } }],
  });
  expect(
    audit.trialDelta([run('2026-02', 'x'), run('2026-01', 'y')]).map((x) => x.difference),
  ).toEqual(['40.00', '-40.00']);
});

it('holds unbalanced journal previews', () => {
  const r = {
    ...row('Run', { period: '2026-01' }),
    lines: [
      { employee: 'x', number: 'y', details: { employerCost: '20', net: '16', health: '4' } },
    ],
  };
  expect(audit.journalPreview([r])[0].variance).toBe('0.00');
  r.lines[0].details.net = '15';
  expect(audit.journalPreview([r])[0].status).toBe('Hold');
});

it('requires independent evidence for closed filings', () =>
  expect(
    audit.filingVersions(
      [
        row('Calendar', { deadline: '2026-10-01' }),
        row('FilingStage', { filingStep: 'Closed', calendar: '1' }),
      ],
      '2026-10-02',
    )[0].next,
  ).toBe('Escalate overdue'));

it('escalates a missed status poll without authorising replacement', () =>
  expect(audit.dispatchScenarios()[1].action).toContain('Overdue'));

it('excludes future recovery attestations', () => {
  expect(
    audit
      .recoveryAssurance(
        [
          row('Acceptance', {
            trialArea: 'Backup restore',
            owner: 'A',
            milestoneStatus: 'Completed',
            day: '2027-01-02',
            verifiedThrough: '2027-06-01',
          }),
        ],
        '2026-12-30',
      )
      .find((x) => x.test === 'Backup restore')?.next,
  ).toBe('Needs evidence');
});

it('provides an exercise for every launch gate without self-certifying', () => {
  const p = audit.trainingPack([], '2026-12-30');
  expect(p.length).toBeGreaterThanOrEqual(9);
  expect(p.every((x) => x.proof !== 'Signed evidence' && x.next !== 'Complete')).toBe(true);
});

it('budgets a grade once per employee and flags missing hospitality rates', () => {
  const c = row('Contract', { grade: 'A', employee: 'e', outlet: 'x' });
  const x = audit.gradePlan(
    [row('Grade', { code: 'A', basic: '200', housing: '40' }), c, c],
    '2026-01-01',
  )[0];
  expect(x.beforeOverrides).toBe('240.00');
  expect(x.outletsWithoutBothRates).toBe('1');
});

it('pairs overnight punches independently of capture upload order', () => {
  const k = (employee: string, direction: string, captured: string) =>
    row('KioskEvent', { employee, direction, captured });
  expect(
    audit
      .kioskAudit([
        k('e', 'OUT', '1798646400000'),
        k('e', 'IN', '1798646300000'),
        k('f', 'OUT', '1798646400000'),
      ])
      .map((x) => x.next),
  ).toEqual(['Missing arrival']);
});

it('does not mask unequal PAYE when net matches', () => {
  const f = {
    employee: 'x',
    period: '2026-01',
    gross: '10',
    paye: '1',
    employeePension: '0',
    net: '9',
    employerCost: '10',
  };
  expect(
    audit.parallelProof([
      row('ParallelLedger', f),
      { ...row('Run', f), lines: [{ employee: 'x', number: '1', details: { ...f, paye: '2' } }] },
    ])[0].payeVariance,
  ).toBe('1.00');
});

it('refuses to close a period with ambiguous accounting evidence', () => {
  const check = row('LedgerCheck', { period: '2026-01', employerCost: '15', net: '15' });
  const runs = [
    {
      ...row('Run', { period: '2026-01' }),
      lines: [{ employee: 'a', number: '1', details: { net: '15', employerCost: '15' } }],
    },
  ];
  expect(audit.ledgerProof([check], runs)[0].next).toContain('Matched');
  expect(audit.ledgerProof([check, check], runs)[0].next).toContain('Hold');
});

it('identifies expiry and missing controls separately', () => {
  const result = audit.assuranceCalendar(
    [row('Assurance', { control: 'Restore', verifiedThrough: '2026-12-30' })],
    '2026-12-30',
    ['Restore', 'Permissions'],
  );
  expect(result.map((x) => x.days)).toEqual(['0', '—']);
  expect(result[1].action).toContain('Missing');
});

it('compares a signed four-component override to the active scale and expires it', () => {
  const rows = [
    row('Employee', { number: '1' }),
    row('Contract', { employee: '1', grade: 'G' }),
    row('Grade', { code: 'G', basic: '100', housing: '20' }),
    row('Salary', { employee: '1', basic: '125', end: '2026-01-01' }),
  ];
  expect(audit.compensationExposure(rows, '2026-01-01')[0].variance).toBe('5.00');
  expect(audit.compensationExposure(rows, '2026-01-02')[0].review).toBe('Grade rate');
});

it('simulates idempotent confirmations, failed and uncertain outcomes without issuing instructions', () => {
  const rows = audit.trialSettlement([
    {
      ...row('Run', { period: '2026-01' }),
      lines: [{ number: 'a', employee: 'id', details: { net: '19.12' } }],
    },
  ]);
  expect(rows.map((x) => x.simulated)).toEqual([
    '19.12',
    '0.00',
    '0.00',
    '19.12',
    '19.12',
    '19.12',
  ]);
  expect(rows[5].next).toContain('Hold');
});
