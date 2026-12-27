CREATE TABLE transaction_policy (
  "propertyId" text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings) = 'object'),
  "updatedBy" text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE transaction_reviews (
  id text PRIMARY KEY,
  "orderId" text NOT NULL REFERENCES orders(id),
  "outletId" text NOT NULL REFERENCES outlets(id),
  "requestedBy" text NOT NULL,
  action text NOT NULL CHECK(action IN ('cancel','correction')),
  revision integer NOT NULL,
  payload jsonb NOT NULL,
  "amountMinor" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  "reviewerId" text CHECK("reviewerId" <> "requestedBy"),
  decision text,
  "decidedAt" timestamptz
);
CREATE UNIQUE INDEX transaction_review_pending ON transaction_reviews ("orderId") WHERE status='pending';
CREATE INDEX transaction_review_outlet ON transaction_reviews ("outletId",status,"createdAt");
