# Product Studio and Bulk Pricing

Staff administrators open **Product Catalogue → All Products**, then **Open Product Studio** on a product. The adjacent **Bulk pricing** view uses the same records and save endpoint.

## Product Studio

- Shared product details, images, modifiers, translations, inventory and audit history are available in one workspace.
- **Outlets & prices** shows assignments, availability, default/custom prices, stock sources, preparation stations, service periods and merchandising settings together.
- Outlet changes remain drafts until their before/after review is published. Unassigning a product retains the binding and its order, promotion and stock history.
- Shared inventory is counted once. Switching to outlet inventory creates an empty balance if necessary; it never transfers stock or changes existing reservation locations.
- Different package sizes remain separate SKUs. This release does not merge or recreate products.

## Bulk Pricing

The desktop matrix compares product rows across outlet columns. Phones show a compact product list with an outlet selector in the same workspace. Search and pagination do not discard drafts.

Individual cells support custom prices or default-price inheritance. Bulk actions affect selected products and assigned outlets in the displayed outlet scope, in the hotel's base currency only. Existing other-currency prices remain visible and independently editable; they cannot inherit a different currency's default.

The review lists direct changes and inherited price changes. Save is atomic across the batch (up to 100 products and 1,000 outlet revision entries). Validation errors and revision conflicts retain the draft; the operator can discard it and load the current data. There is no automatic currency conversion or implicit migration of independent legacy outlet prices.

## Preservation and access

Migration `20261202100000_product_workspace` adds only:

- `menu_items.catalogAssignmentMode`, default `legacy`;
- `menu_items.catalogOutletIds`, default empty;
- `outlet_menu_items.priceSource`, default `legacy`.

Legacy defaults preserve current assignment and pricing behavior. Existing rows, IDs, money fields, service settings, stock balances and order snapshots are not backfilled. Explicit outlet selection is opt-in. Existing custom prices are not replaced when a product default changes.

Shared metadata updates no longer reset outlet availability, station or currency. Old outlet-price APIs mark intentional price edits as custom, and soft-removal advances the binding revision. Selected assignments are enforced in guest menus, cart/order validation and stock reservation.

Only hotel/group administrators with hotel-wide access can write or read product history; manager and outlet-only assignments do not gain broader permissions. Each request resolves the user's hotel scope and verifies every product/outlet belongs to it.

## API and verification

- `PUT /api/v1/admin/product-workspace`: strict validated batch, serializable transaction, product and outlet revisions, before/after audit records. Product-wide price or assignment edits include all existing binding revisions.
- `GET /api/v1/admin/menu-items/:id/history`: the latest 100 product audit events, with private/no-store caching.

Focused integration coverage checks role/tenant isolation, transaction rollback, concurrent edits, inherited/custom/foreign-currency prices, assignment removal and restoration, old API interoperability, inventory reservation preservation and no-op revision behavior. Browser coverage checks draft review, conflicts, scope changes, theme consistency, mobile layouts and accessibility.

For deployment, build on the production composite release, retain branding/recovery patches, back up PostgreSQL, and compare pre-existing catalogue columns before and after the additive migration. Replace API and edge bundles only; guest and data-service containers remain unchanged. Application rollback uses the previous API/edge images with the additive schema retained.
