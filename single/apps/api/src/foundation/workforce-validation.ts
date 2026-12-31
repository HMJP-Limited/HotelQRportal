import { devices, simulateClock } from './clock-punch.js';
import { outcomes, rehearsal } from './treasury-rehearsal.js';
import { amount, type Data } from './model.js';
import { money, type Entry } from './pay-engine.js';
import { schemes } from './workforce-forms.js';
import { departmentMetrics, trials } from './workforce-launch.js';

type Evidence = Entry & {
  author?: string;
  reviewer?: string | null;
  decision?: string | null;
  lines?: { employee: string; number: string; details: Data }[];
};

export function clockChecks(): Data[] {
  return devices.map((model) => {
    const punch = (direction: string, at: string, drift = 0) =>
      simulateClock(model, '2026-05-' + at, direction, drift);
    const start = punch('IN', '03T22:00'),
      end = punch('OUT', '04T06:00'),
      seen = new Map<string, string>();
    function receive(event: typeof start) {
      const prev = seen.get(event.id);
      if (prev) return prev === event.digest ? 'Duplicate ignored' : 'Conflict blocked';
      seen.set(event.id, event.digest);
      return 'Recorded';
    }
    receive(start);
    receive(end);
    let drift = 'Unexpected acceptance';
    try {
      punch('IN', '03T22:00', 300001);
    } catch {
      drift = 'Expired event blocked';
    }
    return {
      model,
      mode: 'Synthetic signed events',
      overnightMinutes: String((Date.parse(end.at + 'Z') - Date.parse(start.at + 'Z')) / 60000),
      replay: receive(punch('IN', '03T22:00')),
      changedReplay: receive(punch('IN', '03T22:01')),
      drift,
      events: String(seen.size),
    };
  });
}

export function transferChecks(): Data[] {
  return ['Paystack', 'Monnify', 'Flutterwave', 'CoralPay'].flatMap((gateway) =>
    outcomes.map((scenario) => {
      const sample = rehearsal(
        { scenario, gateway, reference: 'DEMO', value: '2000', budget: '2000' },
        [{ employee: 'DEMO', number: 'TEST', details: { net: '1000' } }],
        new Set(['DEMO']),
      )[0]!;
      return {
        gateway,
        scenario,
        mode: 'Simulation only',
        debited: sample.debited,
        reserved: sample.reserved,
        available: sample.available,
        action: sample.action,
        reconciliation:
          amount(sample.debited) + amount(sample.available) + amount(sample.reserved) === 200000
            ? 'Balanced'
            : 'Investigate',
      };
    }),
  );
}

export function contractChecks(rows: Entry[], day: string): Data[] {
  const active = (f: Data) => f.start <= day && f.end >= day;
  return rows
    .filter((r) => r.kind === 'Employee')
    .map((e) => {
      const terms = rows
        .filter((r) => r.kind === 'Contract' && r.fields.employee === e.id && active(r.fields))
        .sort((a, b) => b.fields.start.localeCompare(a.fields.start));
      const f = terms[0]?.fields;
      const scale =
        f &&
        rows
          .filter((r) => r.kind === 'Grade' && r.fields.code === f.grade && r.fields.start <= day)
          .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
      const issues = [
        !e.fields.department && 'Department missing',
        !f && 'Signed terms missing',
        f && !scale && 'Grade unavailable',
        terms.length > 1 && terms[1]?.fields.start === f?.start && 'Conflicting start dates',
        !e.fields.login && 'Account unlinked',
        !rows.some(
          (r) =>
            r.kind === 'Profile' && r.fields.employee === e.id && r.fields.verifiedThrough >= day,
        ) && 'Check current profile',
      ].filter(Boolean);
      return {
        staff: e.fields.number,
        department: e.fields.department || '—',
        grade: f?.grade || '—',
        scale: scale?.title || '—',
        effective: scale?.start || '—',
        end: f?.end || '—',
        action: issues.join(' · ') || 'Ready for review',
      };
    });
}

export function parallelChecks(rows: Evidence[]): Data[] {
  const refs = rows.filter((r) => r.kind === 'ParallelLedger');
  const runs = rows.filter((r) => r.kind === 'Run');
  return Array.from(new Set([...refs, ...runs].map((r) => r.fields.period)))
    .sort()
    .reverse()
    .map((period) => {
      const baseline = new Map<string, Data>();
      for (const { fields: f } of refs)
        if (f.period === period && !baseline.has(f.employee)) baseline.set(f.employee, f);
      const live = runs.find((r) => r.fields.period === period);
      const lines = live?.lines ?? [];
      const byId = new Map(lines.map((l) => [l.employee, l.details]));
      const ids = new Set([...baseline.keys(), ...byId.keys()]);
      let exceptions = 0;
      const totals: Data = {};
      for (const k of [
        'gross',
        'paye',
        'employeePension',
        'otherDeductions',
        'net',
        'employerCost',
      ]) {
        let delta = 0;
        for (const id of ids) {
          const a = byId.get(id),
            b = baseline.get(id);
          const computed = !a
            ? 0
            : k === 'otherDeductions'
              ? amount(a.gross) - amount(a.net) - amount(a.paye) - amount(a.employeePension)
              : amount(a[k]);
          const diff = computed - (b ? amount(b[k]) : 0);
          if (diff) exceptions++;
          delta += diff;
        }
        totals[k + 'Delta'] = money(delta);
      }
      const missing = [...ids].filter((id) => !baseline.has(id) || !byId.has(id)).length;
      return {
        period,
        register: String(baseline.size),
        payroll: String(lines.length),
        missing: String(missing),
        duplicates: String(lines.length - byId.size),
        ...totals,
        componentDifferences: String(exceptions),
        action:
          !ids.size || missing || exceptions || lines.length !== byId.size
            ? 'Investigate before sign-off'
            : 'Matched · independent review required',
      };
    });
}

export function filingChecks(rows: Evidence[]): Data[] {
  const fields = [
    'paye',
    'employeePension',
    'employerPension',
    'nhf',
    'health',
    'employerHealth',
    'nsitf',
    'itf',
  ];
  return rows
    .filter((r) => r.kind === 'Run')
    .flatMap((run) =>
      schemes.map((scheme, i) => {
        const period = run.fields.period,
          lines = run.lines ?? [];
        const value = lines.reduce((n, l) => n + amount(l.details[fields[i]!] || '0'), 0);
        const calendar = rows.filter(
          (r) =>
            r.kind === 'Calendar' && r.fields.scheme === scheme && r.fields.payPeriod === period,
        );
        const paid = calendar.reduce(
          (sum, c) =>
            sum +
            amount(
              rows.find((r) => r.kind === 'Filing' && r.fields.calendar === c.id)?.fields.value ||
                '0',
            ),
          0,
        );
        const checks = calendar.map((c) => {
          const linked = rows.filter((r) => r.fields.calendar === c.id);
          const receipt = linked.find((r) => r.kind === 'PortalReceipt');
          const proof = linked.find((r) => r.kind === 'Filing');
          return [
            !rows.some(
              (r) =>
                r.kind === 'FilingLayout' &&
                r.fields.scheme === scheme &&
                r.fields.authority === c.fields.authority,
            ) && 'Cover',
            receipt?.fields.response !== 'Accepted' && 'Receipt',
            (!proof?.reviewer || proof.reviewer === proof.author) && 'Independent review',
          ]
            .filter(Boolean)
            .join(', ');
        });
        return {
          period,
          scheme,
          expected: money(value),
          filed: money(paid),
          difference: money(value - paid),
          schedules: String(calendar.length),
          action: !calendar.length
            ? value
              ? 'Schedule missing'
              : 'Confirm applicability'
            : checks.filter(Boolean).join(' · ') ||
              (value !== paid ? 'Investigate filed amount' : 'Amounts matched · review documents'),
        };
      }),
    );
}

export function independentChecks(rows: Evidence[], day: string): Data[] {
  return [...Object.keys(departmentMetrics), 'Property'].flatMap((department) =>
    trials
      .filter(
        (_, i) =>
          department === 'Property' ||
          [0, 2, 3].includes(i) ||
          (department === 'Accounts' && (i === 1 || i >= 6)),
      )
      .map((test) => {
        const proof = rows.find(
          (r) =>
            r.kind === (department === 'Property' ? 'Acceptance' : 'DepartmentTrial') &&
            r.fields.trialArea === test &&
            (department === 'Property' || r.fields.serviceTeam === department),
        );
        const f = proof?.fields;
        const action = !proof
          ? 'Collect evidence'
          : proof.decision !== 'Approved' || !proof.reviewer || proof.author === proof.reviewer
            ? 'Independent decision required'
            : !f?.reference ||
                f.milestoneStatus !== 'Completed' ||
                !f.day ||
                f.day > day ||
                !f.verifiedThrough ||
                f.verifiedThrough < day
              ? 'Renew evidence'
              : 'Verified';
        return {
          department,
          test,
          owner: f?.owner || 'Unassigned',
          reference: f?.reference || '—',
          expiry: f?.verifiedThrough || '—',
          action,
        };
      }),
  );
}
