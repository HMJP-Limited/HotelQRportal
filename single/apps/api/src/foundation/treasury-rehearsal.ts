import { amount, requireThat, type Data } from './model.js';
import { money } from './pay-engine.js';
export const outcomes = [
  'Cleared',
  'Rejected',
  'Delayed',
  'Reversed',
  'Timeout',
  'Duplicate callback',
  'Account mismatch',
];
export function rehearsal(
  fields: Data,
  net: { number: string; details: Data; employee: string }[],
  ready: Set<string>,
) {
  let available = amount(fields.value);
  const limit = amount(fields.budget);
  requireThat(
    available > 0 &&
      limit > 0 &&
      net.length &&
      new Set(net.map((x) => x.employee)).size === net.length,
    'Check run, balance, limit and duplicate beneficiaries',
  );
  const total = net.reduce((s, x) => s + amount(x.details.net), 0);
  const blocked =
    total > limit
      ? 'Above batch limit'
      : total > available
        ? 'Insufficient funds'
        : net.some((x) => +x.details.net && !ready.has(x.employee))
          ? 'Incomplete beneficiary checks'
          : '';
  return net.map(({ employee, number, details }, i) => {
    const n = amount(details.net);
    const result = !n ? 'No payment' : blocked || fields.scenario;
    const debit = ['Cleared', 'Duplicate callback'].includes(result) ? n : 0;
    const reserved = ['Timeout', 'Delayed'].includes(result) ? n : 0;
    available -= debit + reserved;
    return {
      simulation: fields.gateway,
      reference: fields.reference + '-' + (i + 1),
      staff: number,
      beneficiary: ready.has(employee) ? 'Verified' : 'Check details',
      net: details.net,
      result,
      debited: money(debit),
      reserved: money(reserved),
      available: money(available),
      action: blocked
        ? 'Resolve before release'
        : reserved
          ? 'Query original reference · never resend'
          : result === 'Reversed'
            ? 'Reconcile reversal and investigate'
            : result === 'Rejected'
              ? 'Review rejection before replacement'
              : result === 'Account mismatch'
                ? 'Stop and reverify'
                : result === 'Duplicate callback'
                  ? 'Second notification ignored'
                  : 'No action',
    };
  });
}

export function quote(amounts: number[], fee: number, rate: number, balance: number) {
  const fees = amounts
    .filter((n) => n > 0)
    .reduce((total, n) => total + fee + Math.round((n * rate) / 10000), 0);
  const required = amounts.reduce((sum, n) => sum + n, fees);
  requireThat(Number.isSafeInteger(required), 'Check funding amounts');
  return {
    fees: (fees / 100).toFixed(2),
    required: (required / 100).toFixed(2),
    shortfall: (Math.max(0, required - balance) / 100).toFixed(2),
  };
}
