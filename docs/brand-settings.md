# Hotel brand settings

Hotel super administrators use **QR Admin → Settings → Logos & Brand Kit** (`/settings/brand`) to maintain
one brand kit for the property. The page requires a Hotel Super Admin account. The brand API
continues to support property-wide `property_admin` and `group_admin` assignments, including an owner's other properties in the same group. Ordinary staff,
foreign-property admins and outlet-only admins cannot read or change this kit.

## Included in the kit

- Logo for light backgrounds, light/white logo for dark backgrounds, square app icon, dedicated favicon and cover photo.
- Display name, tagline, HTTPS website, business email, phone and address.
- Primary, primary text, accent and surface colours, with contrast validation.
- Inter and Cormorant Garamond choices for headings and body text.
- Downloadable ZIP: normalized assets, `brand.json`, CSS tokens and font declarations,
  both bundled font weights and licences, README and an offline HTML brand guide.

The QR Admin page contains preparation, upload, replacement and print instructions. Files are
previews until **Save image** is selected. Identity/colours have a separate save action.
The primary and light QR previews show saved assets. Use **Print QR Cards** to choose
the active layout and export the actual room/table locations.

| Asset        | Recommended pixels | Preparation                                                                       |
| ------------ | ------------------ | --------------------------------------------------------------------------------- |
| Primary logo | 3000 × 1000        | Transparent PNG with dark lettering on light backgrounds; tightly frame the mark. |
| Light logo   | 3000 × 1000        | Transparent PNG with white/light lettering on dark backgrounds.                   |
| Icon         | 1024 × 1024        | Square mark without tiny lettering.                                               |
| Favicon      | 512 × 512          | Simple square symbol for staff/admin browser tabs; the app icon is the fallback.  |
| Cover        | 2400 × 1600        | Landscape hotel photograph with important subjects near the centre.               |

PNG, JPEG and WebP uploads are limited to 5 MiB and 25 megapixels. Animation, SVG and
malformed files are rejected. Export vector originals to PNG before uploading. Square
logos are allowed and fitted without cropping or stretching; icons must be square.
Aim for at least 1200 pixels across for a clear A4 logo. Images are never enlarged.
The server strips metadata, caps dimensions, stores lossless PNG logos/icons and an
optimized WebP cover, and generates content-hashed public URLs. Keep original masters
separately: the downloadable kit contains the normalized files.

## QR and guest behaviour

All 15 QR designs, admin previews, provisioning exports, SVGs, high-resolution PNG/JPEG
ZIPs and A4/A5 PDFs use the saved primary logo. Dark templates use the light variation
when available; otherwise the primary logo receives a white backing. A light variation
is used only when a primary logo exists. Without a primary logo, the hotel name is
rendered. Bundled Ternopil artwork no longer overrides the uploaded identity.

The QR renderer embeds validated local raster bytes and bundled outlined fonts. It does
not fetch a logo URL while rendering or execute uploaded SVG. An existing external logo
link must be uploaded into the kit to become an embedded print asset. Legacy hotel
settings cannot replace a managed asset URL; use Brand Settings to replace/remove it.
Profile provisioning preserves saved admin branding on subsequent runs.

QR layouts keep their individual colour palettes. The existing ten guest ordering layouts
and browser-only design previews are retained. Guest menus using hotel colours use the
brand palette; preset colour mode keeps the chosen design palette. Cover images and
logos remain shared across the guest layouts. Saved typography and display name are used by the guest experience and
QR artwork. The guest browser/PWA title, icon and manifest use the saved kit. A session's
manifest is private and varies by cookie, so one hotel's metadata is not cached for another.

Brand edits do not select a different QR design or change signed location URLs. Existing
printouts and files keep their old artwork; download new artwork after changing a logo.
Each PDF page remains one full-page upright design, including table-tent locations.
Print A4/A5 at 100%, use borderless printing to cover the edges and scan a sample before
distribution. PNG/JPEG exports retain 4961 × 6993 pixels at 600 dpi.

## Persistence and operations

Migration `20261103190000_brand_assets` adds `properties.brandRevision` and `brand_assets`.
Images live in PostgreSQL with the property foreign key and are included in database
backups. The tenant Prisma middleware scopes this model. Update, replace and remove
operations lock the property, require the expected revision and audit the change in the
same transaction. A stale edit receives HTTP 409. The legacy general-settings path also
increments/checks the brand revision.

API routes:

- `GET` / `PUT /api/v1/admin/properties/:propertyId/brand`
- `POST` / `DELETE /api/v1/admin/properties/:propertyId/brand/assets/:kind`
- `GET /api/v1/admin/properties/:propertyId/brand/kit`
- `GET /api/v1/brand-assets/:propertyId/:kind/:hash.png` (or `.webp` for covers)

Public assets contain only normalized raster bytes, with immutable cache headers and
`nosniff`. Replacements change the URL; an obsolete uncached hash returns 404. Asset
upload routes alone allow a 7 MiB JSON body to carry 5 MiB of base64-decoded image data;
ordinary API request limits stay unchanged. Uploads and kit downloads are rate limited.

Validation is covered by `brand.integration.spec.ts`, `qr-branding.spec.ts`, the existing
QR artwork/PDF regression suite, `scripts/brand-http-acceptance.mjs` and desktop/mobile
`brand-settings.spec.ts`. Run HTTP/database acceptance against an isolated database
whose name ends in `_test` or `_tests`; never point acceptance tests at production.

## Authentication branding and staff handoff

All 12 staff authentication themes, MFA enrollment/challenge/recovery, activation/reset,
setup handoff and SSO callback use the shared managed-logo renderer. Graphite and the
owner's dark identity panels select the light logo; light surfaces select the primary logo.
A primary logo gets a white backing when a dark variation is missing. Missing/broken
images fall back to a saved icon and then hotel initials, without blocking authentication.
Staff and QR Admin browser favicons use the dedicated favicon or the square brand icon;
Apple touch icons use the square icon. Managed logo URLs stay on the portal's own origin.

`GET /api/v1/auth/branding` returns only display name, revision and managed asset paths.
It uses the same explicit-property/single-hotel owner boundary as public auth-theme selection;
a shared deployment without a bound property never selects an arbitrary hotel's assets.
The full brand kit, private identity contacts, edits and ZIP download remain authenticated.

The staff navigation no longer contains Brand Settings. Existing `/management/brand`
bookmarks display the QR Admin handoff, and staff QR printing links to that handoff.
General Settings links to Logos & Brand Kit instead of exposing duplicate image URL/colour
editors. The managed kit is maintained only in QR Admin.

Migration `20261109060000_auth_brand_favicon` expands the existing brand asset kind
constraint for `favicon`; it does not replace or remove existing artwork or settings.
