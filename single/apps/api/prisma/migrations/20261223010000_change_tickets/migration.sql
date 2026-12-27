CREATE TABLE "change_tickets" (
  id text PRIMARY KEY,
  outlet text NOT NULL,
  "orderId" text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  audit text NOT NULL,
  station text NOT NULL,
  delta jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "claimedBy" text,
  "claimedAt" timestamptz,
  delivery text NOT NULL DEFAULT 'waiting',
  attempt text,
  "ackBy" text,
  "ackAt" timestamptz,
  "remindAt" timestamptz NOT NULL,
  reminders integer NOT NULL DEFAULT 0,
  UNIQUE ("orderId",revision,station)
);
CREATE INDEX "change_tickets_outlet_created" ON change_tickets(outlet,"createdAt");
CREATE INDEX "change_tickets_pending" ON change_tickets("remindAt") WHERE "ackAt" IS NULL;
