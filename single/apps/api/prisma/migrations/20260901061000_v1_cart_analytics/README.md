# Cart analytics migration safety

This additive migration timestamps cart creation and indexes property/outlet analytics scans.
Existing images remain compatible because they ignore the new defaulted column. Existing carts use
the migration time as their creation baseline; conversion reporting is exact for carts created
after this migration and explicitly does not claim historical precision before that point.
