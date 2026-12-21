export type Property = { id: string; name: string; baseCurrency: string; timeZone: string };
export type Outlet = {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
  status: string;
};
export type Category = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
};
export type Supplier = {
  id: string;
  name: string;
  email?: string | null;
  contactName?: string | null;
  phone?: string | null;
  status: string;
};
export type Expense = {
  id: string;
  outletId?: string | null;
  categoryId: string;
  supplierId?: string | null;
  businessDayId?: string | null;
  incurredOn: string;
  amountMinor: number;
  currency: string;
  status: string;
  remarks: string;
  category: Category;
  supplier?: Supplier | null;
  outlet?: Outlet | null;
  paymentMethod: string;
  reference?: string | null;
  createdBy: string;
  decisionReason?: string | null;
};
export type Budget = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  outletId?: string | null;
  categoryId?: string | null;
  category?: Category | null;
  outlet?: Outlet | null;
};
export type Recurring = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  frequency: string;
  interval: number;
  nextDueOn: string;
  isActive: boolean;
  outletId?: string | null;
  categoryId: string;
  supplierId?: string | null;
  startsOn: string;
  endsOn?: string | null;
  remarks?: string | null;
};
export type BusinessDay = {
  id: string;
  outletId: string;
  businessDate: string;
  status: string;
  openingFloatMinor: number;
  currency: string;
  expectedClosingCashMinor?: number | null;
  countedClosingCashMinor?: number | null;
  varianceMinor?: number | null;
  outlet?: Outlet;
  opener?: { name: string };
  closer?: { name: string };
};
export type Preview = {
  businessDayId: string;
  currency: string;
  openingFloatMinor: number;
  cashSalesMinor: number;
  movementNetMinor: number;
  expectedClosingCashMinor: number;
  shifts?: Array<{
    id: string;
    registerName: string;
    collectedMinor: number;
    countedMinor: number | null;
    expectedMinor: number | null;
  }>;
  cashOrders: Array<{ id: string; number: string; totalMinor: number }>;
  movements: Array<{
    id: string;
    type: string;
    signedAmountMinor: number;
    reason: string;
    createdAt: string;
  }>;
};
export type Report = {
  currency: string;
  revenueMinor: number;
  costOfGoodsMinor: number;
  grossProfitMinor: number | null;
  operatingExpenseMinor: number;
  operatingContributionMinor: number | null;
  missingCostLines: number;
  expenseCount: number;
  byCategory: Array<{ categoryId: string; name: string; amountMinor: number; count: number }>;
  daily: Array<{ date: string; amountMinor: number }>;
  budgets: Array<Budget & { spentMinor: number; remainingMinor: number; utilization: number }>;
};
export type Edit =
  | { kind: 'expense'; item?: Expense }
  | { kind: 'decision'; item: Expense; decision: 'submit' | 'approve' | 'reject' | 'void' }
  | { kind: 'category'; item?: Category }
  | { kind: 'supplier'; item?: Supplier }
  | { kind: 'budget'; item?: Budget }
  | { kind: 'recurring'; item?: Recurring }
  | { kind: 'open' }
  | { kind: 'movement' | 'close' | 'day'; item: BusinessDay }
  | { kind: 'generate' }
  | { kind: 'toggle-category'; item: Category }
  | { kind: 'toggle-supplier'; item: Supplier }
  | { kind: 'toggle-recurring'; item: Recurring };
export type Write = { path: string; method?: string; body?: unknown };
export const outletName = (outlet?: Outlet | null) =>
  outlet ? (outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? 'Outlet') : 'Property-wide';
