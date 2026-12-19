// One record per line. Reject malformed or ambiguous inputs before choosing a batch.
function fields(line: string) {
  const row: string[] = [];
  let field = '',
    quoted = false,
    closed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (line[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',') {
      row.push(field.trim());
      field = '';
      closed = false;
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (c === '"' || closed) throw Error('Check CSV quoting.');
    else field += c;
  }
  if (quoted) throw Error('Check CSV quoting.');
  return [...row, field.trim()];
}
function parse(input: string, max: number) {
  const rows = input.trim().split(/\r?\n/).map(fields);
  const names = rows[0]!.map((x) => x.toLowerCase().replace(/[\s-]+/g, '_'));
  const header = names.includes('currency') || names.includes('currency_code');
  const column = (aliases: string[]) => {
    const positions = names.flatMap((x, i) => (aliases.includes(x) ? [i] : []));
    if (positions.length !== 1) throw Error('Use one reference, currency and gross amount column.');
    return positions[0]!;
  };
  const cols = header
    ? [
        column(['reference', 'transaction_reference', 'tx_ref', 'transaction_ref']),
        column(['currency', 'currency_code']),
        column(['amount', 'gross_amount', 'amount_minor']),
      ]
    : [0, 1, 2];
  const minor = header && names[cols[2]!] === 'amount_minor';
  const status = header ? names.findIndex((n) => ['status', 'transaction_status'].includes(n)) : -1;
  if (header) rows.shift();
  if (!rows.length || rows.length > max) throw Error('Use 1 to ' + max + ' rows per statement.');
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const [reference = '', code = '', amount = ''] = cols.map((i) => row[i]);
    const currency = code.toUpperCase();
    const [whole, fraction = ''] = amount.split('.');
    const amountMinor = minor
      ? Number(amount)
      : Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (
      row.length !== (header ? names.length : 3) ||
      !reference ||
      reference.length > 180 ||
      seen.has(reference) ||
      (status >= 0 &&
        !/^(successful|success|paid|settled|completed|succeeded)$/i.test(row[status] ?? '')) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !(minor ? /^\d+$/ : /^\d+(\.\d{1,2})?$/).test(amount) ||
      amountMinor <= 0 ||
      amountMinor > 2147483647
    )
      throw Error('Check statement row ' + (index + (header ? 2 : 1)));
    seen.add(reference);
    return { reference, currency, amountMinor };
  });
}
export function statementRows(input: string) {
  return parse(input, 200);
}
export function statementPages(input: string) {
  const rows = parse(input, 1000);
  return Array.from({ length: Math.ceil(rows.length / 200) }, (_, i) =>
    rows
      .slice(i * 200, i * 200 + 200)
      .map(
        (r) =>
          '"' +
          r.reference.replace(/"/g, '""') +
          '",' +
          r.currency +
          ',' +
          (r.amountMinor / 100).toFixed(2),
      )
      .join('\n'),
  );
}
