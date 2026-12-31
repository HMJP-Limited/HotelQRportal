type Field = { key: string; choices?: [string, string][]; options?: string[]; optional: boolean };
export function reviewRows(fields: Field[], lines: string[], reserved: string[], linked: string[]) {
  const issues: { row: string; field: string; problem: string }[] = [];
  const numbers = new Set(reserved.map((n) => n.toUpperCase())),
    accounts = new Set(linked.filter(Boolean));
  if (lines.length > 500)
    return [{ row: 'File', field: 'Size', problem: 'Split into batches of 500 or fewer' }];
  lines.forEach((line, index) => {
    const row = String(index + 1),
      v = line.split('\t').map((x) => x.trim());
    function mark(field: string, problem: string) {
      issues.push({ row, field, problem });
    }
    if (fields.length !== v.length)
      mark('Columns', 'Use the current template and preserve blank cells');
    fields.forEach((f, j) => {
      const x = v[j],
        k = f.key;
      if (!x) {
        if (!f.optional) mark(k, 'Required');
        return;
      }
      if (f.options && !f.options.includes(x)) mark(k, 'Select one of the permitted values');
      const matches = f.choices?.filter(
        ([id, label]) =>
          x === id || x === label || (k === 'employee' && label.startsWith(x + ' · ')),
      );
      if (matches && matches.length !== 1) mark(k, 'Choose a unique account or identifier');
      if (k === 'number') {
        if (!/^[A-Z0-9][A-Z0-9_-]{0,23}$/.test(x)) mark(k, 'Use an uppercase staff code');
        if (numbers.has(x.toUpperCase())) mark(k, 'Already assigned or repeated');
        numbers.add(x.toUpperCase());
      }
      if (k === 'login') {
        const id = matches?.[0]?.[0] ?? x;
        if (accounts.has(id)) mark(k, 'Login already assigned or repeated');
        accounts.add(id);
      }
      if (
        k === 'verifiedThrough' &&
        (!/^\d{4}-\d\d-\d\d$/.test(x) ||
          !Number.isFinite(Date.parse(x)) ||
          new Date(x).toISOString().slice(0, 10) !== x)
      )
        mark(k, 'Enter a real date as YYYY-MM-DD');
    });
  });
  return issues;
}
