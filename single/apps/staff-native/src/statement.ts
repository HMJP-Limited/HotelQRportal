// Accept the three-column settlement template, never a partial or mixed import.
export function statementRows(input: string) {
  const rows = input
    .trim()
    .split(/\r?\n/)
    .map((x) => x.split(',').map((s) => s.trim()));
  const header = rows[0]?.join(',').toLowerCase() === 'reference,currency,amount';
  if (header) rows.shift();
  if (!rows.length || rows.length > 200) throw Error('Use 1 to 200 rows per statement.');
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const [reference = '', code = '', amount = ''] = row;
    const currency = code.toUpperCase();
    const [whole, fraction = ''] = amount.split('.');
    const amountMinor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (
      row.length !== 3 ||
      !reference ||
      reference.length > 180 ||
      seen.has(reference) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !/^\d+(\.\d{1,2})?$/.test(amount) ||
      amountMinor <= 0 ||
      amountMinor > 2147483647
    )
      throw Error('Check statement row ' + (index + (header ? 2 : 1)));
    seen.add(reference);
    return { reference, currency, amountMinor };
  });
}
