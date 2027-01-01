import type { Data } from './model.js';

// This build is for parallel runs only. Stored settings, admin privileges and
// provider secrets must never independently authorise sending money.
export function livePayrollEnabled(): boolean {
  return false;
}

export const blockedDuringPilot = ['Disburse', 'ReplaceTransfer', 'ExtraTransfer', 'Liquidity'];
export function blockedPayment(kind: string, v: Data): boolean {
  return (
    blockedDuringPilot.includes(kind) ||
    (['PayoutPolicy', 'TransferWindow'].includes(kind) && v.activation === 'Live') ||
    (kind === 'Exchange' && v.channel === 'Bank')
  );
}
export const pilotNotice =
  'Live salary payments and bank files are disabled. Use a rehearsal instead.';
