export type ShiftCell = string | number;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const normal = (value: ShiftCell) =>
  String(value)
    .toLowerCase()
    .replace(/[₦,]/g, '')
    .replace(/\bngn\s*/g, '')
    .replace(/(\d)\.00\b/g, '$1')
    .trim();

export function shiftRows<T extends { cells: ShiftCell[]; search?: string }>(
  rows: T[],
  query: string,
  column: number,
  descending: boolean,
) {
  const terms = normal(query).split(/\s+/);
  return rows
    .filter((r) => {
      const text = normal(
        [
          ...r.cells.filter((v) => typeof v !== 'number' || Math.abs(v) < 1000000000000),
          r.search ?? '',
        ].join(' '),
      );
      if (normal(query) === 'paid' && text.includes('not paid')) return false;
      return terms.every((term) => text.includes(term));
    })
    .sort((a, b) => {
      const left = a.cells[column]!,
        right = b.cells[column]!;
      const compare =
        typeof left === 'number' && typeof right === 'number'
          ? left - right
          : collator.compare(String(left), String(right));
      return descending ? -compare : compare;
    });
}
