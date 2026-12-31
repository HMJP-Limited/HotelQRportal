import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { dayOffset } from './model.js';
import type { Entry } from './pay-engine.js';
import type { Sheet } from './workforce-board.js';
export function directory(rows: Entry[], today: string): Sheet[] {
  const people = rows.filter((x) => x.kind === 'Employee');
  const staff = people.map((e) => {
    const history = rows.filter((r) => r.fields.employee === e.id);
    const profile = history.find((x) => x.kind === 'Profile')?.fields ?? e.fields;
    const contract = history
      .filter((x) => x.kind === 'Contract' && x.fields.start <= today && x.fields.end >= today)
      .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
    const missing = ['Personnel', 'Induction', 'QualificationRecord', 'ProbationReview'].filter(
      (k) => !history.some((x) => x.kind === k),
    );
    if (!contract) missing.push('Contract');
    if (profile.verifiedThrough < today) missing.push('Recertification');
    return {
      number: e.fields.number,
      name: e.fields.legalName,
      department: profile.department,
      position: profile.position,
      supervisor:
        people.find((x) => x.fields.login === profile.supervisor)?.fields.legalName ??
        profile.supervisor,
      contract: contract?.end ?? 'No active terms',
      attention: missing.join(', ') || 'Complete',
    };
  });
  const expiry = rows.flatMap((x) => {
    const due =
      x.kind === 'Contract'
        ? x.fields.end
        : x.kind === 'ProbationReview'
          ? x.fields.deadline
          : x.fields.verifiedThrough;
    const e = people.find((p) => p.id === x.fields.employee);
    if (
      !e ||
      !due ||
      due > dayOffset(today, 30) ||
      !['Document', 'Contract', 'QualificationRecord', 'ProbationReview'].includes(x.kind)
    )
      return [];
    return [
      {
        staff: e.fields.number,
        item: x.fields.documentType || x.kind,
        due,
        status: due < today ? 'Past date' : 'Due soon',
        reference: x.fields.reference,
      },
    ];
  });
  return [
    { area: 'People', title: 'Reporting lines and onboarding gaps', rows: staff },
    { area: 'People', title: 'Review dates within 30 days and historical expiries', rows: expiry },
  ];
}
export async function personnelPDF(e: Entry, rows: Entry[], card: boolean, photo?: string) {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  const profile = rows.find((x) => x.kind === 'Profile')?.fields ?? e.fields;
  let page = pdf.addPage(card ? [340, 210] : [595, 842]),
    y = page.getHeight() - 32;
  function line(text: string, size = 11) {
    if (y < 36) {
      page = pdf.addPage([595, 842]);
      y = 806;
    }
    page.drawText(text.replace(/[^ -~]/g, '?'), {
      font,
      size,
      x: 22,
      y,
      color: rgb(0.05, 0.22, 0.3),
    });
    y -= size + 7;
  }
  const style = rows.find((x) => x.kind === 'BadgeStyle')?.fields;
  if (card)
    page.drawRectangle({
      x: 0,
      y: 198,
      width: 340,
      height: 12,
      color:
        style?.accent === 'Burgundy'
          ? rgb(0.51, 0.05, 0.19)
          : style?.accent === 'Navy'
            ? rgb(0.04, 0.15, 0.32)
            : rgb(0.02, 0.39, 0.3),
    });
  line(
    card
      ? style?.heading || 'LadyLynx POS   /   Staff identification'
      : 'LadyLynx POS   /   Confidential personnel file',
    13,
  );
  if (card) {
    if (photo) {
      const img = await pdf.embedJpg(photo);
      page.drawImage(img, { x: 235, y: 52, ...img.scaleToFit(86, 108) });
    }
    for (const val of [
      e.fields.legalName,
      e.fields.number,
      ...(style?.layout === 'Department first'
        ? [profile.department, profile.position]
        : [profile.position, profile.department]),
      'Review by ' + profile.verifiedThrough,
    ])
      line(val.slice(0, 30), 11);
  } else {
    const cert = rows.find(
      (r) => r.kind === 'FileReview' && r.fields.fileSection === 'Complete personnel dossier',
    )?.fields;
    line(
      cert
        ? 'Last approved file review ' + cert.day + '    Review by ' + cert.verifiedThrough
        : 'Complete file review outstanding',
    );
    line('HR use only   /   Approved records   /   Medical details excluded');
    for (const item of [e, ...rows]) {
      line(item.kind, 14);
      for (const [k, v] of Object.entries(item.fields))
        if (!['employee', 'login'].includes(k))
          for (const part of (k + '  ' + v).match(/.{1,78}/g) ?? []) line(part);
      y -= 8;
    }
    if (y < 125) {
      page = pdf.addPage([595, 842]);
      y = 805;
    }
    line('Independent verification', 13);
    line('I checked the records listed here against the original supporting documents.');
    line('Exceptions and follow-up ______________________________________________');
    line('Verifier ___________________   Signature _______________   Date __________');
    for (const [i, sheet] of pdf.getPages().entries())
      sheet.drawText('Confidential   /   ' + (i + 1) + ' of ' + pdf.getPageCount(), {
        font,
        size: 9,
        x: 22,
        y: 16,
      });
  }
  return Buffer.from(await pdf.save()).toString('base64');
}
export async function cardSheet(
  employees: Entry[],
  rows: Entry[],
  photo: (id: string) => Promise<string | undefined>,
) {
  const pdf = await PDFDocument.create();
  pdf.setAuthor('LadyLynx POS');
  for (let i = 0; i < employees.length; i += 8) {
    const page = pdf.addPage([595, 842]);
    for (const [j, e] of employees.slice(i, i + 8).entries()) {
      const own = rows.filter((r) => r.fields.employee === e.id || r.kind === 'BadgeStyle');
      const image = own.find(
        (r) => r.kind === 'Document' && r.fields.documentType === 'Staff photograph',
      );
      const data = await personnelPDF(e, own, true, image ? await photo(image.id) : undefined);
      const [card] = await pdf.embedPdf(Buffer.from(data, 'base64'));
      page.drawPage(card, {
        x: 29 + (j % 2) * 278,
        y: 650 - Math.floor(j / 2) * 197,
        width: 255,
        height: 157.5,
      });
    }
  }
  return Buffer.from(await pdf.save()).toString('base64');
}

export async function letterPDF(person: Entry, letter: Entry, style?: Record<string, string>) {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage([595, 842]),
    y = 780;
  const line = (s: string, size = 12) => {
    if (y < 60) {
      page = pdf.addPage([595, 842]);
      y = 780;
    }
    page.drawText(s.replace(/[^ -~]/g, '?'), {
      x: 52,
      y,
      font,
      size,
      color: rgb(0.04, 0.19, 0.27),
    });
    y -= size + 8;
  };
  const f = letter.fields;
  if (style)
    page.drawRectangle({
      x: 52,
      y: 810,
      width: 490,
      height: 5,
      color:
        style.accent === 'Forest'
          ? rgb(0, 0.35, 0.22)
          : style.accent === 'Burgundy'
            ? rgb(0.48, 0.1, 0.19)
            : rgb(0.08, 0.14, 0.28),
    });
  line(style?.heading || 'LadyLynx POS   /   Human Resources', 14);
  line(f.day + '   /   ' + f.reference.slice(0, 40));
  y -= 30;
  line(f.letterType, 22);
  line(person.fields.legalName.slice(0, 45) + '   /   ' + person.fields.number.slice(0, 15));
  y -= 20;
  for (const paragraph of f.instructions.split('\n'))
    for (const part of paragraph.match(/.{1,60}(?:\s|$)|.{60}/g) ?? ['']) line(part);
  if (y < 160) {
    page = pdf.addPage([595, 842]);
    y = 780;
  }
  y -= 50;
  line('Authorised signature ____________________     Date ______________');
  line('Acknowledged by ______________________     Date ______________');
  return Buffer.from(await pdf.save()).toString('base64');
}
