import { devices, simulateClock } from './clock-punch.js';
import { interval, money } from './pay-engine.js';
import { requireThat, type Data } from './model.js';
export function attendanceLab(v: Data): Data[] {
  const selected = devices.filter((m) => v.model === 'All' || v.model === m);
  requireThat(selected.length > 0, 'Choose a model');
  return selected.flatMap((model) =>
    ['Normal', 'Overnight', 'Duplicate', 'Missing exit', 'Offline replay', 'Clock drift'].map(
      (scenario) => {
        const start = scenario === 'Overnight' ? '2026-05-01T21:00' : '2026-05-01T09:00';
        const stop = scenario === 'Overnight' ? '2026-05-02T05:00' : '2026-05-01T17:00';
        const punches = new Set<string>();
        let duplicate = 0,
          issue = '',
          worked = 0;
        for (const direction of scenario === 'Missing exit'
          ? ['IN']
          : scenario === 'Duplicate'
            ? ['IN', 'IN', 'OUT']
            : ['IN', 'OUT']) {
          try {
            const punch = simulateClock(
              model,
              direction === 'IN' ? start : stop,
              direction,
              scenario === 'Clock drift' ? 360001 : 0,
            );
            if (punches.has(punch.id)) {
              duplicate++;
              continue;
            }
            punches.add(punch.id);
            if (direction === 'OUT')
              worked = interval({ arrival: start, departure: stop, breakMinutes: '30' }).minutes;
          } catch {
            issue = 'Rejected';
            break;
          }
        }
        const expected = scenario === 'Missing exit' || scenario === 'Clock drift' ? 0 : 450;
        return {
          model,
          scenario,
          transport:
            scenario === 'Offline replay' ? 'Queued · re-signed on reconnect' : 'Immediate',
          result: issue || (worked ? 'Paired' : 'Review missing exit'),
          duplicates: String(duplicate),
          minutes: String(worked),
          expectedPay: money(expected * 1000),
          payAt600PerHour: money(worked * 1000),
          check:
            worked === expected &&
            duplicate === Number(scenario === 'Duplicate') &&
            (issue === 'Rejected') === (scenario === 'Clock drift')
              ? 'Pass'
              : 'Investigate',
        };
      },
    ),
  );
}
