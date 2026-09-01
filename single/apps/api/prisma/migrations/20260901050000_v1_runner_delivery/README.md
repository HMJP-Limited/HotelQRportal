# Runner delivery migration safety

This migration is additive: it adds nullable room/table guidance columns, foreign keys for the
existing nullable order destination identifiers, and the new `delivery_exceptions` table.

The previous application image can run against the migrated schema because it ignores all new
columns and tables. Rollback therefore means redeploying the previous image; no down migration is
required. Do not drop `delivery_exceptions` during an image rollback because it contains immutable
delivery and financial-adjustment evidence. Replacement menu bindings are deletion-restricted once
referenced so their audit relationship cannot be silently broken.
