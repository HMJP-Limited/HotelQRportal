import { z } from '../zod.js';
import { MoneyMinorSchema } from './money.js';

export const OverviewPeriodSchema = z.enum(['24h', '7d', '30d']);
export type OverviewPeriod = z.infer<typeof OverviewPeriodSchema>;
const count = z.number().int().nonnegative();
const states = z.array(z.object({ status: z.string(), count }));
const queue = z.object({ pending: count, failed: count });
export const SystemOverviewSchema = z.object({
  period: z.object({
    key: OverviewPeriodSchema,
    from: z.string().datetime(),
    to: z.string().datetime(),
  }),
  coverage: z.object({
    properties: count,
    outlets: count,
    acceptingOutlets: count,
    rooms: count,
    tables: count,
    activeQrCards: count,
    activeProducts: count,
    availableMenuEntries: count,
    unavailableMenuEntries: count,
    guestSessions15m: count,
    newSessions: count,
  }),
  orders: z.object({
    placed: count,
    completed: count,
    cancelled: count,
    currentOpen: count,
    olderOpen: count,
    atRiskCurrent: count,
    ready: count,
    byStatus: states,
    trend: z.array(z.object({ from: z.string().datetime(), to: z.string().datetime(), count })),
  }),
  finance: z.object({
    currencies: z.array(
      z.object({
        currency: z.string(),
        completedOrderValueMinor: MoneyMinorSchema,
        capturedPaymentsMinor: MoneyMinorSchema,
        approvedExpensesMinor: MoneyMinorSchema,
      }),
    ),
    pendingPayments: count,
    failedPaymentsInPeriod: count,
    openCashDays: count,
    expenseApprovals: count,
  }),
  people: z.object({
    byStatus: states,
    active: count,
    signedIn24h: count,
    onShift: count,
    mfaEnabled: count,
    ssoEnabledProperties: count,
  }),
  service: z.object({ open: count, claimed: count, completedInPeriod: count }),
  inventory: z.object({
    trackedProducts: count,
    locations: count,
    outOfStockLocations: count,
    reviewRequired: count,
  }),
  queues: z.object({ printing: queue, invoices: queue, roomCharges: queue, webhooks: queue }),
  outlets: z.array(
    z.object({
      id: z.string(),
      propertyId: z.string(),
      name: z.string(),
      type: z.string(),
      accepting: z.boolean(),
      currentOpen: count,
      olderOpen: count,
      ordersInPeriod: count,
      completedValue: z.array(z.object({ currency: z.string(), amountMinor: MoneyMinorSchema })),
    }),
  ),
  integrations: z.array(
    z.object({
      propertyId: z.string(),
      propertyName: z.string(),
      payments: z.string().nullable(),
      roomCharges: z.string().nullable(),
      printing: z.string().nullable(),
      invoicing: z.string(),
      sso: z.boolean(),
    }),
  ),
});
export type SystemOverview = z.infer<typeof SystemOverviewSchema>;
