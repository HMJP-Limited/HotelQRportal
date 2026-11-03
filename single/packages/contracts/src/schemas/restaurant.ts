import { z, partialWithoutDefaults } from '../zod.js';

const CalendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);
const PositiveMoneySchema = z.number().int().positive().max(2_000_000_000);
const OptionalIdSchema = z.string().uuid().nullable().optional();

export const CreateMenuCategorySchema = z.object({
  propertyId: z.string().uuid(),
  parentId: OptionalIdSchema,
  code: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  nameI18n: z
    .record(z.string(), z.string().trim().min(1).max(120))
    .refine((value) => Object.keys(value).length > 0),
  descriptionI18n: z.record(z.string(), z.string().trim().max(500)).nullable().optional(),
  sortOrder: z.number().int().min(-10_000).max(10_000).default(0),
});
export type CreateMenuCategory = z.infer<typeof CreateMenuCategorySchema>;

export const UpdateMenuCategorySchema = partialWithoutDefaults(
  CreateMenuCategorySchema.omit({ propertyId: true }),
)
  .extend({ isActive: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateMenuCategory = z.infer<typeof UpdateMenuCategorySchema>;

export const MergeTablesSchema = z
  .object({
    outletId: z.string().uuid(),
    label: z.string().trim().min(1).max(80),
    tableIds: z.array(z.string().uuid()).min(2).max(20),
  })
  .refine((value) => new Set(value.tableIds).size === value.tableIds.length, {
    path: ['tableIds'],
    message: 'Tables must be unique',
  });
export type MergeTables = z.infer<typeof MergeTablesSchema>;

export const SplitTablesSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type SplitTables = z.infer<typeof SplitTablesSchema>;

export const TransferOrderTableSchema = z.object({
  tableId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});
export type TransferOrderTable = z.infer<typeof TransferOrderTableSchema>;

export const CreateExpenseCategorySchema = z.object({
  propertyId: z.string().uuid(),
  code: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
});
export type CreateExpenseCategory = z.infer<typeof CreateExpenseCategorySchema>;

export const UpdateExpenseCategorySchema = partialWithoutDefaults(
  CreateExpenseCategorySchema.omit({ propertyId: true }),
)
  .extend({ isActive: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateExpenseCategory = z.infer<typeof UpdateExpenseCategorySchema>;

export const CreateSupplierSchema = z.object({
  propertyId: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  contactName: z.string().trim().max(160).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  phone: z.string().trim().min(7).max(32).nullable().optional(),
});
export type CreateSupplier = z.infer<typeof CreateSupplierSchema>;

export const UpdateSupplierSchema = partialWithoutDefaults(
  CreateSupplierSchema.omit({ propertyId: true }),
)
  .extend({ status: z.enum(['active', 'inactive']).optional() })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateSupplier = z.infer<typeof UpdateSupplierSchema>;

export const ExpensePaymentMethodSchema = z.enum(['cash', 'bank', 'card', 'room_charge', 'other']);
export const ExpenseStatusSchema = z.enum(['draft', 'submitted', 'approved', 'rejected', 'voided']);

export const CreateExpenseSchema = z.object({
  propertyId: z.string().uuid(),
  outletId: OptionalIdSchema,
  categoryId: z.string().uuid(),
  supplierId: OptionalIdSchema,
  recurringExpenseId: OptionalIdSchema,
  businessDayId: OptionalIdSchema,
  incurredOn: CalendarDateSchema,
  amountMinor: PositiveMoneySchema,
  currency: CurrencySchema,
  paymentMethod: ExpensePaymentMethodSchema,
  reference: z.string().trim().max(120).nullable().optional(),
  remarks: z.string().trim().min(3).max(1000),
});
export type CreateExpense = z.infer<typeof CreateExpenseSchema>;

export const UpdateExpenseSchema = partialWithoutDefaults(
  z.object(CreateExpenseSchema.shape).omit({ propertyId: true }),
).refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateExpense = z.infer<typeof UpdateExpenseSchema>;

export const DecideExpenseSchema = z.object({
  decision: z.enum(['approve', 'reject', 'void']),
  reason: z.string().trim().min(3).max(500),
});
export type DecideExpense = z.infer<typeof DecideExpenseSchema>;

export const ExpenseRangeSchema = z
  .object({
    propertyId: z.string().uuid(),
    from: CalendarDateSchema,
    to: CalendarDateSchema,
    outletId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    status: ExpenseStatusSchema.optional(),
  })
  .refine((value) => value.from <= value.to, {
    path: ['to'],
    message: 'End date must follow start date',
  });
export type ExpenseRange = z.infer<typeof ExpenseRangeSchema>;

export const CreateRecurringExpenseSchema = z
  .object({
    propertyId: z.string().uuid(),
    outletId: OptionalIdSchema,
    categoryId: z.string().uuid(),
    supplierId: OptionalIdSchema,
    name: z.string().trim().min(1).max(160),
    amountMinor: PositiveMoneySchema,
    currency: CurrencySchema,
    frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
    interval: z.number().int().min(1).max(365).default(1),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    startsOn: CalendarDateSchema,
    endsOn: CalendarDateSchema.nullable().optional(),
    nextDueOn: CalendarDateSchema,
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((value) => !value.endsOn || value.endsOn >= value.startsOn, {
    path: ['endsOn'],
    message: 'End date must follow start date',
  });
export type CreateRecurringExpense = z.infer<typeof CreateRecurringExpenseSchema>;

export const UpdateRecurringExpenseSchema = partialWithoutDefaults(
  z.object(CreateRecurringExpenseSchema.shape).omit({ propertyId: true }),
)
  .extend({ isActive: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateRecurringExpense = z.infer<typeof UpdateRecurringExpenseSchema>;

export const CreateBudgetSchema = z
  .object({
    propertyId: z.string().uuid(),
    outletId: OptionalIdSchema,
    categoryId: OptionalIdSchema,
    name: z.string().trim().min(1).max(160),
    periodStart: CalendarDateSchema,
    periodEnd: CalendarDateSchema,
    amountMinor: PositiveMoneySchema,
    currency: CurrencySchema,
  })
  .refine((value) => value.periodEnd >= value.periodStart, {
    path: ['periodEnd'],
    message: 'Budget end date must follow its start date',
  });
export type CreateBudget = z.infer<typeof CreateBudgetSchema>;

export const UpdateBudgetSchema = partialWithoutDefaults(
  z.object(CreateBudgetSchema.shape).omit({ propertyId: true }),
).refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export type UpdateBudget = z.infer<typeof UpdateBudgetSchema>;

export const OpenBusinessDaySchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  businessDate: CalendarDateSchema,
  openingFloatMinor: z.number().int().nonnegative().max(2_000_000_000),
  currency: CurrencySchema,
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type OpenBusinessDay = z.infer<typeof OpenBusinessDaySchema>;

export const CreateCashMovementSchema = z
  .object({
    type: z.enum(['paid_in', 'paid_out', 'adjustment']),
    direction: z.enum(['in', 'out']).optional(),
    amountMinor: PositiveMoneySchema,
    reason: z.string().trim().min(3).max(500),
    reference: z.string().trim().max(120).nullable().optional(),
  })
  .refine((value) => value.type !== 'adjustment' || value.direction !== undefined, {
    path: ['direction'],
    message: 'Adjustment direction is required',
  });
export type CreateCashMovement = z.infer<typeof CreateCashMovementSchema>;

export const CloseBusinessDaySchema = z.object({
  countedClosingCashMinor: z.number().int().nonnegative().max(2_000_000_000),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CloseBusinessDay = z.infer<typeof CloseBusinessDaySchema>;

export const BusinessDayQuerySchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid().optional(),
  from: CalendarDateSchema.optional(),
  to: CalendarDateSchema.optional(),
  status: z.enum(['open', 'closed']).optional(),
});
export type BusinessDayQuery = z.infer<typeof BusinessDayQuerySchema>;
