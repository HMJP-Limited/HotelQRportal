import type { Job, Route } from './printing';

export function printerState(label: string) {
  if (label.startsWith('Online') || label.startsWith('SUNMI · Online')) return 'online';
  if (label === 'System dialog') return 'system';
  if (/^(USB attached|Bluetooth paired|Connected · status unavailable)/.test(label))
    return 'unverified';
  return 'check';
}
export type Health = {
  confirmed?: boolean;
  route: Route;
  primary: ReturnType<typeof printerState>;
  backup: 'online' | 'check' | 'none' | 'unverified';
  checkedAt: number;
};
export function printerHealth(route: Route, primary: string, backup: string): Health {
  return {
    route,
    primary: printerState(primary),
    backup:
      backup === 'No backup'
        ? 'none'
        : printerState(backup) === 'online'
          ? 'online'
          : printerState(backup) === 'unverified'
            ? 'unverified'
            : 'check',
    checkedAt: Date.now(),
  };
}
export function rollAdvice(label: string, paper: string) {
  const width = Number(label.match(/(58|76|80) mm/)?.[1]);
  const expected = Number(paper.match(/58|76|80/)?.[0]);
  if (!width || !expected) return '';
  if (expected > width)
    return 'Document wider than roll. Match the width in Configure or choose smaller paper.';
  return expected === width
    ? 'Roll matches document'
    : 'Narrow document on wider roll. Check alignment.';
}
export function stats(jobs: Job[]) {
  const ms = jobs
    .flatMap((j) =>
      j.elapsedMs != null && j.elapsedMs >= 0 && j.elapsedMs <= 86400000 ? [j.elapsedMs] : [],
    )
    .sort((a, b) => a - b);
  return {
    samples: ms.length,
    p95Ms: ms[Math.ceil(ms.length * 0.95) - 1],
    medianMs: ms[Math.ceil(ms.length * 0.5) - 1],
    unresolved: jobs.filter((j) => /fail|uncertain|unknown|review/i.test(j.state) && !j.resolution)
      .length,
  };
}
