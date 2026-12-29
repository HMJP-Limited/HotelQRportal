type Posting = { reference: string; amount: string | null; debit: string; credit: string };
export function bankCheck(text: string, entries: Posting[]) {
  const remaining = entries.filter((x) => x.debit === 'Bank' || x.credit === 'Bank');
  const seen = new Set<string>();
  const results = text
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((line) => {
      const [ref, value, ...extra] = line.split(/[,\t]/).map((s) => s.trim());
      if (!ref || !value || extra.length || !/^[-+]?\d{1,12}(\.\d{1,2})?$/.test(value))
        return [ref || '—', value || '—', 'Invalid row'];
      const key = ref + '|' + Math.round(+value * 100);
      if (seen.has(key)) return [ref, value, 'Repeated statement row'];
      seen.add(key);
      const matches = remaining.filter(
        (x) =>
          x.reference === ref &&
          x.amount !== null &&
          +x.amount * (Number(x.debit === 'Bank') - Number(x.credit === 'Bank')) ===
            Math.round(+value * 100),
      );
      if (matches.length === 1) remaining.splice(remaining.indexOf(matches[0]!), 1);
      return [
        ref,
        value,
        matches.length === 1
          ? 'Matched'
          : matches.length
            ? 'Ambiguous'
            : 'Check amount or reference',
      ];
    });
  return [
    ...results,
    ...remaining.map((x) => [
      x.reference,
      x.amount === null
        ? 'Unknown'
        : String((+x.amount * (Number(x.debit === 'Bank') - Number(x.credit === 'Bank'))) / 100),
      'Ledger only',
    ]),
  ];
}
