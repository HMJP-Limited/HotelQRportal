CREATE TABLE "manager_action_requests" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedBy" TEXT NOT NULL,
  "approvedBy" TEXT,
  "approvalReason" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "executionError" TEXT,
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMPTZ,
  "executedAt" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "manager_action_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "manager_action_requests_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT
);

CREATE UNIQUE INDEX "manager_action_requests_idempotencyKey_key"
  ON "manager_action_requests"("idempotencyKey");
CREATE INDEX "manager_action_requests_propertyId_status_requestedAt_idx"
  ON "manager_action_requests"("propertyId", "status", "requestedAt");
