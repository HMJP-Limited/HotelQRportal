# Commerce integrity migration

This migration is additive for carts and orders and changes SMS consent from a mutable
single row into an append-only register. Before applying it to a pre-existing database,
verify that every `cart_items.outletMenuItemId` and `order_items.outletMenuItemId` resolves
to `outlet_menu_items.id`; the foreign keys intentionally reject orphaned commerce rows.

Rollback is application-first: deploy the prior application, drop the two foreign keys and
the consent history index, recreate the former consent unique index after resolving any
history duplicates, then remove the new nullable/defaulted columns.
