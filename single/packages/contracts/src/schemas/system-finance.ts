import { z } from '../zod.js';
import { CurrencyCodeSchema } from './money.js';
export const SystemFinanceQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    currency: CurrencyCodeSchema.default('NGN'),
    propertyId: z.string().uuid().optional(),
    outletId: z.string().uuid().optional(),
    budgetPage: z.coerce.number().int().min(1).max(100000).default(1),
  })
  .strict()
  .refine(
    (q) => q.from <= q.to && (Date.parse(q.to) - Date.parse(q.from)) / 86400000 < 366,
    'Choose an ordered range of at most 366 days',
  )
  .refine(
    (q) => q.to <= new Date().toISOString().slice(0, 10),
    'The reporting end date cannot be in the future',
  )
  .refine((q) => !q.outletId || !!q.propertyId, 'Choose a property before choosing an outlet');
export type SystemFinanceQuery = z.infer<typeof SystemFinanceQuerySchema>;
export interface SystemFinanceReport {
  generatedAt: string;
  from: string;
  to: string;
  currency: string;
  availableCurrencies: string[];
  scope: {
    propertyCount: number;
    outletCount: number;
    propertyId: string | null;
    outletId: string | null;
  };
  totals: {
    completedOrderValueMinor: string;
    completedOrders: number;
    capturedMinor: string;
    captureCount: number;
    refundAdjustmentsMinor: string;
    retainedCaptureMinor: string;
    approvedExpenseMinor: string;
    expenseCount: number;
    knownItemCostMinor: string;
    costedLines: number;
    missingCostLines: number;
    unverifiedCostCurrencyLines: number;
  };
  exceptions: {
    pendingPayments: number;
    pendingPaymentMinor: string;
    failedPayments: number;
    refundPending: number;
    expenseApprovals: number;
    expenseApprovalMinor: string;
    openCashDays: number;
    compensatedOrders: number;
  };
  daily: Array<{
    date: string;
    capturedMinor: string;
    completedOrderValueMinor: string;
    expenseMinor: string;
  }>;
  paymentMethods: Array<{
    method: string;
    count: number;
    capturedMinor: string;
    refundAdjustmentsMinor: string;
  }>;
  categories: Array<{
    id: string;
    name: string;
    propertyName: string;
    count: number;
    amountMinor: string;
  }>;
  outlets: Array<{
    id: string;
    name: string;
    propertyName: string;
    completedOrders: number;
    completedOrderValueMinor: string;
    capturedMinor: string;
    expenseMinor: string;
  }>;
  unallocatedExpenseMinor: string;
  cash: {
    closeoutCount: number;
    varianceCount: number;
    varianceMinor: string;
    shortagesMinor: string;
    surplusesMinor: string;
  };
  budgets: {
    total: number;
    page: number;
    pageCount: number;
    pageSize: number;
    items: Array<{
      id: string;
      name: string;
      propertyName: string;
      outletName: string | null;
      categoryName: string | null;
      from: string;
      to: string;
      amountMinor: string;
      spentMinor: string;
      remainingMinor: string;
    }>;
  };
}
