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
