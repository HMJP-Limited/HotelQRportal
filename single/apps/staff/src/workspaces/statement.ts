export type Receipt = {
  id: string;
  number: string;
  providerRef?: string | null;
  location: string;
  diff: number;
  status: string;
};
export function statementRows(text: string, receipts: Receipt[]) {
  const rows = text
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  if (
    !/^reference,payment,amount,fee$/i.test(rows.shift() || '') ||
    !rows.length ||
    rows.length > 200
  )
    throw Error('Use the CSV header and 1 to 200 lines.');
  const refs = new Set<string>(),
    seen = new Set<string>();
  const results = rows.map((line) => {
    const fields = line.split(',').map((s) => s.trim());
    const [reference = '', payment = '', amount = '', fee = ''] = fields;
    const valid =
      fields.length === 4 &&
      /^[\w./:-]{1,90}$/.test(reference) &&
      !!payment &&
      [amount, fee].every((s) => /^\d{1,8}(\.\d{1,2})?$/.test(s));
    const gross = Math.round(Number(amount) * 100),
      fees = Math.round(Number(fee) * 100);
    const matches = receipts.filter(
      (r) => r.id === payment || r.providerRef === payment || r.number === payment,
    );
    const r = matches.length === 1 ? matches[0] : undefined;
    const reason =
      !valid || !gross || gross > 2147483647 || fees >= gross
        ? 'Invalid amount, fee or reference'
        : !r
          ? 'Unknown or ambiguous payment'
          : !['Unmatched', 'Partial'].includes(r.status) || gross !== r.diff
            ? 'Check outstanding amount'
            : refs.has(reference.toLowerCase()) || seen.has(r.id)
              ? 'Duplicate entry'
              : '';
    refs.add(reference.toLowerCase());
    if (r) seen.add(r.id);
    return {
      reference,
      payment,
      amount,
      fee,
      reason,
      values: {
        source: r?.location || '',
        credit: reference,
        fees: fee,
        net: ((gross - fees) / 100).toFixed(2),
        allocation: (r?.id || '') + ',' + amount,
        note: 'Imported bank statement ' + reference,
      },
    };
  });
  return results;
}
