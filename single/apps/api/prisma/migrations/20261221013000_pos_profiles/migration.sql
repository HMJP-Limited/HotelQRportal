BEGIN;
CREATE TABLE pos_profiles (
  id text PRIMARY KEY,
  "deviceId" text NOT NULL REFERENCES staff_devices(id) ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "pinHash" text NOT NULL,
  "authVersion" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("deviceId", "userId")
);
CREATE TABLE order_comments (
  id text PRIMARY KEY,
  "orderId" text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  "authorId" text NOT NULL,
  author text NOT NULL,
  message text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_comments_history ON order_comments ("orderId", "createdAt");
CREATE TABLE order_links (
  "duplicateId" text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  "originalId" text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  "authorId" text NOT NULL,
  reason text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CHECK ("duplicateId" <> "originalId")
);
CREATE INDEX order_links_original ON order_links ("originalId");
COMMIT;
