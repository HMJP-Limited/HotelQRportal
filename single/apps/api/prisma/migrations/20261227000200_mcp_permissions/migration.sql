ALTER TABLE mcp_clients ADD COLUMN "blockedTools" text[] NOT NULL DEFAULT '{}';
ALTER TABLE mcp_grants ADD COLUMN "mfaAt" timestamp(3);
