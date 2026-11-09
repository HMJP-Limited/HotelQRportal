# Hotel provisioning

## Ternopil Dew identity

[`hotel-profile.json`](hotel-profile.json) records the hotel name, NGN currency, Nigerian
locale/timezone, booking URL and brand palette verified against the official
[hotel website](https://www.ternopildew.com/) on 29 October 2026. The profile includes
the published Asaba address, telephone, support email, WhatsApp, Instagram, map link,
legal name and source URLs. It does not infer rates, opening hours or tax settings.

```sh
node scripts/configure-hotel-profile.mjs --property-id PROPERTY_UUID
node scripts/configure-hotel-profile.mjs --property-id PROPERTY_UUID --apply
```

Run from `single/` with the built API/contracts dependencies and API environment, or
copy the script and profile into `/app/scripts/` and `/app/config/hotel/` in the API
container as for guest provisioning below. The command validates native property and
brand fields, updates only the explicit property, preserves existing brand metadata,
and audits the change. Public contact/provenance metadata is stored under
`property.branding.hotelProfile`; the existing guest context consumes the supported
name, logo, colours and booking availability. This does not introduce a new contact UI.

The official vector wordmarks and the website's Cormorant Garamond/Inter font assets
are in [`API assets`](../../apps/api/assets/qr/), alongside their font licences. Branding sources are recorded
in the profile. Do not substitute editorial website images for verified room inventory.

## QR display design samples

Fifteen treatments use the real hotel logo and destination QR links: Signature Evergreen,
Ivory Editorial, Midnight Brass, Sage Retreat, Poolside Azure, Champagne Deco, Terracotta
Courtyard, Gallery Minimal, Burgundy Reserve, Asaba Mosaic, Cobalt Atelier, Dew Afterglow,
Rose Quartz, Monochrome Studio and Palm Pavilion.

```sh
node scripts/preview-qr-designs.mjs --manifest /private/path/guest-qr/manifest.json --output /private/path/qr-design-options
```

This uses Playwright Chromium plus the installed API dependencies and fonts. It emits
five room/table PNG pairs, five two-page A6 sample PDFs, room/table comparison images,
and a five-page A4 landscape comparison PDF. Each design uses Room 001 and Restaurant
Table 1. Historical sample fronts measure 105 × 148 mm. `preview-qr-designs-6-10.mjs` generates
the five additional concepts and a combined ten-option comparison. These scripts are
design references; use the API exports for the final full-page production artwork.
All fifteen designs are available through the admin selector; see the
[QR card design guide](../../../docs/qr-card-designs.md). Signature Evergreen is the
default. The active property design drives API and provisioning image/PDF exports
without changing signed QR URLs.

The modern **design references (11–15)** can be generated separately:
Cobalt Atelier, Dew Afterglow, Rose Quartz, Monochrome Studio and Palm Pavilion.

```sh
node scripts/preview-qr-designs-11-15.mjs --manifest /private/path/guest-qr/manifest.json --output /private/path/qr-design-options-11-15
```

These use the bundled hotel wordmarks/fonts and the existing Room 001 and Restaurant
Table 1 links. The script produces room/table comparison images, 4961 × 6993 px PNG
and quality-100 JPEG samples at 600 dpi, and exact A4/A5 sample PDFs. Every PDF page
contains one upright design covering the full page. The combined samples have ten
pages: a separate room and table page for each option. These scripts are references;
all fifteen designs are implemented in the live catalogue. Use admin previews/downloads
for the final shared-renderer artwork. Running reference scripts does not change the
active property design.

## Guest groups and QR cards

[`guest-locations.json`](guest-locations.json) defines five outlet groups with 76
individual destinations. Room numbers are strings, preserving `001`, `002`, and `003`.
Table labels are scoped to their outlet, so each bar can have its own Table 1.

| Group            | Outlet type    | Destinations | Placement  |
| ---------------- | -------------- | -----------: | ---------- |
| Rooms            | In-room dining |     43 rooms | Nightstand |
| Restaurant       | Restaurant     |     5 tables | Table tent |
| Inner Bar        | Lobby bar      |     3 tables | Table tent |
| Outside Pool Bar | Pool bar       |    20 tables | Table tent |
| Pool Bar Inside  | Pool bar       |     5 tables | Table tent |

With built API/contracts packages and the API environment loaded, preview the setup
from `single/` using an explicit property ID:

```sh
node scripts/provision-guest-locations.mjs --property-id PROPERTY_UUID
```

Add `--apply --output /private/path/guest-qr` to create the records and export cards.
PDFs use A4 by default; add `--paper-size a5` for A5 or `--paper-size a6` for A6.
Each location occupies one sheet
with a single upright design covering the page, including table-tent locations. PNG and JPEG faces are
4961 × 6993 px at 600 dpi regardless of the PDF paper choice; SVG is scalable.
The script validates the manifest against the API contracts, creates locations and QR
records in one property-locked transaction, and logs provisioning and QR generation.
Reruns reuse existing outlets, destinations and signed QR references. Conflicting outlet
types, inactive outlets and ambiguous duplicates fail without committing partial data.
Existing location metadata, unrelated outlets and menu assignments are preserved.

For the split Docker deployment, copy the script and manifest into the API container
before running it; a container rebuild/replacement requires repeating these copies:

```sh
docker compose exec -u 0 api mkdir -p /app/scripts /app/config/hotel
docker compose cp scripts/provision-guest-locations.mjs api:/app/scripts/provision-guest-locations.mjs
docker compose cp config/hotel/guest-locations.json api:/app/config/hotel/guest-locations.json
docker compose exec api node /app/scripts/provision-guest-locations.mjs --property-id PROPERTY_UUID
docker compose exec api node /app/scripts/provision-guest-locations.mjs --property-id PROPERTY_UUID --apply --output /tmp/guest-qr
docker compose cp api:/tmp/guest-qr ./guest-qr-export
```

Use the deployment's usual Compose files and environment arguments. Keep exports outside
source control. They contain guest access links, not signing secrets. Each group has a
print-ready PDF plus individual PNG, JPEG and SVG codes; `all-qr-cards.pdf` contains all 76
cards in the requested order, and `locations.csv` and `manifest.json` record mappings.
Regenerating exports preserves printed links. An export failure after the database
transaction can be recovered by rerunning the same command.

The hotel display name appears on printed PDFs. Confirm that name and assign the actual
menu and prices to each new outlet before distributing cards for ordering. This setup
does not copy demo dishes or configure payments/providers.

## Environment setup

Create the production environment file from the repository root:

```sh
./config/hotel/provision.sh
```

The script creates `hotel.env` with generated PostgreSQL, JWT/session/QR signing, guest-PII,
and WAL-G client-side encryption secrets and refuses to overwrite an existing file. Review every `replace-me`
value and add provider credentials before running the local production template:

```sh
docker compose up --build -d
```

For a fleet/canary host, follow [`../fleet/README.md`](../fleet/README.md) and deploy with
both `docker-compose.yml` and `docker-compose.fleet.yml`. The fleet preflight blocks startup
until registry image paths, Portainer/Diun values, and encrypted off-host backup values are
complete.

Database migrations run as a one-shot service and must finish successfully before the API
starts. Keep `hotel.env` readable only by the deployment user, vault its secrets, and keep
it out of source control.

For FIRS e-invoicing, `FIRS_PROVIDER=nibss_ninvoicex` requires the OAuth, business, and
supplier fields listed in `hotel.env.sample` in both provider sandbox and live modes. Use
the NIBSS sandbox endpoints during rehearsal, then replace both endpoints and credentials
with the hotel's provisioned production values. The fleet preflight rejects incomplete or
non-HTTPS provider configuration. `local_sandbox` is deliberately limited to local tests.

Termii production delivery also requires the account-specific HTTPS base URL shown in the
hotel dashboard, an approved sender ID, and the transactional `dnd` channel. Generate a
dedicated VAPID key pair for Web Push, vault the private key, and expose only the public key
to guest browsers. The fleet preflight fails closed when any of these values is missing.

For local development, ports default to guest `3000`, API `3001`, and staff
`3002`. If those ports are occupied, override `HOTELQR_GUEST_PORT`,
`HOTELQR_API_PORT`, and `HOTELQR_STAFF_PORT` when starting Compose.

## Product catalogue

The supplied 93-item Red menu and 143-item Blue menu are kept as matching CSV/JSON pairs in
`red-menu.csv` / `red-menu.json` and `blue-menu.csv` / `blue-menu.json`. The
[reconciliation report](../../../docs/menu-catalogue-reconciliation.md) accounts for all 236
imported products and the three additional existing products. Staff can manage them through
**Product Catalogue → All Products / Red Menu / Blue Menu / Other Products**. Run
`python3 scripts/reconcile-hotel-menu.py` from `single/` to compare the supplied formats again.
Reviewed Red-menu image sources and local WebP packshots are kept in
`product-image-sources.json` and `product-images/`. The shared reference library covers all 239
existing products, including the Blue menu, with source/author/licence metadata and original
illustrations in `product-image-vectors/` for packaging and undefined house specials. See
[shared product catalogue and stock](../../../docs/shared-product-catalogue.md) for the admin
workflow, stock semantics and explicit dry-run/apply importer. Use `--menu blue` to add the
Blue menu. Both imports default to shared drafts; existing SKUs and admin edits are preserved.
Use `scripts/import-product-images.mjs` to preview/apply missing images without replacing existing
photos or changing review/publication, costs, prices or stock. The dashboard offers **Add image** /
**Replace image** with a preview, optional source and shared-outlet updates.

## Admin brand kit

Use **QR Admin → Settings → Logos & Brand Kit** to upload property logos, an icon and a cover image,
edit business identity/colours/typography, and download the complete kit. All fifteen QR
designs use the uploaded logo. See the [brand kit guide](../../../docs/brand-settings.md)
for image specifications and the full workflow. Profile provisioning preserves saved
admin branding on subsequent runs.
