import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { type Data, amount, requireThat } from './model.js';
import { type Entry, money } from './pay-engine.js';
type Month = Entry & {
  lines?: { declaration?: string; employee: string; number: string; details: Data }[];
};
export const annualKeys = [
  'gross',
  'paye',
  'employeePension',
  'employerPension',
  'nhf',
  'health',
  'employerHealth',
  'nsitf',
  'itf',
  'net',
];
export function register(months: Month[], rows: Entry[], period: string) {
  const year = period.slice(0, 4);
  const result: Data[] = [];
  for (const r of months) {
    const month = r.fields.period;
    if (!month.startsWith(year + '-') || month > period) continue;
    for (const l of r.lines ?? []) {
      const e = rows.find((x) => x.id === l.employee);
      const d = rows.find(
        (x) =>
          (!l.declaration || x.id === l.declaration) &&
          x.kind === 'Declaration' &&
          x.fields.employee === l.employee &&
          x.fields.year === year,
      )?.fields;
      requireThat(e && d, 'Employee or annual declaration missing');
      result.push({
        period: month,
        staff: l.number,
        employee: e.fields.legalName,
        ...Object.fromEntries(
          ['NHF', 'Health', 'ITF', 'NSITF'].map((s) => [
            s + 'Id',
            rows
              .filter(
                (r) =>
                  r.kind === 'SchemeId' &&
                  r.fields.employee === l.employee &&
                  r.fields.fund === s &&
                  r.fields.start.slice(0, 7) <= month,
              )
              .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields.memberId ||
              'Check identifier',
          ]),
        ),
        authority: d.authority,
        taxId: d.taxId,
        pfa: d.pfa,
        rsa: d.rsa,
        ...Object.fromEntries(annualKeys.map((k) => [k, l.details[k]])),
      });
    }
  }
  return result.sort((a, b) => a.period.localeCompare(b.period) || a.staff.localeCompare(b.staff));
}
export function schedule(
  kind: string,
  items: Data[],
  period: string,
  records: Entry[] = [],
  group?: string,
) {
  const scheme = kind.replace('Schedule', '');
  const fields: Record<string, string[]> = {
    NHF: ['nhf'],
    Health: ['health', 'employerHealth'],
    NSITF: ['nsitf'],
    ITF: ['itf'],
  };
  if (kind === 'SupplementRegister' || kind === 'RemittanceEvidence') {
    const evidence = kind === 'RemittanceEvidence';
    const lines = records
      .filter((x) => x.kind === (evidence ? 'Remittance' : 'Supplement'))
      .map((x) => ({
        ...x.fields,
        period: evidence
          ? records.find((r) => r.id === x.fields.run)?.fields.period || ''
          : x.fields.period,
        staff: records.find((r) => r.id === x.fields.employee)?.fields.number || '',
      }))
      .filter((x) => x.period.startsWith(period.slice(0, 4) + '-') && x.period <= period);
    return csv(
      evidence
        ? ['period', 'creditor', 'value', 'reference']
        : [
            'period',
            'staff',
            'gross',
            'paye',
            'employeePension',
            'otherDeductions',
            'net',
            'employerCost',
            'reference',
          ],
      lines,
    );
  }
  const pension = kind === 'PensionSchedule';
  const cols = fields[scheme]
    ? [scheme + 'Id', 'staff', 'employee', 'period', 'gross', ...fields[scheme]]
    : pension
      ? ['pfa', 'rsa', 'staff', 'employee', 'period', 'employeePension', 'employerPension']
      : ['authority', 'taxId', 'staff', 'employee', 'period', ...annualKeys];
  const lines = items
    .filter((r) => group === undefined || r[pension ? 'pfa' : 'authority'] === group)
    .filter((r) => kind === 'AnnualRegister' || kind === 'ITFSchedule' || r.period === period)
    .sort((a, b) => a[cols[0]].localeCompare(b[cols[0]]));
  requireThat(lines.length, 'No reconciled payroll');
  return csv(cols, lines);
}
export function csv(cols: string[], lines: Data[]) {
  return Buffer.from(
    [cols, ...lines.map((l) => cols.map((k) => l[k]))]
      .map((row) =>
        row
          .map((value) => {
            const v = String(value ?? '').replace(/[\r\n]/g, ' ');
            return '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n'),
  ).toString('base64');
}
export async function annualStatement(lines: Data[], period: string, employer: string) {
  requireThat(
    lines.length && lines.length <= 12 && lines.every((l) => l.staff === lines[0].staff),
    'Check employee and periods',
  );
  const pdf = await PDFDocument.create(),
    page = pdf.addPage([595, 842]);
  pdf.setAuthor('LadyLynx POS');
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const text = (s: string, x: number, y: number, size = 10, strong = false, white = false) =>
    page.drawText(s.replace(/[^ -~]/g, '?').slice(0, 75), {
      x,
      y,
      size,
      font: strong ? bold : regular,
      color: white ? rgb(1, 1, 1) : rgb(0.06, 0.17, 0.25),
    });
  page.drawRectangle({ x: 0, y: 718, width: 595, height: 124, color: rgb(0.05, 0.24, 0.22) });
  text('LadyLynx POS    /    PRIVATE    /    NGN', 36, 798, 11, true, true);
  text('Employee tax statement', 36, 755, 24, true, true);
  text(employer, 36, 689, 12, true);
  text(lines[0].employee + '   /   ' + lines[0].staff, 36, 666);
  text('Reconciled months through ' + period + '   /   Excludes off-cycle adjustments', 36, 642);
  const cols = ['period', 'gross', 'paye', 'employeePension', 'nhf', 'net'];
  const row = (v: string[], y: number, b = false) =>
    v.forEach((s, i) => text(s, [36, 108, 203, 291, 394, 471][i], y, 9, b));
  row(['Month', 'Gross', 'PAYE', 'Staff pension', 'NHF', 'Net'], 602, true);
  lines.forEach((l, i) =>
    row(
      cols.map((k) => l[k]),
      574 - 24 * i,
    ),
  );
  row(
    ['Total', ...cols.slice(1).map((k) => money(lines.reduce((n, l) => n + amount(l[k]), 0)))],
    267,
    true,
  );
  text('Payroll officer ____________________________________    Date __________________', 36, 184);
  text(
    'Verify against employer remittances. Only the relevant tax authority can issue tax clearance.',
    36,
    110,
    9,
  );
  return Buffer.from(await pdf.save()).toString('base64');
}

// Recompute control totals from the same reconciled lines used by the schedules.
export async function filingPack(items: Data[], period: string, employer: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('LadyLynx POS | Employer filing worksheets');
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const agencies = [
    [
      'PAYE',
      'Relevant state or FCT tax authority',
      'PAYESchedule',
      'paye',
      'taxId',
      'Separate staff by tax authority. Compare deductions with annual returns and tax IDs.',
    ],
    [
      'Pension',
      'PCRS via an approved provider',
      'PensionSchedule',
      'employeePension employerPension',
      'rsa',
      'Separate by PFA. Verify each RSA PIN, employer code and contribution split.',
    ],
    [
      'NHF',
      'Federal Mortgage Bank of Nigeria',
      'NHFSchedule',
      'nhf',
      'NHFId',
      'Check contributor numbers, employer registration and eligibility.',
    ],
    [
      'Employee compensation',
      'NSITF',
      'NSITFSchedule',
      'nsitf',
      'NSITFId',
      'Confirm employer registration, assessed payroll and payment evidence.',
    ],
    [
      'Training levy',
      'Industrial Training Fund',
      'ITFSchedule',
      'itf',
      'ITFId',
      'Use year-to-date payroll. Confirm coverage and attach applicable financial records.',
    ],
    [
      'Health cover',
      'Applicable scheme or administrator',
      'HealthSchedule',
      'health employerHealth',
      'HealthId',
      'Confirm scheme, member IDs, enrolment changes and employer share.',
    ],
  ];
  for (const [title, body, kind, keys, id, hint] of agencies) {
    const page = pdf.addPage([595, 842]);
    const text = (v: string, y: number, b = false, size = 11, x = 36) =>
      page.drawText(v.replace(/[^ -~]/g, '?').slice(0, 94), {
        x,
        y,
        font: b ? bold : regular,
        size,
        color: rgb(0.06, 0.18, 0.29),
      });
    const band = (y: number) =>
      page.drawRectangle({ x: 27, y, width: 540, height: 35, color: rgb(0.88, 0.95, 0.93) });
    const lines = items.filter((x) => kind === 'ITFSchedule' || x.period === period);
    text('LadyLynx POS    /    EMPLOYER REVIEW    /    ' + period, 798, true);
    text(title, 751, true, 24);
    text(body, 724, true, 14);
    text(employer.slice(0, 55), 686, true);
    text('Employer registration ________________________    Office __________________', 655);
    band(589);
    text(
      kind +
        ' CSV    /    ' +
        (kind === 'ITFSchedule' ? 'Year through ' : 'Month ') +
        period +
        '    /    NGN',
      602,
      true,
    );
    text('Payroll lines', 559);
    text(String(lines.length), 559, true, 11, 360);
    text('Unverified or missing identifiers', 534);
    text(
      String(lines.filter((x) => !x[id] || x[id] === 'Check identifier').length),
      534,
      true,
      11,
      360,
    );
    let y = 507;
    for (const k of ['gross', ...keys.split(' ')]) {
      text(k.replace(/[A-Z]/g, (x) => ' ' + x).toUpperCase(), y);
      text(money(lines.reduce((s, x) => s + amount(x[k]), 0)), y, true, 11, 360);
      y -= 25;
    }
    text(hint, 420, false, 10);
    band(353);
    text('Independent review and filing record', 366, true);
    [
      'Confirm the current authority template, rates and period. Resolve identifier gaps.',
      'Compare with the annual register. Reconcile supplements separately before filing.',
      'Check payment receipts and complete the authority form. Retain its acknowledgement.',
      'Record the reference in Settlement / Filing evidence for the correct calendar entry.',
    ].forEach((line, i) => text('[   ]  ' + line, 325 - i * 24, false, 10));
    text('Adjustments ______________   Final due ______________   Paid ______________', 210);
    text('Filing ID ___________________________    Receipt __________________________', 176);
    text('Prepared by ________________________    Checked by ______________________', 143);
    text('Signature __________________________    Date ___________________________', 110);
    text(
      'Internal worksheet only. Excludes off-cycle adjustments. No filing or payment is made here.',
      49,
      false,
      10,
    );
  }
  return Buffer.from(await pdf.save()).toString('base64');
}

// PayPen employer schedule, mandatory contributions only. Never dispatch or pay on export.
export function pensionDraft(items: Data[], period: string, rows: Entry[]) {
  const employer = rows.find((x) => x.kind === 'PensionRoute')?.fields;
  requireThat(employer?.activation === 'Live', 'Enable a verified pension export profile first');
  const seen = new Set<string>();
  const data = items
    .filter((x) => x.period === period && amount(x.employeePension) + amount(x.employerPension) > 0)
    .map((x) => {
      const pfa = rows.find((r) => r.kind === 'PensionCode' && r.fields.pfa === x.pfa)?.fields
        .pfaCode;
      requireThat(
        pfa && /^[a-zA-Z0-9]{15}$/.test(x.rsa) && !seen.has(x.rsa.toUpperCase()),
        'Verify PFA mapping and unique 15-character RSA PIN',
      );
      seen.add(x.rsa.toUpperCase());
      const staff = amount(x.employeePension),
        employerShare = amount(x.employerPension);
      return {
        employer_code: employer.employerCode,
        for_the_month_of: 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[
          Number(period.slice(5)) - 1
        ],
        year_of_contribution: Number(period.slice(0, 4)),
        staff_id: x.staff,
        rsa_pin: x.rsa,
        name_of_employee: x.employee,
        normal_contribution_for_employee: staff / 100,
        normal_contribution_for_employer: employerShare / 100,
        voluntary_contribution_by_employee: 0,
        voluntary_contribution_by_employer: 0,
        other_contribution: 0,
        'total_amt.(naira)': (staff + employerShare) / 100,
        'contribution_type/code': 'MAN',
        pfa_code: pfa,
      };
    });
  requireThat(data.length, 'No mandatory pension contribution in this period');
  return Buffer.from(JSON.stringify({ data }, null, 2)).toString('base64');
}
