import { amount, type Data, requireThat, dayOffset } from './model.js';
import { type Entry, money } from './pay-engine.js';
import { csv } from './annual.js';

export const providers = [
  'PayPen',
  'PenCentral',
  'PenSphere',
  'NIBSS EPCCOS',
  'Awabah',
  'Pensol',
  'PenRemit',
  'Pencco',
  'eTranzact',
];
export const columns = [
  'employer',
  'period',
  'staff',
  'employee',
  'rsa',
  'pfa',
  'employeePension',
  'employerPension',
  'total',
];
export function mapping(text: string) {
  const entries = text.split(/\r?\n/).map((line) => line.split('=').map((s) => s.trim()));
  requireThat(
    entries.length === columns.length &&
      entries.every(
        ([key, heading, ...extra]) =>
          !extra.length && columns.includes(key) && /^[A-Za-z0-9][\w .()/&-]{0,70}$/.test(heading),
      ) &&
      new Set(entries.map((x) => x[0])).size === entries.length &&
      new Set(entries.map((x) => x[1].toLowerCase())).size === entries.length,
    'Provide each required pension column once with a unique header',
  );
  return entries;
}
export function providerFile(items: Data[], period: string, route?: Data) {
  requireThat(
    route?.activation === 'Live' && providers.includes(route.provider),
    'Approve a pension file provider first',
  );
  const labels = mapping(route.instructions);
  const pins = new Set<string>();
  const lines = items
    .filter((x) => x.period === period && amount(x.employeePension) + amount(x.employerPension) > 0)
    .map((x) => {
      const rsa = x.rsa.toUpperCase();
      requireThat(
        /^[A-Z0-9]{15}$/.test(rsa) && !pins.has(rsa) && x.pfa && x.pfa !== 'Check identifier',
        'Check RSA PINs and pension administrators',
      );
      pins.add(rsa);
      const row: Data = {
        ...x,
        rsa,
        employer: route.employerCode,
        total: money(amount(x.employeePension) + amount(x.employerPension)),
      };
      return Object.fromEntries(labels.map(([key, heading]) => [heading, row[key]]));
    });
  requireThat(lines.length, 'No mandatory contributions this month');
  return csv(
    labels.map((x) => x[1]),
    lines,
  );
}
export function obligations(rows: Entry[], today: string) {
  return rows
    .filter((r) => r.kind === 'Calendar')
    .map((r) => {
      const evidence = rows.find((x) => x.kind === 'Filing' && x.fields.calendar === r.id)?.fields;
      const reply = rows.find(
        (x) => x.kind === 'PortalReceipt' && x.fields.calendar === r.id,
      )?.fields;
      const { scheme, authority, deadline, owner } = r.fields;
      const status = evidence
        ? 'Filed with evidence'
        : reply?.response === 'Rejected'
          ? 'Rejected · correct and resubmit'
          : deadline < today
            ? 'Overdue'
            : deadline <= dayOffset(today, 7)
              ? 'Due within a week'
              : 'Scheduled';
      return {
        scheme,
        authority,
        owner,
        deadline,
        status,
        route: reply?.channelName || '—',
        response: reply?.response || 'Awaiting submission',
        receipt: reply?.reference || '—',
        verified: evidence?.reference || '—',
        amount: evidence?.value || '—',
      };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}
export function comparison(
  lines: { number: string; details: Data }[],
  file: string,
  requireFull = false,
) {
  const records = new Map<string, number[]>();
  for (const row of file.split(/\r?\n/)) {
    const [number, ...values] = row.split(',').map((x) => x.trim());
    requireThat(
      number &&
        (values.length === 6 || (!requireFull && values.length === 4)) &&
        !records.has(number),
      'Use one staff number and six amounts per row',
    );
    records.set(
      number,
      values.map((x) => amount(x)),
    );
  }
  requireThat(records.size === lines.length, 'Reconcile all employees');
  return lines.map(({ number, details }) => {
    const expected = records.get(number);
    requireThat(expected, 'Unknown or missing employee');
    const row: Data = { staff: number };
    // Four-column historical evidence remains readable but cannot pass a full comparison.
    let ok = expected.length === 6;
    const keys = ok
      ? ['gross', 'paye', 'employeePension', 'otherDeductions', 'net', 'employerCost']
      : ['gross', 'paye', 'employeePension', 'net'];
    if (ok)
      details = {
        ...details,
        otherDeductions: money(
          amount(details.deductions) - amount(details.paye) - amount(details.employeePension),
        ),
      };
    for (const [i, key] of keys.entries()) {
      const delta = amount(details[key]) - expected[i];
      row[key] = details[key];
      row[key + 'Expected'] = money(expected[i]);
      row[key + 'Variance'] = (delta < 0 ? '-' : '') + money(Math.abs(delta));
      if (delta) ok = false;
    }
    return { ...row, result: ok ? 'Matched' : 'Review' };
  });
}

export function filingControl(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Calendar')
    .map(({ fields: v, id }) => {
      const history = rows.filter((t) => t.fields.calendar === id);
      const receipt = history.find((t) => t.kind === 'PortalReceipt')?.fields;
      const stage = history.find((t) => t.kind === 'FilingStage')?.fields.filingStep;
      const done = history.some((t) => t.kind === 'Filing');
      const next = done
        ? 'Filed'
        : receipt?.response === 'Rejected'
          ? 'Correct and resubmit'
          : receipt?.response === 'Accepted'
            ? 'Verify evidence'
            : receipt
              ? 'Await acknowledgement'
              : 'Prepare submission';
      return {
        deadline: v.deadline,
        authority: v.authority,
        scheme: v.scheme,
        owner: v.owner,
        calendar: id,
        stage: stage || 'Open',
        receipt: receipt?.reference || '—',
        next,
        overdue: !done && v.deadline < today ? 'Yes' : 'No',
      };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}

type StatRun = {
  id: string;
  period: string;
  liabilities: { creditor: string; due: string; applied: string; remaining: string }[];
};
export function filingReconciliation(rows: Entry[], runs: StatRun[], today: string): Data[] {
  const controls = filingControl(rows, today);
  const result: Data[] = [];
  for (const run of runs)
    for (const debt of run.liabilities) {
      if (debt.creditor === 'Recoveries') continue;
      const obligations = rows.filter(
        (r) =>
          r.kind === 'Calendar' &&
          r.fields.payPeriod === run.period &&
          r.fields.scheme.replace(/^(Employee|Employer) /, '').toLowerCase() ===
            debt.creditor.toLowerCase(),
      );
      const filings = controls.filter((c) => obligations.some((x) => x.id === c.calendar));
      const evidence = rows.filter(
        (r) =>
          r.kind === 'Remittance' && r.fields.run === run.id && r.fields.creditor === debt.creditor,
      );
      const unpaid = debt.remaining !== '0.00';
      result.push({
        period: run.period,
        run: run.id.slice(-8),
        ...debt,
        receipts: evidence.map((r) => r.fields.reference).join(', ') || '—',
        deadlines:
          filings.map((f) => f.deadline + ' · ' + f.owner + ' · ' + f.next).join(' / ') ||
          'No approved calendar',
        action: !filings.length
          ? 'Assign deadline'
          : filings.some((f) => f.overdue === 'Yes')
            ? 'Escalate overdue filing'
            : unpaid
              ? 'Review balance'
              : filings.some((f) => f.next !== 'Filed')
                ? 'Obtain filing evidence'
                : 'Compare with authority statement',
      });
    }
  return result;
}
