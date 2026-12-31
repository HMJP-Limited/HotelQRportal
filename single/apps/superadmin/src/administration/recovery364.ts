type Evidence = {
  ready: boolean;
  plan: { frequency: string; enabled: boolean };
  latest: { at: string } | null;
  rehearsal?: { at: string; passed: boolean; seconds?: number } | null;
  history: { ok?: boolean }[];
  retry: { at: string } | null;
  key: string | null;
  escrow: { key: string } | null;
};
export function incidents(db: Evidence, secondary: boolean, now = Date.now()) {
  const age = (at?: string) => {
    const ms = now - Date.parse(at ?? '');
    return Number.isFinite(ms) && ms >= 0 ? ms / 3600000 : Infinity;
  };
  const actions: string[] = [];
  const limit =
    ({ daily: 26, weekly: 170, monthly: 770 } as Record<string, number>)[db.plan.frequency] ?? 26;
  if (!db.ready || !db.plan.enabled)
    actions.push('Critical · Administrator to check backup configuration and scheduling');
  if (age(db.latest?.at) > limit)
    actions.push('Critical · Operations to run an offsite snapshot and verify its receipt');
  if (db.history.find((e) => e.ok !== undefined)?.ok === false)
    actions.push(
      'Critical · Review failed operation' +
        (db.retry ? ' · Retry due ' + db.retry.at : ' · No retry scheduled'),
    );
  if (!db.key || db.escrow?.key !== db.key)
    actions.push('Critical · Verify custody of the current recovery key');
  if (!db.rehearsal?.passed || age(db.rehearsal.at) >= 192)
    actions.push('Review · Repeat the isolated database restore and record elapsed time');
  if (!secondary)
    actions.push('Review · Verify a second independent copy of the latest database archive');
  return actions;
}
