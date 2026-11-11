# QR card designs

All fifteen designs are implemented. **Signature Evergreen (1)** is the database
and renderer default. The active choice is stored per property, rather than per browser
or QR token. The Hotel Super Admin selects it from the QR Admin portal's top-level
**QR Code Printing** menu (`/settings/qr-designs`). That route also remains the direct
bookmark for design setup. **Logos & Brand Kit** on the page opens the shared branding
settings. The **Design library** tab provides artwork thumbnails, search, active/selected
filters, room/table previews and an enlarged preview panel. **Print & export** groups the
A4/A5/A6 paper sizes, PDF/PNG/JPEG/SVG formats and the handoff to the staff print workspace.
An unsaved selection is clearly separated from the active design and survives tab changes
and failed saves.

The staff portal's **Management → Print QR Cards** is a print workspace. It shows the
approved artwork, prepares cards for all or selected destinations, and exports the print
files. It does not contain a design selector. Staff administrators (`property_admin`)
can read the approved design and print within their authorized scope, but only an
unscoped Hotel Super Admin (`group_admin`) can change the property design. API role and
property checks enforce this independently of the interface.

The admin selector previews room and table cards. Selecting an option is a draft;
**Use selected design** persists it. A conflicting edit returns 409 and refreshes the
saved revision while preserving the user's draft. Changes retain their previous values
in the append-only audit trail. An outlet-scoped administrator may print for that outlet
but cannot change the property design.

| Option      | Design               | ID                     |
| ----------- | -------------------- | ---------------------- |
| 1 (default) | Signature Evergreen  | `signature_evergreen`  |
| 2           | Ivory Editorial      | `ivory_editorial`      |
| 3           | Midnight Brass       | `midnight_brass`       |
| 4           | Sage Retreat         | `sage_retreat`         |
| 5           | Poolside Azure       | `poolside_azure`       |
| 6           | Champagne Deco       | `champagne_deco`       |
| 7           | Terracotta Courtyard | `terracotta_courtyard` |
| 8           | Gallery Minimal      | `gallery_minimal`      |
| 9           | Burgundy Reserve     | `burgundy_reserve`     |
| 10          | Asaba Mosaic         | `asaba_mosaic`         |
| 11          | Cobalt Atelier       | `cobalt_atelier`       |
| 12          | Dew Afterglow        | `dew_afterglow`        |
| 13          | Rose Quartz          | `rose_quartz`          |
| 14          | Monochrome Studio    | `monochrome_studio`    |
| 15          | Palm Pavilion        | `palm_pavilion`        |

## Exports and printing

In the staff print workspace, choose the outlet, destination type and placement, then
prepare a batch of at most 500 locations. Use a selected subset for replacement cards
or larger properties. Review the prepared destination list, approved design and paper
size before downloading. Changing the scope invalidates the prepared batch; changing
paper size or the approved design requires renewed print confirmation. If the Super
Admin changes the design, the next download checks the latest setting before exporting.

PDF, PNG, JPEG and SVG exports share one offline SVG artwork source. Text is outlined using bundled,
licensed Cormorant Garamond and Inter fonts. The print header uses the official Ternopil
Dew TD monogram with a larger, high-contrast name and hotel subtitle; the tiny seal
inscriptions and pale-gold wordmark copy are omitted from these cards. Other properties
use their own name. Neither rendering nor preview fetches remote images,
SVG or fonts. QR artwork retains four clear modules around the code and never overlays
it with a logo. Existing signed QR links and location assignments are unchanged by a
visual design change.

PDF paper is selectable as **A4 (210 × 297 mm, default)**, **A5 (148 × 210 mm)**,
or **A6 (105 × 148 mm)**.
Each location gets one portrait sheet with **one upright design covering the entire page**,
including table-tent locations. There is no duplicated face, fold guide or added white
margin. Artwork scales proportionally to cover A4/A5/A6; matching the slightly different
paper aspect ratios trims less than 1 mm from the artwork's outer edges, preserving the
QR, typography and inset borders. This replaces the previous placement-dependent
custom sizes and the folded two-face layout. Select matching paper in the printer
dialog, print at **actual size / 100%**, and use **borderless printing** for edge-to-edge
output. Use matte stock or a non-glare holder;
verify one physical sample using the intended phones before printing the full run.
PDFs embed 300 dpi artwork at the actual printed face size.

The print layouts are sized for A6 first. All outlined copy, including the hotel name,
subtitle, outlet, instruction, location, context and footer, uses at least **12 pt at A6**
(the normal minimum is approximately **12.75 pt**). A4 and A5 scale that artwork up.
Body text uses Inter Medium and serif headings use Cormorant Garamond Medium. A print
canvas checks the actual glyph bounds after fitting: text must stay at least 5.5 mm
inside the A6 face, must not overlap another text block, and must not enter the QR or
its four-module quiet zone. Oversized or unsupported labels are rejected rather than
silently shrinking, truncating or printing missing-glyph boxes.

Each of the fifteen styles retains its palette and visual direction. Readability changes
include larger sidebar copy, reflowed bottom rows, a separate instruction below option
1's table headline, and ornaments moved away from text. A rendered-colour regression
check requires at least 4.5:1 RGB contrast behind every sampled word, including the new
brand header. This is a digital preflight reference, not a measurement of printed ink.
Printer margins, stock, colour conversion and lighting still require a physical proof.

PNG and JPEG archives contain one face per location at **4961 × 6993 pixels**, tagged
**600 dpi**, independently of PDF paper selection. Images are rendered directly from the
outlined SVG at that resolution, rather than enlarging the old 1680 px PNG. PNG is
lossless; JPEG uses quality 100 with 4:4:4 chroma sampling and an opaque white background.
This is the supported raster export maximum; SVG remains scalable for larger prints.

Export selection preserves the requested card order. Exports require active, unrevoked
records from the selected outlet, reject duplicates, cap selections at 500, bound image
archives to 192 MiB, and allow one export at a time in each API process. The higher archive
limit accommodates a full 43-room JPEG batch; serialization bounds peak native image memory. Busy
requests return 503 with a retry message. Replies use private/no-store caching and name
the applied design in `X-QR-Design` and the attachment filename. Binary downloads use the
same refresh/error handling as JSON requests.

Image ZIP responses stream the first entry header before rendering its image, then send
each image in order with transport backpressure. This avoids holding the whole archive
in memory or waiting for a full gradient-image batch before sending any response data.
The export slot stays reserved until generation completes or cancellation is processed;
disconnects stop remaining image renders. A renderer failure or exceeded payload limit
aborts the stream, and the browser offers no partial download. Buffered service helpers
remain available for non-HTTP callers. The same authorization, audit, selection bounds
and private/no-store headers apply to streamed downloads.

## API

- `GET /api/v1/admin/properties/:id/qr-design` returns `activeDesign` and `revision`.
- `POST /api/v1/admin/properties/:id/qr-design` accepts `design` and `expectedRevision`.
- `GET /api/v1/admin/properties/:id/qr-design/preview?design=...&type=room|table` returns
  clearly marked sample SVG artwork without issuing a guest QR token.
- `GET /api/v1/admin/qr/export?outletId=...&tokenIds=...&format=pdf|png|jpeg|svg&paperSize=a4|a5|a6`
  exports PDF or an image ZIP. `paperSize` defaults to `a4` and controls PDF sheets only.
  Raster dimensions are fixed at maximum resolution; arbitrary width/dpi inputs are rejected.
- `GET /api/v1/admin/qr/pdf?outletId=...&tokenIds=...&paperSize=a4|a5|a6` always returns PDF.
  Both PDF routes report the chosen sheet in `X-QR-Paper-Size` and the filename.

The design IDs, DTOs and OpenAPI contracts live in
[`qr-design.ts`](../single/packages/contracts/src/schemas/qr-design.ts).
The initial migration backfills existing properties to option 1. The extensions to ten and fifteen
add enum values without changing an existing selection, revision, or the default.
Property edits preserve verified identity/contact metadata, and activating a design does
not mutate QR records.

## Verification and release limits

Regression coverage includes default selection, all fifteen designs and each export format,
persistence across service restart, conflicting simultaneous updates, unauthorized and
foreign-scope requests, revoked cards, input validation, atomic audit changes, preview
without token creation, and preservation of signed URLs. See
[`qr-design.integration.spec.ts`](../single/apps/api/src/admin/qr-design.integration.spec.ts),
[`qr-artwork.spec.ts`](../single/apps/api/src/admin/qr-artwork.spec.ts),
[`print legibility checks`](../single/apps/api/src/admin/qr-legibility.spec.ts),
[`HTTP acceptance`](../single/apps/api/scripts/qr-design-http-acceptance.mjs), and
[`browser acceptance`](../single/staff-workspaces-e2e/qr-designs.spec.ts).
The HTTP test requires a disposable loopback database whose name ends in `_tests`, with
migrations applied and the API built. It exercises the actual JWT and role guards in
production configuration with independent test keys, not a guard override.

```sh
cd single
pnpm --filter @hotelqr/contracts build
pnpm --filter @hotelqr/api build
pnpm --filter @hotelqr/api test:unit
pnpm --filter @hotelqr/api test:integration
pnpm --filter @hotelqr/api exec node scripts/qr-design-http-acceptance.mjs
pnpm --filter @hotelqr/staff build
pnpm exec playwright test --config staff-workspaces.playwright.config.ts qr-designs.spec.ts
```

Generate all fifteen A6 review samples and verify actual PDF/image pixels with:

```sh
cd single
pnpm --filter @hotelqr/contracts build
pnpm --filter @hotelqr/api build
pnpm --filter @hotelqr/api exec node scripts/qr-print-proofs.mjs --output /tmp/hotelqr-print-proofs
```

The command measures all 76 configured locations, exports A4/A5/A6 proofs across room,
table, outlet and all four placements, checks one upright face covering every sheet,
and decodes the QR from each PDF's embedded image and from full-resolution PNG/JPEG.
Its `a6` directory contains fifteen individual Room 001 PDFs, a combined fifteen-page
review PDF, and a separate option 1 table proof. Default fixture links use `.invalid`
domains. To render real review links, pass `--input /private/proof-input.json` containing
`brand` and `cards` in the renderer's shapes; the input must include Room 001 and Table 20.
Keep real QR input/output outside the repository. Generated PDFs, images and raw logs
are review artifacts and must not be committed.

On 29 October 2026, independent ZXing decoding passed for 120 final-renderer PNGs and
120 PDF pages covering all ten designs, all three destination types and all four
placements. All 150 PDF faces, including both faces of folded tents, decoded to the
expected destination URL. The original five designs retained identical SVG and PNG
hashes. The extension passed 100 API unit tests, 119 integration tests, real-guard HTTP
acceptance, and ten desktop/mobile browser checks across the staff and owner selectors.
A physical printer/stock check remains separate.

On 31 October 2026, the A4/A5 and high-resolution export change passed 100 API unit
tests, 120 integration tests, twelve desktop/mobile browser checks, and real-guard HTTP
acceptance including simultaneous export rejection/recovery. Independent ZXing decoding
passed for 40 full-resolution PNG/JPEG images and 100 PDF faces on 80 A4/A5 pages across
all ten designs. JPEG checks also verified 4:4:4 sampling and quality-100 quantization;
both image formats reported 4961 × 6993 px and 600 dpi. PDF dimensions, placement order,
opposing tent faces, and the four print placements were checked from the rendered files.
Full 43-room batches also completed for PNG, JPEG and A4 PDF. The busiest design's JPEG
archive was approximately 146 MiB. Isolated tests with two CPUs, a 1 GiB memory limit
and swap disabled peaked at approximately 759 MiB for JPEG and 359 MiB for PDF. PDF
images are embedded as each card is added, releasing decoded page pixels before the
next card rather than retaining the full batch until the final save.

The subsequent single-design correction on 31 October passed 31 artwork checks and
twelve desktop/mobile browser checks. Independent decoding of 80 A4/A5 pages across
all ten designs and four placements found exactly one upright QR per page, with the
expected destination URL and no added white page margin. PDF content checks confirm
one image, no fold-guide stroke, and an upright image transform covering the page.
The packaged API also exported 43 full-page A4 cards within a 1 GiB, swap-disabled,
two-CPU container, peaking at approximately 393 MiB; each page had one image and no fold guide.
The earlier folded-face counts above describe the previous layout, which is no longer
used by PDF downloads.

The fifteen-design extension passed 135 API unit tests, 125 integration tests and twelve
desktop/mobile browser checks. Real-guard HTTP acceptance covers saving options 11–15,
previews and PDF/PNG/JPEG/SVG downloads, including one-image A4/A5 PDF pages. Independent
ZXing decoding passed for 30 new 600 dpi PNG/JPEG samples and 150 full-page PDFs across
all fifteen designs, both paper sizes, room/table/outlet destinations and all four print
placements. Each PDF page decoded to exactly one upright QR with the expected URL and
no added white margin. Designs 1–10 retained identical SVG and PNG hashes.
The streaming follow-up passed six archive unit checks and all 126 integration tests,
including export-slot release after cancellation. A real local HTTP request received its
ZIP header in 40 ms before image rendering completed, and the complete JPEG archive
passed independent parsing and metadata checks. The original buffered gradient-image
batch took 124 seconds in the bounded test; progressive delivery avoids that initial
wait for download data.
In the final packaged image, the full 43-room gradient JPEG pack began streaming in
230 ms, completed with all 43 entries, and peaked at approximately 617 MiB in the
1 GiB, swap-disabled test container.

The A6 extension on 3 November 2026 adds exact **105 × 148 mm** portrait sheets to
both PDF routes, the admin download selector and the provisioning script. A4 remains
the default, and raster export dimensions are unchanged. Independent ZXing decoding
passed for 75 A6 pages across all fifteen designs, room/table/outlet destinations and
all four print placements. Every page contained one upright QR with the expected URL
and no added white page margin.
The extension also passed fifteen A6 artwork checks, all 24 QR design integration
checks, real-guard HTTP acceptance for both PDF routes and all supported sheet sizes,
and desktop/mobile paper-selection and download checks. The first integration run
hit four export-test timeouts during competing builds; the complete rerun passed with
a 120-second test budget for full-resolution exports.

The 3 November print-legibility revision passed 46 geometry, contrast and preview
checks across all 76 configured locations and a generic outlet, plus the existing 62
native artwork checks. All outlined text stays above 12 pt at A6, and rendered text
contrast meets the 4.5:1 digital preflight threshold. The 24 QR integration checks,
real-guard HTTP acceptance and ten desktop/mobile admin/download checks also passed.
The shared outlining helper retains the existing staff ID artwork behavior.

The repeatable proof run measured 10,707 text runs across all fifteen styles and 76
locations plus the generic outlet: the minimum was 12.76 pt at A6 with at least 5.85 mm
of text inset on that face. Independent PDFium/ZXing checks passed for 225 rendered
A4/A5/A6 pages and 30 PNG/JPEG exports. Each page contained one upright QR with the
expected destination. Images retained 4961 × 6993 pixels and 600 dpi; JPEG quantization
and 4:4:4 sampling matched quality 100. The fifteen individual A6 samples matched the
corresponding pages of the combined review PDF, and their ZIP passed integrity checks.

The exact packaged API completed a full 43-room gradient JPEG archive and A4 PDF
inside a two-CPU container with a 1 GiB memory limit and swap disabled. The process
peaked at approximately 621 MiB; the JPEG archive was approximately 127 MiB and began
streaming in 284 ms. The PDF contained 43 upright full-page designs without fold guides.

This feature's functional checks do **not** certify the whole HotelQR installation for
production. Security patch updates on 29 October reduced the production dependency audit from 50
findings to three (Zod, plus node-forge/deepmerge in mobile tooling), with no critical
findings remaining. The API bounds request nesting, collection length and total node
count before Zod parsing, and caps validation-error details to mitigate oversized-input
resource exhaustion. This mitigation does not make the Zod 3 audit finding disappear;
the remaining findings require a supported dependency migration or upstream resolution
and a passing release audit. fflate is pinned to patched 0.8.3, and the deployed runtime
patches include Next.js, Fastify, Nest/Fastify, Engine.IO and their affected dependencies. The migrated server also retains development-mode signing
configuration to preserve existing QR and encrypted MFA data. A controlled production
key/configuration migration, menus/prices and the platform's existing release gates
remain required before claiming an approved guest launch. Do not rotate keys casually:
existing QR links, sessions and encrypted authenticators depend on them.

The fresh production-dependency audit on 31 October reports 18 findings (seven high,
seven moderate, four low, zero critical). API paths include the existing Zod finding
and moderate glob/minimatch findings under OpenTelemetry; the remaining paths involve
mobile tooling. No advisory path includes the added Sharp encoder. These platform
findings remain unresolved; the format/printing checks above are not a passing platform
security release gate.

## Deployment and rollback

The 3 November A6 rollout used a scoped overlay on the current API and edge images
because the shared workspace contained separate, unapplied feature migrations.
Guarded syntax-tree edits extended only the deployed paper-size schema, dimensions and
download menu; the API contract description was updated too. Browser asset references
were versioned and their integrity hashes regenerated. The packaged renderer, export
services and authentication guards retained their deployed SHA-256 hashes. Native PDF
checks and desktop/mobile download checks passed against that exact package. The rollout
preserved every QR record and saved design/revision, and required no database migration.
The maintained source supports A6 in subsequent normal builds.

The print-legibility rollout on the same date replaced only the artwork and shared text
modules in an overlay on the current API image, adding the cropped monogram and the
bundled Medium display font. The deployed PDF generator, export/authentication services,
API environment, QR records and saved design/revision values were preserved. Readiness
passed and the public admin settings endpoint continued rejecting unauthenticated access.
The native 43-room batch checks ran against that exact image before release. No database
migration, guest application or edge restart was required.

Build the normal API/edge images so native SVG rendering and licensed assets are packaged
for the target operating system. The API package allowlist includes `dist`, `prisma` and
`assets`, excluding private environment and source files. Run the image's renderer smoke
check before restarting services. Back up the database and tag the previous API/edge
images, apply migrations, then recreate only API and edge using the deployment's usual
Compose overlay. Verify readiness, public authentication rejection and unchanged guest
QR resolution. Keep the previous images until acceptance is complete.

Before rolling back, use the current admin API to change any property using a design
unsupported by the target application to a supported option (for example, change options
11–15 before reverting to a ten-design image, or 6–15 before a five-design image). Older Prisma
clients cannot read the new enum values. Then use the saved API/edge images and leave
the enum and columns in place. No QR records need to be deleted or rotated. Existing
printouts continue to resolve regardless of which design is active.

## Admin branding

All layouts use the primary/light logos saved in **QR Admin → Settings → Logos & Brand Kit**.
The [brand kit guide](brand-settings.md) covers file sizes, typography, colours, uploads and
ZIP downloads. Uploading a logo updates new previews and exports without changing signed
QR links, the active design or the one-full-page-design PDF layout.
