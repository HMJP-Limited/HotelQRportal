-- Prevent concurrent duplicate budgets even when optional outlet/category scopes are NULL.
CREATE UNIQUE INDEX "budgets_scope_period_key"
ON "budgets" ("propertyId", "outletId", "categoryId", "periodStart", "periodEnd")
NULLS NOT DISTINCT;
