// Percentages reserve trailing cells on short rows, including a one-item search.
export function columnWidth(columns: number): `${number}%` {
  return `${Math.floor(100000 / Math.max(1, columns)) / 1000}%`;
}
export function mergeCounts<
  T extends { id: string; source: string; revision: number; quantity: number; expected: number },
>(local: T[], remote: T[], outlet: string) {
  const next = new Map<string, T>();
  for (const row of [...remote, ...local]) {
    if (row.source !== 'shared' && row.source !== outlet) throw Error('Check stock location');
    const old = next.get(row.id);
    if (
      old &&
      (row.source !== old.source ||
        row.revision !== old.revision ||
        row.expected !== old.expected ||
        row.quantity !== old.quantity)
    )
      throw Error('Conflicting counts. Recount the overlapping products before merging.');
    next.set(row.id, row);
  }
  if (next.size > 500) throw Error('Split into worksheets of up to 500 products.');
  return [...next.values()];
}
export function maintenanceAllowed(
  seconds: number,
  held: { printing: boolean; pending: boolean },
  freeMB: number,
  battery: number,
) {
  return seconds >= 120 && !held.pending && !held.printing && freeMB >= 512 && battery >= 40;
}

export function printerGuide(label: string, document: string, backup: string) {
  const roll = Number(label.match(/(58|76|80) mm/)?.[1]);
  const mm = Number(document.match(/58|76|80/)?.[0]);
  const paper = !!mm && !!roll && (roll === mm || (roll === 80 && mm === 76));
  const model = label.includes('XP-80')
    ? 'Xprinter XP-80'
    : label.startsWith('SUNMI')
      ? 'SUNMI'
      : 'ESC/POS';
  const nominal = roll === 58 ? 384 : roll === 76 ? 512 : roll === 80 ? 576 : 0;
  const dots = Number(label.match(/(\d+) dots/)?.[1]) || nominal;
  const action =
    label === 'System dialog'
      ? 'Select the configured paper in Android'
      : /paper out|out of paper|cover open/i.test(label)
        ? 'Load paper and close the cover'
        : /failed|offline|disconnected|check connection/i.test(label)
          ? 'Check power and reconnect the printer'
          : !roll || dots > nominal || dots < 320 || dots % 8 !== 0
            ? 'Configure a thermal printer'
            : !paper
              ? 'Check the hotel paper size'
              : backup &&
                  backup !== 'No backup' &&
                  !/^(Online|USB attached|Bluetooth paired|SUNMI · Online|Connected · status unavailable)/.test(
                    backup,
                  )
                ? 'Check the backup printer'
                : 'Run calibration and inspect the test ticket';
  return {
    profile: dots ? model + ' · ' + roll + ' mm · ' + dots + ' dots' : 'Android system',
    action,
    eligible: action === 'Run calibration and inspect the test ticket',
  };
}
