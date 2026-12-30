export type Job = {
  room: string;
  worker: string | null;
  version: number;
  state: string;
  floor?: string | null;
  number?: string;
  category?: string | null;
  age?: number;
  due?: string | null;
  preparation?: string | null;
  overdue?: boolean;
  failed?: boolean;
  reassigned?: boolean;
  maintenance?: boolean;
  occupied?: boolean;
};
export function turnover(work: Job[], floor: string) {
  const pending = work.filter((w) => w.state !== 'Released' && !w.occupied);
  const floors = Array.from(new Set(pending.map((w) => w.floor || 'Unspecified'))).sort();
  const rows = pending
    .filter((w) => !floor || (w.floor || 'Unspecified') === floor)
    .map((w) => ({
      room: w.room,
      number: w.number || '—',
      floor: w.floor || 'Unspecified',
      category: w.category || '—',
      state:
        w.state === 'Rework' && !w.worker
          ? 'Dirty · assign cleaner'
          : w.state === 'Cleaned'
            ? 'Awaiting inspection'
            : w.state,
      age: w.age == null ? '—' : w.age + ' min',
      arrival: w.due || '—',
      setup: w.preparation || '—',
      alerts: [
        w.maintenance && 'Maintenance block',
        w.overdue && 'Overdue',
        w.failed && 'Delivery failed',
        w.reassigned && 'Reassigned',
      ]
        .filter(Boolean)
        .join(' · '),
    }));
  return {
    floors,
    rows,
    summary:
      rows.length +
      ' open of ' +
      pending.length +
      ' overall · ' +
      rows.filter((x) => x.alerts).length +
      ' with alerts',
  };
}
export function workOptions(work: Job[], rooms: Map<string, string>) {
  return Array.from(rooms, ([id, name]) => {
    const w = work.find((x) => x.room === id);
    return { id: id + '@' + (w?.version ?? 0), name: name + ' · ' + (w?.state || 'Unassigned') };
  });
}
