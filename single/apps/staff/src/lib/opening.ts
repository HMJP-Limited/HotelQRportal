type Row = Record<string, string>;
function minor(v: string) {
  if (!/^-?\d{1,11}(\.\d{1,2})?$/.test(v))
    throw Error('Use plain amounts with up to two decimal places.');
  return (
    BigInt(v.replace(/\.\d+$/, '')) * 100n +
    (v.startsWith('-') ? -1n : 1n) * BigInt((v.split('.')[1] || '').padEnd(2, '0'))
  );
}
export function reconcileOpening(text: string, ledger: Row[]) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const separator = head?.includes('\t') ? '\t' : ',';
  if (
    head?.toLowerCase().split(separator).join(',') !== 'account,debit,credit' ||
    !lines.length ||
    lines.length > 5000
  )
    throw Error('Expected Account,Debit,Credit and up to 5,000 rows.');
  const imported = new Map<string, bigint>();
  let net = 0n;
  lines.forEach((line, i) => {
    const cells = line.split(separator).map((s) => s.trim());
    const [name, d, c] = cells;
    if (
      cells.length !== 3 ||
      !name ||
      !d ||
      !c ||
      imported.has(name) ||
      d.startsWith('-') ||
      c.startsWith('-') ||
      (minor(d) && minor(c))
    )
      throw Error('Check row ' + (i + 2) + ' for duplicates, missing fields or two amounts.');
    const n = minor(d) - minor(c);
    imported.set(name, n);
    net += n;
  });
  if (net !== 0n) throw Error('Debits and credits must balance.');
  const book = new Map(ledger.map((r) => [r.account, r]));
  return [...new Set([...imported.keys(), ...book.keys()])].map((account) => {
    const r = book.get(account);
    const start = r ? minor(r.opening) : 0n;
    const diff = (imported.get(account) ?? 0n) - start;
    const issue = !r
      ? 'Account absent from ledger'
      : !imported.has(account)
        ? 'Missing in file'
        : diff
          ? 'Opening differs'
          : start + minor(r.debit) - minor(r.credit) !== minor(r.closing)
            ? 'Closing differs'
            : 'Matched';
    return { account, variance: (Number(diff) / 100).toFixed(2), issue };
  });
}
