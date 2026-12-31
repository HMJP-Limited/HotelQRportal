import { describe, expect, it } from 'vitest';
import {
  breakdown,
  executiveCSV,
  executivePages,
} from '../../../../packages/report-ui/src/executive-report.js';
import type { Entry } from '../../../../packages/report-ui/src/owner-orders.js';
describe('executive order workspace', () => {
  it('keeps beneficiary and reporting pages separate', () => {
    expect(executivePages({ canOpen: false, admin: true })).toEqual([]);
    expect(executivePages({ canOpen: true, canBenefit: true }).map((r) => r.id)).toEqual([
      'overview',
      'inbox',
      'mine',
    ]);
    expect(executivePages({ canOpen: true, canReport: true }).map((r) => r.id)).toEqual([
      'overview',
      'inbox',
      'all',
      'reports',
      'audit',
    ]);
    expect(
      executivePages({
        canOpen: true,
        admin: true,
        canReport: true,
        canBenefit: true,
        canSubmit: true,
      }),
    ).toHaveLength(9);
  });
  it('respects a disabled statement grant even when the register includes personal orders', () => {
    expect(
      executivePages({
        canOpen: true,
        canBenefit: false,
        canReport: true,
        entries: [{ mine: true, own: false }],
      }).map((r) => r.id),
    ).not.toContain('mine');
  });
  it('keeps two beneficiaries with the same name separate and counts each current outcome once', () => {
    const rows = ['requested', 'covered', 'personal', 'approved', 'waste', 'cancelled'].map(
      (state, i) =>
        ({
          state,
          beneficiaryId: i === 5 ? 'b' : 'a',
          name: 'Alex',
          amount: 10000,
          created: '2026-12-29',
        }) as Entry,
    );
    expect(breakdown(rows, 'Beneficiary', (s) => s)).toEqual([
      ['Alex', '5', '₦500.00', '₦100.00', '₦100.00', '₦100.00', '₦100.00', '₦100.00'],
      ['Alex', '1', '₦100.00', '₦0.00', '₦0.00', '₦0.00', '₦0.00', '₦0.00'],
    ]);
  });
  it('quotes exported names and prevents spreadsheet formulas in order notes', () => {
    expect(executiveCSV([['="yes"', ' Alex, Jr', ' @row']])).toBe(
      '\ufeff"\'=""yes"""," Alex, Jr","\' @row"',
    );
  });
});
