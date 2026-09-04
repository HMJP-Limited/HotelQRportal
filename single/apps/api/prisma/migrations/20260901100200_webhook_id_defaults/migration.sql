-- Outbox triggers create rows outside Prisma, so database-side identifiers are required.
ALTER TABLE "webhook_subscriptions" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;
ALTER TABLE "webhook_events" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;
ALTER TABLE "webhook_deliveries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;
