BEGIN;
ALTER TABLE ps_pool_profiles ADD COLUMN digits integer NOT NULL DEFAULT 8
  CHECK (digits IN (4,5,6,7,8,9,10,12));
-- Invalidate open generation forms using the old naming format.
UPDATE ps_pool_profiles SET revision = revision + 1;
ALTER TABLE ps_pool_issues DROP CONSTRAINT ps_pool_issues_reference_check,
  ADD CONSTRAINT ps_pool_issues_reference_check CHECK (
    reference ~ '^[1-9][0-9]+$' AND length(reference) IN (4,5,6,7,8,9,10,12)
  ),
  ADD COLUMN exchanges jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMIT;
