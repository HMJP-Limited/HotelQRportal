# Menu product reconciliation

Verified on 3 November 2026 against both supplied CSV/JSON pairs and the Ternopil Dew
property's recorded catalogue. A CSV and its matching JSON represent the same products;
they are not separate batches to add together.

| Source                  | CSV products | JSON products | Recorded products |
| ----------------------- | -----------: | ------------: | ----------------: |
| Red Menu                |           93 |            93 |                93 |
| Blue Menu               |          143 |           143 |               143 |
| Imported total          |          236 |           236 |               236 |
| Other existing products |            — |             — |                 3 |
| Entire catalogue        |            — |             — |               239 |

All 236 source SKUs are present once. No imported products are missing and no recorded
source SKUs are duplicated. The three additional products are **Smoky jollof rice**
(`PERF-JOLLOF`), **Grilled vegetable suya** (`PERF-SUYA`) and **Chilled zobo** (`PERF-ZOBO`).
They remain accessible on **All Products** and **Other Products**.

Every field shared by CSV and JSON agrees. The Red JSON additionally supplies the
`dayparts: ["all_day"]` default, which has no column in its CSV. Headers are not products.
Blue SKU numbering reaches 160 but includes gaps: its actual product count is 143. The two
Oatmeal entries have distinct SKUs (`TDH-BLUE-073` and `TDH-BLUE-121`) and are retained for
admin review. Blank/unphotographed legacy entries have not been invented.

Red has 21 categories and 40 products requiring review; Blue has 17 categories and 37
requiring review. All 239 recorded products have images. Costs and opening quantities
remain for the hotel to supply; grouping does not publish drafts or alter stock, prices,
outlet availability, photos or QR settings.

## Source files and repeatable check

- Red: [CSV](../single/config/hotel/red-menu.csv), [JSON](../single/config/hotel/red-menu.json).
- Blue: [CSV](../single/config/hotel/blue-menu.csv), [JSON](../single/config/hotel/blue-menu.json).

Run the read-only check from `single/`:

```sh
python3 scripts/reconcile-hotel-menu.py
python3 scripts/reconcile-hotel-menu.py --products-json /private/path/products.json
```

The optional export must be a JSON array of this property's menu-item records including
`sku` and `sourceData`. Original import identity is used when an admin has renamed a SKU.
The command compares all CSV fields, rejects duplicate/missing source SKUs, and reports
additional records without modifying the database. Keep production exports outside Git.

## Staff pages

The **Product Catalogue** navigation group provides **All Products**
(`/management/dishes`), **Red Menu** (`/management/catalogue/red`), **Blue Menu**
(`/management/catalogue/blue`) and **Other Products** (`/management/catalogue/other`).
Each page shows the same shared records and existing admin editors, with its own search,
filters, pagination and completion counts. Product provenance keeps an imported product
in its source group after name, SKU or category edits. Older imports fall back to their
Red/Blue SKU prefixes; manual products are available under Other Products.

These pages use the existing admin role and property scope. They do not create separate
stock balances or duplicate the shared catalogue. See the [catalogue guide](shared-product-catalogue.md)
for stock, outlet overrides, publication and image replacement.
