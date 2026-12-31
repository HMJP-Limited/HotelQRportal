import type { Entry } from './pay-engine.js';
import type { Data } from './model.js';
import { dayOffset, requireThat } from './model.js';
type Row = Entry & { author?: string; decision?: string | null };
export function onboarding(
  all: Row[],
  kind: string,
  v: Data,
  actor: string,
  day: string,
  target?: string,
) {
  const live = all.filter((r) => r.decision !== 'Declined' && r.id !== target);
  if (kind === 'StaffInvite') {
    requireThat(
      v.login && v.verifiedThrough >= day && v.verifiedThrough <= dayOffset(day, 30),
      'Choose a login and an expiry within 30 days',
    );
    requireThat(
      !live.some(
        (r) =>
          r.fields.login === v.login &&
          (r.kind === 'Employee' || (r.kind === 'StaffInvite' && r.fields.verifiedThrough >= day)),
      ),
      'Check existing files and outstanding invitations',
    );
  }
  if (kind === 'Starter') {
    requireThat(
      live.some(
        (r) =>
          r.kind === 'StaffInvite' &&
          r.id === v.inviteId &&
          r.decision === 'Approved' &&
          r.fields.login === actor &&
          r.fields.verifiedThrough >= day,
      ),
      'Use your own current invitation',
    );
    requireThat(
      !live.some(
        (r) =>
          (r.kind === 'Starter' && r.fields.inviteId === v.inviteId) ||
          (r.kind === 'Employee' && r.fields.login === actor),
      ),
      'Existing submission or employee file',
    );
    for (const value of [v.documentReference, v.pensionReference, v.taxReference, v.bank])
      requireThat(!/\d{8}/.test(value.replace(/[ -]/g, '')), 'Use references only');
  }
}
export function completeness(rows: Entry[], today: string): Data[] {
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((e) => {
      const own = rows.filter((r) => r.fields.employee === e.id);
      const checks = ['Profile', 'Contract', 'Document', 'JoinCheck', 'Bank', 'FileReview'];
      const missing = checks.filter(
        (k) =>
          !own.some(
            (r) => r.kind === k && (r.fields.verifiedThrough || r.fields.end || today) >= today,
          ),
      );
      const duplicate = rows.some(
        (r) =>
          r.kind === 'Employee' &&
          r.id !== e.id &&
          (r.fields.contact === e.fields.contact ||
            r.fields.legalName?.trim().toLowerCase() === e.fields.legalName?.trim().toLowerCase()),
      );
      return {
        number: e.fields.number,
        department: e.fields.department,
        completion: Math.round((100 * (checks.length - missing.length)) / checks.length) + '%',
        missing: missing.join(', ') || '—',
        identity: duplicate ? 'Check name or contact' : 'No duplicate detected',
      };
    });
}

export function gates(rows: Entry[], matrix: Data[], day: string): Data[] {
  const seen = new Set<string>();
  return rows
    .filter((r) => r.kind === 'ReadinessGate')
    .flatMap(({ fields: f }) => {
      if (seen.has(f.serviceTeam)) return [];
      seen.add(f.serviceTeam);
      const checks = matrix.filter((t) => t.serviceTeam === f.serviceTeam);
      const status =
        f.activation !== 'Live'
          ? 'Paused'
          : f.verifiedThrough < day
            ? 'Expired'
            : !checks.length || checks.some((c) => c.status !== 'Verified')
              ? 'Review evidence'
              : 'Live';
      return [
        {
          serviceTeam: f.serviceTeam,
          owner: f.owner,
          status,
          verifiedThrough: f.verifiedThrough,
          reference: f.reference,
        },
      ];
    });
}
