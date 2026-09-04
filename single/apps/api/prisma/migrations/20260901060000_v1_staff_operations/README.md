# Staff operations migration safety

This additive migration creates the property-scoped staff schedule. Existing images ignore the
new table and remain compatible with the migrated database, so an image rollback does not require
a down migration. Retain shift rows as operational/audit evidence. Property, outlet, and user
deletion is restricted while a shift references them; the application deactivates these records
instead of deleting them.
