# Catalog and QR foundations migration

This migration is additive: it creates the `qr_tokens` table plus uniqueness and partial
indexes over existing catalog/cart tables. It does not remove or rename a column.

**Rollback safety:** the previous application image ignores the new table and indexes and
can run against the migrated schema. Rolling the image back is therefore safe without a
database rollback. Before applying this migration to a populated hotel, the pre-deploy
check must confirm there are no duplicate room numbers, table labels, property SKUs,
outlet/dish bindings, translation versions, or multiple open carts per session; otherwise
the unique-index statements will intentionally stop the migration.
