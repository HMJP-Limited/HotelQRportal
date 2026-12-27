-- One register per hotel morning. Updates to a room and its bill commit together.
CREATE TABLE breakfast_register (
  "propertyId" text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  "serviceDate" date NOT NULL,
  "roomId" text NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  "updatedBy" text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("propertyId", "serviceDate", "roomId")
);
CREATE TABLE breakfast_actions (
  "propertyId" text NOT NULL,
  "requestId" text NOT NULL,
  "serviceDate" date NOT NULL,
  "roomId" text NOT NULL,
  "actorId" text NOT NULL,
  fingerprint text NOT NULL,
  "orderId" text UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  PRIMARY KEY ("propertyId", "requestId"),
  FOREIGN KEY ("propertyId","serviceDate","roomId")
    REFERENCES breakfast_register("propertyId","serviceDate","roomId") ON DELETE CASCADE
);
