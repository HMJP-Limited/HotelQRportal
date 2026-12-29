import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { insights } from './insights.js';
import { output } from './hospitality.js';
import { propose } from './rota.js';
import { personnelPDF } from './personnel.js';
const day = '2027-01-04';
const e = {
  id: '1',
  kind: 'Employee',
  fields: {
    legalName: 'Sample',
    number: '01',
    position: 'Runner',
    department: 'Bar',
    verifiedThrough: day,
  },
};
const c = {
  id: '2',
  kind: 'Contract',
  fields: { employee: '1', start: '2026-12-01', end: '2027-04-01', outlet: 'Bar' },
};
it('generates separate staff cards and dossiers', async () => {
  for (const card of [true, false]) {
    const pdf = await PDFDocument.load(await personnelPDF(e, [c], card));
    expect(pdf.getPage(0).getWidth()).toBe(card ? 340 : 595);
  }
});
it('does not schedule approved leave, including after midnight', () => {
  const rows = [e, c, { id: '3', kind: 'Staffing', fields: { outlet: 'Bar', units: '1', day } }];
  const plan = () => propose(rows, day, day, 'Bar', '22:00', '06:00', '30', '2027-01-01T10:00');
  expect(plan()[0].departure).toBe('2027-01-05T06:00');
  rows.push({ ...c, kind: 'Leave', fields: { ...c.fields, start: '2027-01-05' } });
  expect(plan).toThrow();
});
it('only proposes commission on excess and handles missing hours', () => {
  expect(
    output({ value: '1100', budget: '1000', percent: '5', units: '10', goalUnits: '5' }, 0),
  ).toMatchObject({ commissionProposal: '5.00', perHour: 'No approved hours' });
});
it('limits insights and suppresses repeated payees below five distinct employees', () => {
  const run = {
    ...c,
    kind: 'Run',
    fields: { period: '2027-01' },
    lines: Array.from({ length: 5 }, () => ({ employee: '1', details: { employerCost: '100' } })),
  };
  const view = () => insights([e, c], [run], day, true, [], false)[0].rows[0];
  expect(insights([e, c], [run], day, false, [], false)).toEqual([]);
  expect(view().employerCost).toBe('—');
  run.lines.forEach((l, i) => (l.employee = String(i)));
  expect(view().employerCost).toBe('500.00');
  expect(insights([e, c], [run], day, false, ['1'], false)).toHaveLength(1);
});
