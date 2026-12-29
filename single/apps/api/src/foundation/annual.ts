import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { type Data, amount, requireThat } from './model.js';
import { type Entry, money } from './pay-engine.js';
type Month = Entry & { lines?: { employee: string; number: string; details: Data }[] };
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
          x.kind === 'Declaration' && x.fields.employee === l.employee && x.fields.year === year,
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
export function schedule(kind: string, items: Data[], period: string, records: Entry[] = []) {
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
    .filter((r) => kind === 'AnnualRegister' || kind === 'ITFSchedule' || r.period === period)
    .sort((a, b) => a[cols[0]].localeCompare(b[cols[0]]));
  requireThat(lines.length, 'No reconciled payroll');
  return csv(cols, lines);
}
function csv(cols: string[], lines: Data[]) {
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
