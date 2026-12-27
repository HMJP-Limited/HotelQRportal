import { available } from './windows-installers.js';

type Release = Parameters<typeof available>[0] & { channel: string };
type Device = {
  version: string | null;
  target: string | null;
  previous: string | null;
  channel: string;
  status: string | null;
  paused: boolean;
  hold?: string;
  changedAt?: string | null;
  seenAt?: string | null;
  percent?: number;
  blocker?: string;
};

export function deploymentStatus(releases: Release[], now = Date.now()) {
  // Server order already reflects patch precedence and signature verification.
  const signed = releases.filter((r) => available(r) && r.expires * 1000 > now);
  const versions = new Set(signed.map((r) => r.version));
  const latest = new Map<string, string>();
  for (const r of signed) {
    const edition = r.version.endsWith('-legacy') ? 'legacy' : 'standard';
    if (!latest.has(edition)) latest.set(edition, r.version);
    if (r.channel !== 'pilot' && !latest.has(edition + '-general'))
      latest.set(edition + '-general', r.version);
  }
  return (d: Device, offline: boolean) => {
    const edition = d.version?.endsWith('-legacy') ? 'legacy' : 'standard';
    const next = d.version
      ? latest.get(edition + (d.channel === 'pilot' ? '' : '-general'))
      : undefined;
    const rollback = d.previous && d.previous !== d.version ? d.previous : null;
    const problem =
      !!rollback &&
      (!versions.has(rollback) || rollback.endsWith('-legacy') !== d.version?.endsWith('-legacy'));
    const pending = !!d.target && d.target !== d.version;
    const unavailable =
      !!d.target &&
      pending &&
      (!versions.has(d.target) ||
        (!!d.version && d.target.endsWith('-legacy') !== d.version.endsWith('-legacy')));
    const changed = d.changedAt ? Date.parse(d.changedAt) : NaN;
    const stale = !!(
      pending &&
      !d.paused &&
      !d.hold &&
      Number.isFinite(changed) &&
      now - changed >= 60 * 60000
    );
    const last = d.seenAt ? Date.parse(d.seenAt) : NaN;
    const minutes = Number.isFinite(last) ? Math.max(0, Math.floor((now - last) / 60000)) : null;
    const failed = ['failed', 'recovered'].includes(d.status ?? '');
    const state =
      failed || unavailable || problem
        ? 'Review'
        : !d.version
          ? 'Awaiting setup'
          : d.paused
            ? 'Paused'
            : pending
              ? 'Pending'
              : !next
                ? 'Review'
                : next === d.version
                  ? 'Current'
                  : 'Other version';
    return {
      state,
      stale,
      minutes,
      recovery: problem
        ? 'Package missing or incompatible'
        : rollback
          ? 'Signed version in catalogue'
          : 'No prior version reported',
      next,
      offline,
      pending,
      problem,
      rollback,
      advice: failed
        ? 'Check the failure log'
        : unavailable
          ? 'Assigned release unavailable'
          : problem
            ? 'Review rollback release'
            : offline
              ? 'Check Windows connectivity'
              : !d.version
                ? 'Complete setup'
                : d.paused
                  ? 'Updates paused'
                  : d.hold === 'open_shift'
                    ? 'Wait for shift close'
                    : d.hold === 'scheduled'
                      ? 'Wait for maintenance window'
                      : pending && d.blocker && d.blocker !== 'idle'
                        ? 'Resolve POS hold'
                        : stale && d.status === 'dispatching'
                          ? 'Run diagnostics and check Windows updater service'
                          : stale && d.status === 'installing'
                            ? 'Confirm Windows setup status before retrying'
                            : stale
                              ? 'Review the last update report before retrying'
                              : pending
                                ? 'Follow delivery status'
                                : !next
                                  ? 'No eligible release'
                                  : state === 'Current'
                                    ? 'On latest eligible release'
                                    : 'Review before assigning',
    };
  };
}
