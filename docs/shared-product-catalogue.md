# Shared product catalogue and stock

The Staff Portal’s **Management → Product Catalogue** (`/management/dishes`) maintains one
product record per property/SKU. Admins can update the name, description, category, brand,
pack/serving size, alcohol classification, cost price, default selling price, preparation station,
stock unit, review notes, publication state and image. A blank cost stays unknown; zero is an
explicit zero cost. Money is validated and stored in integer minor units.

## Outlet access and overrides

Choose **All outlets** or one named outlet on the product. All outlets inherit the default price
and use the shared stock balance unless an admin sets an **Outlet override**. Overrides may set an
outlet-specific selling price and/or an independent stock balance. Clearing the price override
restores inheritance. Changing a shared price preserves explicit overrides. New outlets created
through outlet administration receive all applicable shared catalogue products automatically.

Restricting a product disables its other bindings without deleting historical orders. Guest menus,
item details, cart validation, checkout and delivery substitutions enforce the current restriction
on the server. Existing stock reservations retain their original pool when an override changes.

## Quantities and movements

Stock has **on hand**, **reserved** and **available** quantities (`available = on hand − reserved`).
Opening quantities are not inferred from menu prices or availability. The first receipt enables
quantity tracking; an admin may also enable tracking with a confirmed zero count in the product
editor. When tracking is disabled, quantities do not constrain orders.

- Checkout reserves stock in the order transaction, including competing orders at different outlets.
- Confirmed delivery deducts the reserved units exactly once.
- Cancellation or a full pre-delivery void releases the outstanding reservation.
- Missing/substituted delivery items consume their original reservation as a recorded write-off;
  a replacement reserves its own stock. Recovered stock requires a separate physical return.
- Financial refunds do not imply a physical return. Use **Return to stock** after confirming one.
- Receipts, signed adjustments and returns require a reason and a one-use request identifier.
  Stale revisions fail rather than overwriting another operator’s count. Adjustments cannot remove
  reserved units. PostgreSQL enforces nonnegative balances and an append-only movement ledger.

Independent outlet balances start at zero; enabling an override does not duplicate shared stock.
Record the actual physical allocation with explicit adjustments/receipts, keeping the movement
reasons consistent with the hotel’s stock records. The drawer shows recent movements and open
reservations.

Unfunded card checkouts expire after 30 minutes, with a sweep every minute. A payment in an
unresolved or successful state retains its hold. Expiry and payment initialization share an order
lock, and payment initialization rechecks whether the order is still payable after taking it.
Placed, scheduled paid and partially funded orders are not silently expired.

## Product images

Admins can find an image, choose a JPEG/PNG/WebP, preview it, save its source page, replace it or
remove it. The browser resizes uploads before sending them. The API independently validates and
normalizes still raster images, strips metadata, limits pixel and byte counts and stores an
optimized WebP in PostgreSQL. SVG, animated and malformed uploads are rejected. Public immutable
image URLs contain a content hash; replacements change the URL. The staff dashboard uses the
same-origin image path, and guest cards show the complete packshot rather than cropping bottles.

`single/config/hotel/product-image-sources.json` records source pages, reference titles and hashes.
These are product reference photos and do not establish the hotel’s pack volume or stock variant.
The manifest distinguishes sourced images from entries still awaiting an exact photo. Do not infer
product identity, allergen absence, cost, stock quantity or local packaging from a reference image.

## Red-menu import

`single/config/hotel/red-menu.json` preserves the supplied 93-item dataset and 21 categories.
The importer maps every entry to all active outlets; B/R remains provenance rather than an outlet
assignment. It preserves the 40 review flags and leaves opening quantities and costs unset.
`--publish-ready` publishes only the 53 entries marked ready. Without it every imported entry stays
hidden. Existing SKUs and admin edits are preserved on repeated imports.

Run from `single` after building contracts/API, using the intended database environment:

```sh
node scripts/import-hotel-menu.mjs --property-id PROPERTY_UUID
node scripts/import-hotel-menu.mjs --property-id PROPERTY_UUID --apply --publish-ready \
  --images --guest-origin https://order.example.com
```

The first command validates and rolls back its transaction. The second is an explicit apply.
Neither command executes instructions embedded in the dataset. The import audit records its dataset,
property, outlet assignments and counts. Images are copied from the reviewed local manifest, never
fetched from arbitrary URLs by the running API.

## Validation

- `apps/api/src/catalog/catalog.integration.spec.ts`: shared/inherited prices, exclusive outlet
  access, competing orders, stale edits, receipts, cancellation, fulfillment, independent balances,
  unpaid holds, guest visibility, image handling and ledger immutability.
- `apps/api/scripts/catalog-http-acceptance.mjs`: real JWT and role/property checks, product edits,
  stock replay protection and public normalized images against an isolated test database.
- `staff-workspaces-e2e/catalogue.spec.ts`: desktop/mobile edits, incomplete-information filters,
  review/publication, outlet settings, stock controls and accessibility.

The existing 15 QR designs and A4/A5 one-design-per-page PDF renderer are unchanged.
