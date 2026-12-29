import { PDFDocument, StandardFonts } from 'pdf-lib';
import { amount, permit, requireThat, type Tx, type Data } from './model.js';
import type { Entry } from './pay-engine.js';
export function career(k: string, v: Data, rows: Entry[], today: string) {
  const find = (kind: string) => rows.filter((x) => x.kind === kind).map((x) => x.fields);
  if (k === 'Vacancy') {
    requireThat(
      !find(k).some((f) => f.code === v.code) &&
        amount(v.budget) > 0 &&
        +v.units >= 1 &&
        Number.isInteger(+v.units),
      'Check requisition code, approved budget and headcount',
    );
  }
  if (k === 'Selection') {
    const vacancy = find('Vacancy').find((f) => f.code === v.vacancy);
    const history = find(k).filter((f) => f.vacancy === v.vacancy);
    const last = history.find((f) => f.candidate === v.candidate);
    const stages = [
      'Applied',
      'Interviewed',
      'References checked',
      'Offered',
      'Accepted',
      'Appointed',
    ];
    requireThat(
      vacancy && v.day >= vacancy.day && v.day <= today && (!last || last.day <= v.day),
      'Check vacancy and selection date',
    );
    requireThat(
      (v.step === 'Declined' && last && !['Appointed', 'Declined'].includes(last.step)) ||
        (v.step === stages[last ? stages.indexOf(last.step) + 1 : 0] && last?.step !== 'Declined'),
      'Check the next recruitment stage',
    );
    if (v.step === 'Appointed')
      requireThat(
        history.filter((f) => f.step === 'Appointed').length < +vacancy.units,
        'No remaining vacancy',
      );
  }
  if (k === 'Letter') {
    const event = find('Selection').find(
      (f) => f.vacancy === v.vacancy && f.candidate === v.candidate,
    );
    requireThat(
      event &&
        (v.letter === 'Offer' ? event.step === 'Offered' : event.step === 'Appointed') &&
        v.start >= event.day,
      'Select an eligible candidate and start date',
    );
  }
  if (k === 'Milestone') {
    requireThat(
      v.day <= today && v.verifiedThrough >= v.day && +v.percent <= 100,
      'Check assessment date and score',
    );
    if (v.milestone === 'Certification')
      requireThat(v.verifiedThrough > today, 'Expired certificate');
  }
  if (k === 'CaseAction') {
    const c = find('Incident').find((f) => f.employee === v.employee && f.reference === v.caseRef);
    const last = find(k).find((x) => x.employee === v.employee && x.caseRef === v.caseRef);
    requireThat(
      c &&
        v.day >= (last ?? c).day &&
        v.day <= today &&
        v.deadline >= v.day &&
        (last?.state !== 'Closed' || v.state === 'Appeal'),
      'Check case reference, date or closed status',
    );
  }
}
export async function revokeAtExit(
  tx: Tx,
  p: string,
  employee: string,
  rows: Entry[],
  today: string,
  actor: string,
  author: string,
  apply: boolean,
) {
  const login = rows.find((r) => r.kind === 'Employee' && r.id === employee)?.fields.login;
  requireThat(
    rows.some((r) => r.kind === 'Exit' && r.fields.employee === employee && r.fields.day < today),
    'Requires a completed last paid day',
  );
  permit(login && login !== actor && login !== author);
  const assignments = await tx.roleAssignment.findMany({ where: { userId: login } });
  permit(
    assignments.length &&
      assignments.every(
        (a) =>
          a.propertyId === p &&
          [
            'waiter',
            'runner',
            'cashier',
            'kitchen',
            'front_desk',
            'housekeeping',
            'bartender',
          ].includes(a.role),
      ),
  );
  if (apply) {
    const changed = await tx.user.updateMany({
      where: { id: login, status: 'active' },
      data: { status: 'inactive', authVersion: { increment: 1 } },
    });
    requireThat(changed.count === 1, 'Check account status');
  }
}
export async function letterPDF(v: Data, job: Data, employer: string) {
  const doc = await PDFDocument.create(),
    page = doc.addPage([595, 842]),
    font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle('LadyLynx POS | ' + v.letter);
  let y = 780;
  for (const [i, text] of [
    'LadyLynx POS   /   PRIVATE   /   ' + v.reference,
    employer,
    v.letter + ' of employment',
    'Dear ' + v.recipient + ',',
    (v.letter === 'Offer' ? 'We offer you' : 'We confirm your appointment to') +
      ' the position of ' +
      job.position +
      ' in ' +
      job.department +
      ' from ' +
      v.start +
      '.',
    v.terms,
    'Employment terms reference   ' + v.contractRef,
    'For the employer __________________   Date __________',
    'Accepted by employee ______________   Date __________',
  ].entries()) {
    const size = i === 2 ? 21 : 12;
    for (const line of text.replace(/[^ -~]/g, '?').match(/.{1,69}(?:\s|$)|.{1,69}/g) ?? []) {
      page.drawText(line, { x: 46, y, size, font });
      y -= size + 7;
    }
    y -= 17;
  }
  return Buffer.from(await doc.save()).toString('base64');
}
