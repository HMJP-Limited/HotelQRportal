import { ageMinutes, type Ticket, type TicketItem } from './types';
type Work = { ticket: Ticket; items: TicketItem[] };
export function production(entries: Work[], now: number) {
  const lines = new Map<
    string,
    { station: string; name: string; units: number; late: number; blocked: number }
  >();
  for (const { ticket, items } of entries)
    for (const item of items) {
      if (['done', 'cancelled'].includes(item.status) || item.menuItemSnapshot.serviceType)
        continue;
      const station = item.outletMenuItem.kitchenStation,
        name = item.menuItemSnapshot.name || 'Unnamed item';
      const key = JSON.stringify([
        station,
        item.outletMenuItemId,
        item.menuItemSnapshot.modifiers ?? [],
      ]);
      const line = lines.get(key) ?? { station, name, units: 0, late: 0, blocked: 0 };
      line.units += item.quantity;
      if ((ageMinutes(ticket, now) ?? 0) >= 30) line.late += item.quantity;
      if (item.outletMenuItem.availability86s?.length) line.blocked += item.quantity;
      lines.set(key, line);
    }
  return Array.from(lines.values()).sort(
    (a, b) => b.late - a.late || a.station.localeCompare(b.station),
  );
}
export function Production({
  entries,
  now,
  outlet,
  stale,
}: {
  entries: Work[];
  now: number;
  outlet: string;
  stale: boolean;
}) {
  const lines = production(entries, now);
  const jobs = entries.map((x) => x.ticket);
  const issues = jobs.filter((x) => ['dlq', 'failed'].includes(x.printJob?.status ?? ''));
  function save() {
    const text = [
      'Kitchen handover · ' + outlet,
      new Date(now).toISOString(),
      'Filtered queue · verify modifiers and allergies on original tickets',
      'Station / dish / pending / 30+ minutes / unavailable',
      ...lines.map((x) => Object.values(x).join(' / ')),
      ...jobs.map((t) =>
        [t.number, t.status, t.printJob?.status ?? 'No print job', t.printJob?.attempts ?? 0].join(
          ' / ',
        ),
      ),
      'Outgoing chef __________ Incoming chef __________ Time __________',
    ].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    link.download = 'kitchen-handover.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <details>
      <summary>
        Production and handover · {lines.reduce((a, x) => a + x.units, 0)} units pending ·{' '}
        {issues.length} printer exceptions
      </summary>
      <p>
        {stale ? 'Offline or stale snapshot. ' : ''}Current filters ·{' '}
        {jobs.filter((x) => x.printJob?.status === 'printed').length} printed of {jobs.length}{' '}
        tickets. Check individual tickets for modifiers and allergens.
      </p>
      {issues.map((t) => (
        <p key={t.id}>
          {t.number} · {t.printJob?.status} · {t.printJob?.attempts} attempts
        </p>
      ))}
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              {['Station', 'Dish', 'Pending', '30+ minutes', 'Unavailable'].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((x, i) => (
              <tr key={i}>
                {Object.values(x).map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" disabled={stale || !jobs.length} onClick={save}>
        Download handover
      </button>
    </details>
  );
}
