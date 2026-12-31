import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { amount, requireThat, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';

export const creditors = {
  PAYE: ['paye'],
  Pension: ['employeePension', 'employerPension'],
  NHF: ['nhf'],
  Health: ['health', 'employerHealth'],
  NSITF: ['nsitf'],
  ITF: ['itf'],
  Recoveries: ['recovery'],
};
type Line = { employee: string; number: string; details: Data };
type Row = Entry & {
  lines?: Line[];
  author: string;
  reviewer: string | null;
  decision: string | null;
};
export const settlementKinds = ['Resolution', 'Statement', 'Remittance', 'PayrollClose'];
export function outcome(entry: Entry, rows: Entry[]) {
  return entry.fields.outcome === 'Unknown'
    ? (rows.find((x) => x.kind === 'Resolution' && x.fields.attempt === entry.id)?.fields.result ??
        'Unknown')
    : entry.fields.outcome;
}
// Only approved evidence is included. The original attempt and run are never edited.
export function position(run: Row, rows: Row[]) {
  const entries = rows.filter((x) => x.fields.run === run.id);
  const lines = run.lines!;
  const sum = (key: string) => lines.reduce((n, x) => n + amount(x.details[key]), 0);
  const payments = entries.filter((x) => x.kind === 'Payment');
  const payees = lines
    .filter((l) => amount(l.details.net) > 0)
    .map((l) => {
      const last = payments.find((x) => x.fields.employee === l.employee);
      return {
        number: l.number,
        net: l.details.net,
        status: last ? outcome(last, entries) : 'Awaiting evidence',
        reference: last?.fields.reference ?? '',
      };
    });
  const liabilities = Object.entries(creditors)
    .map(([creditor, keys]) => {
      const total = keys.reduce((n, k) => n + sum(k), 0);
      const applied = entries
        .filter((x) => x.kind === 'Remittance' && x.fields.creditor === creditor)
        .reduce((n, x) => n + amount(x.fields.value), 0);
      return {
        creditor,
        due: money(total),
        applied: money(applied),
        remaining: money(total - applied),
      };
    })
    .filter((x) => x.due !== '0.00');
  const cleared = payees
    .filter((x) => x.status === 'Cleared')
    .reduce((n, x) => n + amount(x.net), 0);
  const close = entries.find((x) => x.kind === 'PayrollClose');
  const statement = entries.find((x) => x.kind === 'Statement');
  const unsettled = liabilities.reduce((s, l) => s + amount(l.remaining), 0);
  const net = sum('net');
  const cost = sum('employerCost');
  const balanced = cost === net + liabilities.reduce((n, x) => n + amount(x.due), 0);
  const matched = !!statement || !payees.length;
  return {
    id: run.id,
    period: run.fields.period,
    reference: run.fields.reference,
    payees,
    liabilities,
    net: money(net),
    gross: money(sum('gross')),
    cost: money(cost),
    cleared: money(cleared),
    outstanding: money(net - cleared),
    unsettled: money(unsettled),
    balanced,
    statementHash: statement
      ? createHash('sha256').update(statement.fields.providerLines.trim()).digest('hex')
      : undefined,
    matched,
    ready: balanced && matched && net === cleared && unsettled === 0,
    live: entries.some((r) => r.kind === 'Disburse'),
    closed: !!close,
  };
}
type Position = ReturnType<typeof position>;
export function matchStatement(payees: Position['payees'], text: string) {
  const rows = text.trim().split(/\r?\n/);
  const separator = rows[0].includes('\t') ? '\t' : ',';
  const split = (s: string) => s.split(separator).map((x) => x.trim());
  const headings = split(rows[0]).map((x) => x.toLowerCase());
  const extended = headings.includes('transaction id');
  if (extended) {
    requireThat(
      headings.length === 4 &&
        ['staff', 'amount', 'reference', 'transaction id'].every((x) => headings.includes(x)),
      'Expected Staff, Amount, Reference, Transaction ID',
    );
    rows.shift();
  }
  const byStaff = new Map(payees.map((x) => [x.number, x]));
  const sums = new Map<string, number>(),
    seen = new Set<string>();
  for (const row of rows) {
    const cells = split(row);
    requireThat(
      cells.length === (extended ? 4 : 3) && cells.every(Boolean),
      'Check bank statement columns',
    );
    const [staff, net, ref, id] = extended
      ? ['staff', 'amount', 'reference', 'transaction id'].map((h) => cells[headings.indexOf(h)])
      : cells;
    const numbers = extended ? staff.split('+') : [staff],
      refs = extended ? ref.split('+') : [ref];
    requireThat(
      numbers.length === refs.length && new Set(numbers).size === numbers.length,
      'List one reference for each combined payee',
    );
    const transaction = extended ? id : staff;
    requireThat(!seen.has(transaction) && amount(net) > 0, 'Duplicate or empty bank entry');
    seen.add(transaction);
    let expected = 0;
    numbers.forEach((number, i) => {
      const person = byStaff.get(number);
      requireThat(
        person && person.status === 'Cleared' && refs[i] === person.reference,
        'Check staff number, cleared amount and original reference. Each payee must occur once.',
      );
      expected += amount(person.net);
      const applied =
        (sums.get(number) ?? 0) + (numbers.length === 1 ? amount(net) : amount(person.net));
      requireThat(applied <= amount(person.net), 'Statement exceeds approved net');
      sums.set(number, applied);
    });
    requireThat(
      numbers.length === 1 || expected === amount(net),
      'Combined debit must equal the selected payments',
    );
  }
  requireThat(
    payees.every((x) => sums.get(x.number) === amount(x.net)),
    'Missing payee in bank statement or partial amount outstanding',
  );
}
export function checkSettlement(
  k: string,
  v: Data,
  rows: Row[],
  all: Row[],
  id: string,
  today: string,
) {
  const run = rows.find((x) => x.kind === 'Run' && x.id === v.run);
  requireThat(
    run?.lines && rows.some((x) => x.kind === 'Reconcile' && x.fields.run === run.id),
    'Reconcile the monthly preview first',
  );
  const current = position(run, rows);
  requireThat(!current.closed, 'Settlement already closed');
  const same = rows.filter((r) => r.fields.run === v.run);
  if (k === 'Resolution') {
    const original = same.find(
      (x) => x.kind === 'Payment' && x.id === v.attempt && x.fields.employee === v.employee,
    );
    requireThat(
      original && outcome(original, same) === 'Unknown',
      'Choose an unresolved attempt for this employee and run',
    );
  }
  if (k === 'Statement') {
    requireThat(!current.matched, 'Statement already matched');
    matchStatement(current.payees, v.providerLines);
  }
  if (k === 'Remittance') {
    const line = current.liabilities.find((x) => x.creditor === v.creditor);
    requireThat(
      line && amount(v.value) > 0 && amount(v.value) <= amount(line.remaining),
      'Check creditor and remaining amount',
    );
  }
  if (k === 'PayrollClose') {
    requireThat(
      !same.some(
        (x) => ['Resolution', 'Remittance', 'Statement'].includes(x.kind) && x.fields.day > v.day,
      ),
      'Close cannot predate settlement evidence',
    );
    requireThat(
      current.ready,
      'Resolve bank exceptions, match the statement and clear liabilities first',
    );
    requireThat(
      current.cost === money(amount(v.employerCost)) && current.net === money(amount(v.net)),
      'Check independent control totals',
    );
    requireThat(
      !all.some(
        (x) =>
          x.id !== id &&
          !x.decision &&
          x.fields.run === v.run &&
          ['Payment', 'Resolution', 'Statement', 'Remittance'].includes(x.kind),
      ),
      'Finish pending settlement reviews first',
    );
  }
  requireThat(
    v.day <= today && v.day.slice(0, 7) >= current.period,
    'Check evidence date against payroll month and hotel date',
  );
}
export async function closeReport(board: Position, close: Row, employer: string) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const put = (text: string, x: number, y: number, size = 11, strong = false, end = false) => {
    const font = strong ? bold : regular;
    const label = text.replace(/[^ -~]/g, '?');
    page.drawText(label, {
      x: end ? x - font.widthOfTextAtSize(label, size) : x,
      y,
      size,
      font,
      color: rgb(0.06, 0.22, 0.26),
    });
  };
  put(
    board.live
      ? 'LadyLynx POS     /     PRIVATE     /     LIVE PAYROLL'
      : 'LadyLynx POS     /     PRIVATE     /     PARALLEL PAYROLL',
    36,
    795,
    11,
    true,
  );
  put('Monthly settlement check', 36, 751, 23, true);
  put(board.period, 558, 751, 16, true, true);
  put(employer.slice(0, 64), 36, 724);
  put('NGN', 558, 724, 11, true, true);
  put('Run ID   ' + board.id, 36, 698, 10);
  put('Close ID   ' + close.id, 36, 682, 10);
  const totals = [
    ['Gross pay', board.gross],
    ['Employer cost', board.cost],
    ['Net payable', board.net],
    ['Matched bank payments (' + board.payees.length + ')', board.cleared],
    ['Unpaid balance', board.outstanding],
  ];
  totals.forEach(([title, value], i) => {
    put(title, 36, 646 - i * 23);
    put(value, 558, 646 - i * 23, 11, true, true);
  });
  page.drawRectangle({ x: 32, y: 505, width: 531, height: 26, color: rgb(0.88, 0.95, 0.94) });
  put('Creditor', 36, 513, 11, true);
  for (const [i, k] of ['Due', 'Accounted for', 'Balance'].entries())
    put(k, 300 + 129 * i, 513, 10, true, true);
  board.liabilities.forEach((l, i) => {
    put(l.creditor, 36, 483 - i * 23);
    [l.due, l.applied, l.remaining].forEach((v, j) =>
      put(v, 300 + 129 * j, 483 - i * 23, 10, false, true),
    );
  });
  if (board.statementHash) put('Statement SHA-256   ' + board.statementHash, 36, 320, 8);
  put('Evidence date   ' + close.fields.day, 36, 300, 10);
  put('Prepared by   ' + close.author, 36, 278, 10);
  put('Reviewed by   ' + close.reviewer, 36, 256, 10);
  put('Independent verification', 36, 210, 13, true);
  put('I checked the monthly preview against the supporting settlement evidence.', 36, 188);
  put('Name and signature ___________________________________   Date _______________', 36, 144);
  put(
    board.live
      ? 'Monthly payroll only. Check the bank statement and filing evidence separately.'
      : 'Simulation only. Excludes off-cycle reviews. No bank transfer, ledger posting or filing is certified.',
    36,
    70,
    10,
  );
  return Buffer.from(await pdf.save()).toString('base64');
}
