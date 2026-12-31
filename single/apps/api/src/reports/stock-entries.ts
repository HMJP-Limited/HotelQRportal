export type StockEntry = {
  at: string;
  action: string;
  staff: string;
  recordedBy?: string;
  quantity: number;
};

// Keep one line per person and direction on narrow rolls. The individual
// timestamped movements remain available in the table and workbook.
export function movementLabels(entries: StockEntry[]) {
  const groups = new Map<string, StockEntry>();
  for (const entry of entries) {
    const key = JSON.stringify([
      entry.action,
      entry.staff,
      entry.recordedBy,
      Math.sign(entry.quantity),
    ]);
    const group = groups.get(key);
    if (group) group.quantity += entry.quantity;
    else groups.set(key, { ...entry });
  }
  const corrected = entries.some((e) => e.action === 'Receipt correction');
  const lines = [...groups.values()].map(
    ({ action, quantity, staff, recordedBy }) =>
      (corrected && action === 'Received' ? 'Original receipt' : action) +
      ' ' +
      (quantity > 0 ? '+' : '') +
      quantity +
      ' · ' +
      staff +
      (recordedBy ? ' (recorded by ' + recordedBy + ')' : ''),
  );
  if (corrected) {
    const net = entries.reduce(
      (n, e) => n + (e.action === 'Receipt correction' || e.action === 'Received' ? e.quantity : 0),
      0,
    );
    lines.push('Net received ' + net);
  }
  return lines;
}
