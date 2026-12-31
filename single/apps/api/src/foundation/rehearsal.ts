import { devices, simulateClock } from './clock-punch.js';
import { interval, money } from './pay-engine.js';
import { requireThat, type Data } from './model.js';
export function attendanceLab(v: Data): Data[] {
  const selected = devices.filter((m) => v.model === 'All' || v.model === m);
  requireThat(selected.length > 0, 'Choose a model');
  return selected.flatMap((model) =>
    [
      'Normal',
      'Overnight',
      'Duplicate',
      'Missing exit',
      'Offline replay',
      'Clock drift',
      'Late start',
      'Extended shift',
      'Reconnect',
      'Corrected clock',
      'Delayed punch',
    ].map((scenario) => {
      const start =
        scenario === 'Late start'
          ? '2026-05-01T09:30'
          : scenario === 'Overnight'
            ? '2026-05-01T21:00'
            : '2026-05-01T09:00';
      const stop =
        scenario === 'Extended shift'
          ? '2026-05-01T19:00'
          : scenario === 'Overnight'
            ? '2026-05-02T05:00'
            : '2026-05-01T17:00';
      const punches = new Set<string>();
      let duplicate = 0,
        issue = '',
        worked = 0;
      const recovered = scenario === 'Corrected clock' || scenario === 'Delayed punch';
      let staleRejected = false;
      if (recovered) {
        try {
          simulateClock(model, start, 'IN', 420000);
        } catch {
          staleRejected = true;
        }
      }
      const reconnect = scenario === 'Reconnect';
      const pending: string[] = [];
      if (reconnect) pending.push('IN', 'OUT', 'OUT');
      for (const direction of reconnect
        ? pending
        : scenario === 'Missing exit'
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
      const expected =
        scenario === 'Late start'
          ? 420
          : scenario === 'Extended shift'
            ? 570
            : scenario === 'Missing exit' || scenario === 'Clock drift'
              ? 0
              : 450;
      return {
        model,
        scenario,
        transport: reconnect
          ? 'Disconnected · upload and retry on reconnect'
          : recovered
            ? 'Reject stale envelope · re-sign original event'
            : scenario === 'Offline replay'
              ? 'Queued · re-signed on reconnect'
              : 'Immediate',
        result: issue || (worked ? 'Paired' : 'Review missing exit'),
        duplicates: String(duplicate),
        minutes: String(worked),
        lateMinutes: scenario === 'Late start' ? '30' : '0',
        excessForReview: String(Math.max(0, worked - 450)),
        expectedPay: money(expected * 1000),
        payAt600PerHour: money(worked * 1000),
        check:
          worked === expected &&
          staleRejected === recovered &&
          duplicate === Number(reconnect || scenario === 'Duplicate') &&
          (issue === 'Rejected') === (scenario === 'Clock drift')
            ? 'Pass'
            : 'Investigate',
      };
    }),
  );
}

import { payslip, type Entry } from './pay-engine.js';
import { amount } from './model.js';
export function sandbox(v: Data): Data[] {
  const n = Number(v.count),
    months = Number(v.months),
    base = Number(v.base);
  requireThat(
    [
      [n, 1, 30],
      [months, 1, 12],
      [base, 100000, 10000000],
    ].every(([x, min, max]) => Number.isInteger(x) && x >= min && x <= max) &&
      [
        'Success',
        'Failed',
        'Partial',
        'Reversed',
        'Corrected',
        'Delayed',
        'Replay',
        'Switch requested',
        'Statement mismatch',
        'Provider offline',
        'Timeout',
        'Mixed batch',
        'Destination changed',
      ].includes(v.scenario),
    'Check sandbox limits',
  );
  const options = {
    housing: 60000,
    transport: 30000,
    meal: 5000,
    holiday: 0,
    pool: 0,
    hours: 0,
    hourly: 0,
    unpaid: 0,
  };
  for (const key of Object.keys(options) as (keyof typeof options)[]) {
    const x = Number(v[key] ?? options[key]);
    requireThat(
      Number.isInteger(x) &&
        x >= 0 &&
        x <= (key === 'hours' ? 200 : key === 'unpaid' ? 20 : 10000000),
      'Check payroll assumption ' + key,
    );
    options[key] = x;
  }
  requireThat(!options.hours || options.hourly > 0, 'Provide overtime rate');
  const samples: Data[] = [];
  for (let i = 1; i <= n; i++) {
    const employee = 'SIM-' + String(i).padStart(3, '0'),
      start = '2026-01-01',
      salary = {
        basic: String(base),
        housing: String(options.housing),
        transport: String(options.transport),
        other: '0',
      };
    const rows: Entry[] = [];
    const add = (kind: string, fields: Data) =>
      rows.unshift({ kind, id: kind + rows.length, fields });
    add('Policy', {
      start,
      minimum: '70000',
      preview: 'Enabled',
      PAYE: 'Enabled',
      employeeRate: '8',
      employerRate: '10',
      'Employee pension': 'Enabled',
      'Employer pension': 'Enabled',
      'Employee health': 'Exempt',
      'Employer health': 'Exempt',
      NSITF: 'Enabled',
      ITF: 'Enabled',
      trainingRate: '1',
      compensationRate: '1',
    });
    add('Grade', { ...salary, start, code: 'S1' });
    add('StepPolicy', { start, grade: 'S1', percent: '0', unpaidRule: 'Prorate' });
    add('Contract', { employee, start, end: '2026-12-31', grade: 'S1' });
    add('Declaration', { employee, year: '2026', rent: '0', otherRelief: '0' });
    const exit = i % 6 === 0;
    if (exit) add('Exit', { employee, day: '2026-06-30' });
    else
      add('Salary', {
        ...salary,
        basic: String(Math.round(base * 1.1)),
        employee,
        start: '2026-07-01',
        end: '2026-12-31',
      });
    for (let j = 1; j <= months; j++) {
      const period = '2026-' + String(j).padStart(2, '0');
      if (exit && j > 6) continue;
      for (const [category, value] of Object.entries({
        'Meal allowance': options.meal,
        'Holiday allowance': options.holiday,
      }))
        if (value) add('Adjustment', { employee, period, category, value: String(value) });
      if (options.unpaid)
        add('Leave', {
          employee,
          leaveType: 'Unpaid',
          start: period + '-01',
          end: period + '-' + String(options.unpaid).padStart(2, '0'),
        });
      if (options.hours)
        add('Overtime', {
          employee,
          period,
          minutes: String(options.hours * 60),
          hourlyRate: String(options.hourly),
        });
      if (options.pool) {
        add('Pool', {
          period,
          amount: String(options.pool),
          points: String(j > 6 ? n - Math.floor(n / 6) : n),
        });
        const poolId = rows[0].id;
        for (let k = 1; k <= i; k++)
          if (j <= 6 || k % 6)
            add('Points', { poolId, employee: 'SIM-' + String(k).padStart(3, '0'), points: '1' });
      }
      const line: Data = payslip(rows, employee, period);
      const net = amount(line.net),
        paid = [
          'Failed',
          'Reversed',
          'Delayed',
          'Switch requested',
          'Provider offline',
          'Timeout',
          'Destination changed',
        ].includes(v.scenario)
          ? 0
          : v.scenario === 'Mixed batch' && i % 2 === 0
            ? 0
            : v.scenario === 'Partial'
              ? Math.floor(net / 2)
              : net;
      const uncertain = [
        'Delayed',
        'Switch requested',
        'Provider offline',
        'Timeout',
        'Destination changed',
      ].includes(v.scenario);
      const statement = v.scenario === 'Statement mismatch' ? Math.max(0, paid - 100) : paid;
      const callbacks = v.scenario === 'Replay' ? [1, 1] : [1];
      const posted = new Set(callbacks).size * paid;
      samples.push({
        reference: employee + '-' + period,
        duplicateEvents: String(callbacks.length - new Set(callbacks).size),
        held: money(uncertain ? net : 0),
        statement: money(statement),
        statementVariance: money(posted - statement),
        switchGateway:
          uncertain || posted || v.scenario === 'Reversed'
            ? 'Blocked'
            : 'Confirm terminal failure and obtain fresh approval',
        action:
          v.scenario === 'Destination changed'
            ? 'Freeze and independently verify new bank details'
            : uncertain
              ? 'Query original transfer before retry'
              : statement !== posted
                ? 'Resolve bank variance'
                : posted !== net
                  ? 'Review outstanding amount independently'
                  : 'Obtain independent sign-off',
        monthLock:
          statement === posted &&
          net === posted &&
          !uncertain &&
          amount(line.gross) === net + amount(line.deductions)
            ? 'Ready for review'
            : 'Blocked',
        employee,
        period,
        event:
          exit && j === 6
            ? i % 12
              ? 'Resignation'
              : 'Termination'
            : j === 7
              ? 'Promotion'
              : 'Monthly',
        gross: line.gross,
        deductions: line.deductions,
        paye: line.paye,
        pension: line.employeePension,
        employerPension: line.employerPension,
        employerCost: line.employerCost,
        serviceShare: line.serviceShare,
        unpaidDays: String(options.unpaid),
        net: line.net,
        payment: v.scenario,
        initial: money(
          v.scenario === 'Failed' || v.scenario === 'Corrected'
            ? 0
            : v.scenario === 'Reversed'
              ? net
              : paid,
        ),
        reversed: money(v.scenario === 'Reversed' ? net : 0),
        retry: money(v.scenario === 'Corrected' ? net : 0),
        outstanding: money(net - paid),
        check:
          amount(line.gross) !== net + amount(line.deductions)
            ? 'Imbalance'
            : net === paid && statement === posted
              ? 'Balanced'
              : 'Review',
      });
    }
  }
  return samples;
}
