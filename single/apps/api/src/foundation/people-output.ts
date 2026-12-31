import { BadRequestException } from '@nestjs/common';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';
import { amount, requireThat, type Data } from './model.js';
import { money } from './pay-engine.js';

export async function cleanScan(encoded: string) {
  requireThat(
    encoded.length <= 800000 && /^[A-Za-z0-9+/]+=*$/.test(encoded),
    'Use a JPEG or PNG scan up to 585 KiB',
  );
  try {
    const image = sharp(Buffer.from(encoded, 'base64'), {
      limitInputPixels: 12000000,
      failOn: 'error',
    });
    const info = await image.metadata();
    if (!['jpeg', 'png'].includes(info.format) || (info.pages ?? 1) > 1) throw Error();
    return (
      await image
        .rotate()
        .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#fff' })
        .jpeg({ quality: 88 })
        .toBuffer()
    ).toString('base64');
  } catch {
    throw new BadRequestException('Invalid JPEG or PNG scan');
  }
}
export function accumulate(statements: Data[]) {
  const totals = new Map<string, Record<string, number>>();
  return [...statements]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((x) => {
      const year = x.period.slice(0, 4);
      const sums = totals.get(year) ?? {};
      const line: Data = { ...x };
      for (const k of ['gross', 'paye', 'employeePension', 'deductions', 'net']) {
        sums[k] = (sums[k] ?? 0) + amount(x[k]);
        line['ytd' + k[0].toUpperCase() + k.slice(1)] = money(sums[k]);
      }
      totals.set(year, sums);
      return line;
    })
    .reverse();
}
export async function privateSlip(x: Data, closed = false, live = false) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const normal = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const text = (s: string, left: number, y: number, size = 11, strong = false, right = false) => {
    const font = strong ? bold : normal;
    const label = s.replace(/[^ -~]/g, '?');
    page.drawText(label, {
      x: right ? left - font.widthOfTextAtSize(label, size) : left,
      y,
      size,
      font,
      color: rgb(0.07, 0.2, 0.28),
    });
  };
  text(
    closed && live
      ? 'LadyLynx POS   /   FINAL PAYSLIP'
      : closed
        ? 'LadyLynx POS   /   FINAL PILOT PAYSLIP'
        : 'PRIVATE   /   PAYROLL PREVIEW',
    40,
    790,
    12,
    true,
  );
  text(x.period, 555, 790, 13, true, true);
  text('Staff number  ' + x.number, 40, 756, 16, true);
  text('NGN', 555, 756, 12, true, true);
  let y = 730;
  for (const [label, key] of [
    ['Basic', 'basic'],
    ['Housing', 'housing'],
    ['Transport', 'transport'],
    ['Other fixed pay', 'other'],
    ['Variable pay (includes overtime and service share)', 'variable'],
    ['Gross pay', 'gross'],
    ['Employee pension', 'employeePension'],
    ['PAYE', 'paye'],
    ['Housing fund', 'nhf'],
    ['Health', 'health'],
    ['Other deductions', 'recovery'],
    ['Total deductions', 'deductions'],
    [closed ? 'Closed monthly net' : 'Estimated net', 'net'],
    ['Reconciled monthly previews this year', ''],
    ['Gross', 'ytdGross'],
    ['PAYE', 'ytdPaye'],
    ['Employee pension', 'ytdEmployeePension'],
    ['Deductions', 'ytdDeductions'],
    ['Net', 'ytdNet'],
  ]) {
    y -= 29;
    const highlight = ['gross', 'net', 'deductions', ''].includes(key);
    if (highlight)
      page.drawRectangle({ x: 36, y: y - 7, width: 523, height: 25, color: rgb(0.87, 0.95, 0.93) });
    text(label, 42, y, 11, highlight);
    if (key)
      text(
        Number(x[key]).toLocaleString('en-NG', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        550,
        y,
        11,
        highlight,
        true,
      );
  }
  text(
    live
      ? 'Check transfer status separately. This document does not certify filing.'
      : 'Parallel calculation only. This document does not certify payment or filing.',
    40,
    110,
    10,
    true,
  );
  text(
    'Year totals include only reconciled monthly previews in HotelQR through this period.',
    40,
    90,
    10,
  );
  return Buffer.from(await pdf.save()).toString('base64');
}

export function payrollCsv(
  kind: string,
  period: string,
  lines: { number: string; details: Data }[],
) {
  const sum = (...keys: string[]) =>
    lines.reduce((s, l) => s + keys.reduce((a, k) => a + amount(l.details[k]), 0), 0);
  let csv: string[][];
  if (kind === 'Journal') {
    const debit = sum('employerCost');
    const postings: [string, number][] = [
      ['Net payable', sum('net')],
      ['PAYE', sum('paye')],
      ['Pension', sum('employeePension', 'employerPension')],
      ['NHF', sum('nhf')],
      ['Health', sum('health', 'employerHealth')],
      ['NSITF', sum('nsitf')],
      ['ITF', sum('itf')],
      ['Other deductions', sum('recovery')],
    ];
    requireThat(postings.reduce((n, x) => n + x[1], 0) === debit, 'Journal is out of balance');
    csv = [
      ['Preview month', 'Account', 'Debit NGN', 'Credit NGN'],
      [period, 'Salary expense', money(sum('gross')), '0.00'],
      [period, 'Employer contributions', money(debit - sum('gross')), '0.00'],
      ...postings.map(([name, n]) => [period, name, '0.00', money(n)]),
    ];
  } else {
    const keys =
      kind === 'Register'
        ? ['gross', 'deductions', 'net', 'employerCost']
        : [
            'paye',
            'employeePension',
            'employerPension',
            'nhf',
            'health',
            'employerHealth',
            'nsitf',
            'itf',
          ];
    csv = [
      ['Preview month', 'Staff number', ...keys],
      ...lines.map((x) => [period, x.number, ...keys.map((k) => money(amount(x.details[k])))]),
    ];
  }
  return Buffer.from(
    csv.map((row) => row.map((x) => '"' + x.replaceAll('"', '""') + '"').join(',')).join('\r\n') +
      '\r\n',
  ).toString('base64');
}
