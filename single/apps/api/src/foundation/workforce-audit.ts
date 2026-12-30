import { amount, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';
type Row = Entry & {
  decision?: string | null;
  lines?: { employee: string; number: string; details: Data }[];
};
export function linkExceptions(rows: Row[], staff: { id: string }[]): Data[] {
  const files = rows.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  const ids = new Set(staff.map((x) => x.id));
  const counts = new Map<string, number>();
  const keys = (f: Data) =>
    [f.number?.trim().toUpperCase(), f.login].map((v, i) => (v ? i + '-' + v : ''));
  for (const { fields: f } of files)
    for (const k of keys(f)) if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  return files.flatMap(({ fields: f, id }) => {
    const [number, login] = keys(f);
    const issues = [
      !number ? 'Missing number' : counts.get(number)! > 1 ? 'Duplicate number' : '',
      !login
        ? 'Link existing account'
        : !ids.has(f.login)
          ? 'Review inactive or unavailable account'
          : counts.get(login)! > 1
            ? 'Account linked twice'
            : '',
    ].filter(Boolean);
    return issues.length
      ? [{ record: id.slice(-8), number: f.number || '—', next: issues.join(' · ') }]
      : [];
  });
}
