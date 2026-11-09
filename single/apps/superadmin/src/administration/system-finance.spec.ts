import { describe, expect, it } from 'vitest';
import type { SystemFinanceReport } from '@hotelqr/contracts';
import { financeCsv, financeMoney } from './system-finance.js';
describe('financial presentation boundaries', () => {
  it('formats signed and large minor amounts without floating-point rounding', () => {
    expect(financeMoney('9007199254740993', 'NGN').replace(/\s+/g, ' ')).toBe(
      'NGN 90,071,992,547,409.93',
    );
    expect(financeMoney('-50', 'USD').replace(/\s+/g, ' ')).toBe('−USD 0.50');
  });
  it('escapes spreadsheet formulas in report names while preserving signed numeric minor units', () => {
    const report: SystemFinanceReport = {
      from: '2026-11-01',
      to: '2026-11-03',
      currency: 'NGN',
      generatedAt: '2026-11-09T12:00:00Z',
      scope: { propertyCount: 1, outletCount: 1, propertyId: null, outletId: null },
      availableCurrencies: ['NGN'],
      exceptions: {
        pendingPayments: 0,
        pendingPaymentMinor: '0',
        failedPayments: 0,
        refundPending: 0,
        expenseApprovals: 0,
        expenseApprovalMinor: '0',
        openCashDays: 0,
        compensatedOrders: 0,
      },
      budgets: { total: 0, page: 1, pageCount: 1, pageSize: 8, items: [] },
      totals: {
        completedOrderValueMinor: '100',
        completedOrders: 1,
        captureCount: 1,
        expenseCount: 0,
        costedLines: 0,
        capturedMinor: '100',
        refundAdjustmentsMinor: '0',
        retainedCaptureMinor: '100',
        approvedExpenseMinor: '0',
        knownItemCostMinor: '0',
        missingCostLines: 0,
        unverifiedCostCurrencyLines: 0,
      },
      unallocatedExpenseMinor: '0',
      outlets: [
        {
          id: 'outlet',
          name: '=SUM(1+1)',
          propertyName: '@EXTERNAL',
          completedOrders: 1,
          completedOrderValueMinor: '100',
          capturedMinor: '100',
          expenseMinor: '0',
        },
      ],
      categories: [],
      paymentMethods: [],
      daily: [],
      cash: {
        closeoutCount: 1,
        varianceCount: 1,
        varianceMinor: '-50',
        shortagesMinor: '50',
        surplusesMinor: '0',
      },
    };
    const csv = financeCsv(report);
    expect(csv).toContain('"\'=SUM(1+1)"');
    expect(csv).toContain('"\'@EXTERNAL"');
    expect(csv).toContain('"-50"');
    report.outlets[0]!.name = '  =SUM(1+1)';
    expect(financeCsv(report)).toContain('"\'  =SUM(1+1)"');
  });
});
