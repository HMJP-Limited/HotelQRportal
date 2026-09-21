-- RESTRO parity: table combinations/transfers, menu categories, expense control,
-- budgets, and business-day cash closeout. Monetary values remain integer minor units.

CREATE TABLE "menu_categories" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "parentId" TEXT,
  "code" TEXT NOT NULL,
  "nameI18n" JSONB NOT NULL,
  "descriptionI18n" JSONB,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "menu_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "menu_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "menu_categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "menu_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "menu_categories_code_nonempty" CHECK (length(btrim("code")) > 0),
  CONSTRAINT "menu_categories_not_self_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id")
);
CREATE UNIQUE INDEX "menu_categories_propertyId_code_key" ON "menu_categories"("propertyId", "code");
CREATE INDEX "menu_categories_propertyId_parentId_sortOrder_idx" ON "menu_categories"("propertyId", "parentId", "sortOrder");

ALTER TABLE "menu_items" ADD COLUMN "categoryId" TEXT;
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "menu_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "menu_items_propertyId_categoryId_isActive_idx" ON "menu_items"("propertyId", "categoryId", "isActive");

CREATE TABLE "table_merges" (
  "id" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dissolvedBy" TEXT,
  "dissolvedAt" TIMESTAMP(3),
  "dissolvedReason" TEXT,
  CONSTRAINT "table_merges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "table_merges_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "table_merges_status_check" CHECK ("status" IN ('active', 'dissolved')),
  CONSTRAINT "table_merges_label_nonempty" CHECK (length(btrim("label")) > 0),
  CONSTRAINT "table_merges_dissolution_check" CHECK (("status" = 'active' AND "dissolvedAt" IS NULL AND "dissolvedBy" IS NULL) OR ("status" = 'dissolved' AND "dissolvedAt" IS NOT NULL AND "dissolvedBy" IS NOT NULL))
);
CREATE INDEX "table_merges_outletId_status_idx" ON "table_merges"("outletId", "status");
CREATE UNIQUE INDEX "table_merges_active_label_key" ON "table_merges"("outletId", lower("label")) WHERE "status" = 'active';

CREATE TABLE "table_merge_members" (
  "id" TEXT NOT NULL,
  "tableMergeId" TEXT NOT NULL,
  "tableId" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  CONSTRAINT "table_merge_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "table_merge_members_tableMergeId_fkey" FOREIGN KEY ("tableMergeId") REFERENCES "table_merges"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "table_merge_members_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "table_merge_members_tableMergeId_tableId_key" ON "table_merge_members"("tableMergeId", "tableId");
CREATE INDEX "table_merge_members_tableId_leftAt_idx" ON "table_merge_members"("tableId", "leftAt");
CREATE UNIQUE INDEX "table_merge_members_one_active_membership" ON "table_merge_members"("tableId") WHERE "leftAt" IS NULL;

CREATE TABLE "order_location_events" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "fromTableId" TEXT,
  "toTableId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_location_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_location_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_location_events_fromTableId_fkey" FOREIGN KEY ("fromTableId") REFERENCES "tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_location_events_toTableId_fkey" FOREIGN KEY ("toTableId") REFERENCES "tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_location_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_location_events_reason_nonempty" CHECK (length(btrim("reason")) >= 3),
  CONSTRAINT "order_location_events_changed" CHECK ("fromTableId" IS NULL OR "fromTableId" <> "toTableId")
);
CREATE INDEX "order_location_events_orderId_createdAt_idx" ON "order_location_events"("orderId", "createdAt");

CREATE TABLE "expense_categories" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expense_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expense_categories_code_nonempty" CHECK (length(btrim("code")) > 0),
  CONSTRAINT "expense_categories_name_nonempty" CHECK (length(btrim("name")) > 0)
);
CREATE UNIQUE INDEX "expense_categories_propertyId_code_key" ON "expense_categories"("propertyId", "code");
CREATE INDEX "expense_categories_propertyId_isActive_idx" ON "expense_categories"("propertyId", "isActive");

CREATE TABLE "suppliers" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contactName" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "suppliers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "suppliers_status_check" CHECK ("status" IN ('active', 'inactive')),
  CONSTRAINT "suppliers_name_nonempty" CHECK (length(btrim("name")) > 0)
);
CREATE UNIQUE INDEX "suppliers_propertyId_name_key" ON "suppliers"("propertyId", "name");
CREATE INDEX "suppliers_propertyId_status_idx" ON "suppliers"("propertyId", "status");

CREATE TABLE "recurring_expenses" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT,
  "categoryId" TEXT NOT NULL,
  "supplierId" TEXT,
  "name" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "frequency" TEXT NOT NULL,
  "interval" INTEGER NOT NULL DEFAULT 1,
  "dayOfMonth" INTEGER,
  "startsOn" DATE NOT NULL,
  "endsOn" DATE,
  "nextDueOn" DATE NOT NULL,
  "remarks" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurring_expenses_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_expenses_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_expenses_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_expenses_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_expenses_amount_positive" CHECK ("amountMinor" > 0),
  CONSTRAINT "recurring_expenses_interval_positive" CHECK ("interval" > 0),
  CONSTRAINT "recurring_expenses_frequency_check" CHECK ("frequency" IN ('daily', 'weekly', 'monthly', 'yearly')),
  CONSTRAINT "recurring_expenses_day_check" CHECK ("dayOfMonth" IS NULL OR "dayOfMonth" BETWEEN 1 AND 31),
  CONSTRAINT "recurring_expenses_date_check" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn")
);
CREATE INDEX "recurring_expenses_propertyId_isActive_nextDueOn_idx" ON "recurring_expenses"("propertyId", "isActive", "nextDueOn");

CREATE TABLE "budgets" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT,
  "categoryId" TEXT,
  "name" TEXT NOT NULL,
  "periodStart" DATE NOT NULL,
  "periodEnd" DATE NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "budgets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "budgets_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "budgets_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "budgets_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "budgets_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "budgets_amount_positive" CHECK ("amountMinor" > 0),
  CONSTRAINT "budgets_date_check" CHECK ("periodEnd" >= "periodStart")
);
CREATE INDEX "budgets_propertyId_periodStart_periodEnd_idx" ON "budgets"("propertyId", "periodStart", "periodEnd");

CREATE TABLE "business_days" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "businessDate" DATE NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "status" TEXT NOT NULL DEFAULT 'open',
  "openingFloatMinor" INTEGER NOT NULL,
  "openedBy" TEXT NOT NULL,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "openingNotes" TEXT,
  "expectedClosingCashMinor" INTEGER,
  "countedClosingCashMinor" INTEGER,
  "varianceMinor" INTEGER,
  "closedBy" TEXT,
  "closedAt" TIMESTAMP(3),
  "closingNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "business_days_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "business_days_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_days_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_days_openedBy_fkey" FOREIGN KEY ("openedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_days_closedBy_fkey" FOREIGN KEY ("closedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "business_days_status_check" CHECK ("status" IN ('open', 'closed')),
  CONSTRAINT "business_days_opening_nonnegative" CHECK ("openingFloatMinor" >= 0),
  CONSTRAINT "business_days_counted_nonnegative" CHECK ("countedClosingCashMinor" IS NULL OR "countedClosingCashMinor" >= 0),
  CONSTRAINT "business_days_close_check" CHECK (("status" = 'open' AND "closedAt" IS NULL AND "closedBy" IS NULL) OR ("status" = 'closed' AND "closedAt" IS NOT NULL AND "closedBy" IS NOT NULL AND "expectedClosingCashMinor" IS NOT NULL AND "countedClosingCashMinor" IS NOT NULL AND "varianceMinor" IS NOT NULL))
);
CREATE UNIQUE INDEX "business_days_outletId_businessDate_key" ON "business_days"("outletId", "businessDate");
CREATE INDEX "business_days_propertyId_status_businessDate_idx" ON "business_days"("propertyId", "status", "businessDate");
CREATE UNIQUE INDEX "business_days_one_open_per_outlet" ON "business_days"("outletId") WHERE "status" = 'open';

CREATE TABLE "expenses" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT,
  "categoryId" TEXT NOT NULL,
  "supplierId" TEXT,
  "recurringExpenseId" TEXT,
  "recurringOccurrenceOn" DATE,
  "businessDayId" TEXT,
  "incurredOn" DATE NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "paymentMethod" TEXT NOT NULL,
  "reference" TEXT,
  "remarks" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "createdBy" TEXT NOT NULL,
  "submittedBy" TEXT,
  "submittedAt" TIMESTAMP(3),
  "decidedBy" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expenses_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "recurring_expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "business_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_submittedBy_fkey" FOREIGN KEY ("submittedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_decidedBy_fkey" FOREIGN KEY ("decidedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "expenses_amount_positive" CHECK ("amountMinor" > 0),
  CONSTRAINT "expenses_payment_method_check" CHECK ("paymentMethod" IN ('cash', 'bank', 'card', 'room_charge', 'other')),
  CONSTRAINT "expenses_status_check" CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'voided')),
  CONSTRAINT "expenses_remarks_nonempty" CHECK (length(btrim("remarks")) >= 3)
);
CREATE INDEX "expenses_propertyId_incurredOn_status_idx" ON "expenses"("propertyId", "incurredOn", "status");
CREATE INDEX "expenses_outletId_incurredOn_idx" ON "expenses"("outletId", "incurredOn");
CREATE UNIQUE INDEX "expenses_recurringExpenseId_recurringOccurrenceOn_key" ON "expenses"("recurringExpenseId", "recurringOccurrenceOn");

CREATE TABLE "cash_movements" (
  "id" TEXT NOT NULL,
  "businessDayId" TEXT NOT NULL,
  "orderId" TEXT,
  "expenseId" TEXT,
  "type" TEXT NOT NULL,
  "signedAmountMinor" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "reference" TEXT,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_movements_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "business_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_amount_nonzero" CHECK ("signedAmountMinor" <> 0),
  CONSTRAINT "cash_movements_type_check" CHECK ("type" IN ('cash_sale', 'cash_refund', 'cash_expense', 'paid_in', 'paid_out', 'adjustment')),
  CONSTRAINT "cash_movements_reason_nonempty" CHECK (length(btrim("reason")) >= 3)
);
CREATE UNIQUE INDEX "cash_movements_expenseId_key" ON "cash_movements"("expenseId");
CREATE INDEX "cash_movements_businessDayId_createdAt_idx" ON "cash_movements"("businessDayId", "createdAt");
CREATE INDEX "cash_movements_orderId_idx" ON "cash_movements"("orderId");

CREATE OR REPLACE FUNCTION hotelqr_reject_immutable_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER order_location_events_reject_update_delete
BEFORE UPDATE OR DELETE ON "order_location_events"
FOR EACH ROW EXECUTE FUNCTION hotelqr_reject_immutable_ledger_mutation();
CREATE TRIGGER order_location_events_reject_truncate
BEFORE TRUNCATE ON "order_location_events"
FOR EACH STATEMENT EXECUTE FUNCTION hotelqr_reject_immutable_ledger_mutation();

CREATE TRIGGER cash_movements_reject_update_delete
BEFORE UPDATE OR DELETE ON "cash_movements"
FOR EACH ROW EXECUTE FUNCTION hotelqr_reject_immutable_ledger_mutation();
CREATE TRIGGER cash_movements_reject_truncate
BEFORE TRUNCATE ON "cash_movements"
FOR EACH STATEMENT EXECUTE FUNCTION hotelqr_reject_immutable_ledger_mutation();
