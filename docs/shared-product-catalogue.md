# Shared product catalogue and stock

The Staff Portal’s **Product Catalogue → All Products** (`/management/dishes`) maintains one
product record per property/SKU. Admins can update the name, description, category, brand,
pack/serving size, alcohol classification, cost price, default selling price, preparation station,
stock unit, review notes, publication state and image. A blank cost stays unknown; zero is an
explicit zero cost. Money is validated and stored in integer minor units.

The **Product Catalogue** navigation group also provides separate **Red Menu**, **Blue Menu**
and **Other Products** pages, with group counts, search, filters and pagination. The Red and Blue
pages use immutable import provenance, so changing a SKU or category preserves menu membership.
Manual products remain accessible on All Products and Other Products. Every page edits the same
shared records. The [source reconciliation](menu-catalogue-reconciliation.md) confirms 93 Red +
143 Blue + 3 pre-existing products = 239 recorded products, with no missing or duplicated source SKUs.

The library follows the active staff portal theme on desktop, tablet and phone. Product records
separate identification, pricing, stock and publication state. Search includes names, descriptions,
SKU, brand, serving size, category and tags; category/outlet filters and sorting work across the
whole selected group before pagination. Product editors group details, pricing/outlet scope,
stock defaults, publication and dietary/allergen information. Image, stock, outlet override and
translation workflows use focused panels. Translation drafts survive language switching, and
saved versions remain visible in the history. Failed saves retain inputs; offline writes are paused.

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

Each row offers **Add image** or **Replace image**. Choose a file, check the preview and selected
filename, optionally enter its source page, then select **Save image**. Choosing a replacement
clears the previous source link so a hotel photo is not attributed to the old reference source.
One saved image updates every assigned outlet. Revision checks protect concurrent admin edits.

`single/config/hotel/product-image-sources.json` records source pages, reference titles and hashes.
These are product reference photos and do not establish the hotel’s pack volume or stock variant.
The reference library covers 239 existing products, including every Red- and Blue-menu SKU. It
combines brand/retailer photos, attributed Wikimedia Commons food photos, category references for
unverified legacy names, and original illustrations for two packaging entries and two undefined
house specials. Prepared dishes are references, rather than photographs of the hotel's servings.
Original vector sources are in `product-image-vectors/`. Existing photos are preserved by the
missing-image importer. Do not infer
product identity, allergen absence, cost, stock quantity or local packaging from a reference image.

The manifest records source pages, original image URLs, authors, licences, reference type and
normalized hashes. Public source credits are generated into the API's bundled assets and linked
from guest menu/item pages at `/api/v1/catalog/images/credits`:

```sh
node scripts/build-product-image-credits.mjs
node scripts/import-product-images.mjs --property-id PROPERTY_UUID --guest-origin https://order.example.com
node scripts/import-product-images.mjs --property-id PROPERTY_UUID --guest-origin https://order.example.com --apply
```

The first import previews and rolls back its transaction. Applying fills only empty image slots,
validates local WebP bytes/hashes and records image-source audits. It preserves existing images,
names, prices, costs, outlet settings, stock and review/publication state. It does not download
arbitrary URLs or execute metadata. Repeated runs preserve admin replacements.

## Red- and Blue-menu imports

`single/config/hotel/red-menu.json` preserves the supplied 93-item dataset and 21 categories.
The importer maps every entry to all active outlets; B/R remains provenance rather than an outlet
assignment. It preserves the 40 review flags and leaves opening quantities and costs unset.
`--publish-ready` publishes only the 53 entries marked ready. Without it every imported entry stays
hidden. Existing SKUs and admin edits are preserved on repeated imports.

`single/config/hotel/blue-menu.json` adds the supplied 143-item dataset and 17 categories.
Its CSV and JSON versions agree on every field. There are 37 review flags and 106 entries
marked ready in the source; the default import keeps all 143 as drafts. Both Oatmeal SKUs
are retained for review. The eight empty legacy rows and nine unphotographed codes are not
invented. Service, packaging and add-on entries remain held for review and do not automatically
add charges to orders. Costs, opening stock and alcohol classification remain
unset for Blue-menu entries; the admin can supply them in the catalogue editor. Blue-menu image
references are included in the shared image library and can be replaced from the dashboard.

Use `--menu blue` for this dataset; omitting `--menu` retains the Red-menu behaviour. Both
datasets use the user's shared, all-outlet catalogue setting; legacy department labels are
provenance rather than outlet restrictions. The admin can restrict an individual product later.

Run from `single` after building contracts/API, using the intended database environment:

```sh
node scripts/import-hotel-menu.mjs --property-id PROPERTY_UUID
node scripts/import-hotel-menu.mjs --property-id PROPERTY_UUID --menu blue
node scripts/import-hotel-menu.mjs --property-id PROPERTY_UUID --menu blue --apply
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
- `staff-workspaces-e2e/catalogue-groups.spec.ts`: source counts, separate pages, group filters,
  pagination, renamed-SKU membership, property isolation, admin access and accessibility.
- `staff-workspaces-e2e/catalogue.spec.ts`: desktop/mobile edits, incomplete-information filters,
  review/publication, outlet settings, stock controls and accessibility.
- `scripts/import-hotel-menu.test.mjs`: preview rollback, combined Red/Blue imports, shared
  outlet bindings, publication/review holds, separate properties and preservation of admin edits.
  Run after migrating a disposable loopback PostgreSQL database whose name ends in `_test` or
  `_tests`: `HOTELQR_IMPORT_TEST_DATABASE_URL=... node --test scripts/import-hotel-menu.test.mjs`.
- `scripts/import-product-images.test.mjs`: validates bytes/hashes before writes, rolls back previews,
  preserves existing admin photos and unrelated fields/stock, isolates properties and supports retries.
  Use the same disposable database guard and run `node --test scripts/import-product-images.test.mjs`.

The existing 15 QR designs and A4/A5 one-design-per-page PDF renderer are unchanged.
