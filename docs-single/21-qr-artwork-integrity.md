# QR artwork integrity

The original fifteen approved compositions are captured in renderer revision `649b81b`. They remain unchanged as the catalogue expands to twenty-five designs. The user supplied two Palm Pavilion A5 PDFs: the approved file was generated on 2026-11-15; the drifted file on 2026-11-16. An independent comparison decoded the QR from the approved PDF, rendered the restored source using the same hotel logo, fonts, location and QR value, and compared all 13,099,680 first-page RGB bytes. There were zero differences.

The drift came from a later uniform print-legibility rewrite (`8cf69f0`, subsequently merged with brand work), which enlarged all supporting typography, rearranged text and illustrations, changed logo bounds, and moved/resized QR windows across all templates. The corresponding tests enforced a universal 12-point minimum and 5mm margin on every paper size; those constraints contradicted the approved compositions and could pass while the designs drifted.

The shared renderer now preserves the approved composition, original weight/letter spacing/capitalization, uploaded main/light logos and hotel typography. It outlines text and embeds only validated raster logos; it never fetches remote artwork. Preview, SVG, PNG/JPEG, individual PDF and batch exports all use the same renderer. QR values and active design selections are unchanged.

`single/apps/api/src/admin/fixtures/qr-approved-layouts.json` contains 90 independent SVG fingerprints generated from the archived approved renderer, covering fifteen designs × room/table/outlet × preview/export. Do not regenerate these from the implementation under test. Update approved references only when the user requests a design change. Machine-decoding tests verify all designs and destination types; existing export tests cover 600dpi PNG/JPEG, 300dpi A4/A5/A6 PDF geometry and actual embedded main/light logo pixels. Staff ID output is preserved and has its own text helper and assets, as described below.

Notification Settings uses the portal's paper, wash, ink, border and green action variables, with no separate dark theme or channel-specific backgrounds. Its responsive form layout remains independent of the QR artwork pipeline.

## Independent printing pipelines

QR cards, staff ID cards and reports own separate rendering modules, schemas/catalogues, text helpers and local font assets:

| Pipeline  | Renderer                                                     | Assets            | Design/settings ownership                                                              |
| --------- | ------------------------------------------------------------ | ----------------- | -------------------------------------------------------------------------------------- |
| QR cards  | `admin/qr-artwork.ts`, `admin/qr-text.ts`, `admin/qr-pdf.ts` | `assets/qr`       | `QrCardDesignSchema`, `QR_CARD_DESIGNS`, property QR design/revision                   |
| Staff IDs | `auth/staff-id-artwork.ts`, `auth/staff-id-text.ts`          | `assets/staff-id` | Independent `StaffIdDesignSchema`, `STAFF_ID_DESIGNS`, issued badge design/orientation |
| Reports   | `reports/report-renderer.ts`                                 | `assets/reports`  | Report formats, immutable snapshots and report schedules/settings                      |

The ID catalogue retains existing design IDs for compatibility but no longer aliases or imports the QR catalogue/schema. Font files are independently versioned copies, not symlinks. A QR font replacement therefore cannot change staff IDs or reports. No renderer imports another pipeline's renderer/text/layout defaults. QR and ID fonts are lazily loaded into feature-local caches; report fonts load inside its PDF operation. Missing or corrupt font assets fail that feature's export request instead of preventing unrelated renderer imports or API startup. Shared third-party infrastructure and the hotel's brand identity do not supply shared print layout settings.

`common/printing-independence.spec.ts` exercises each other pipeline while one renderer and its asset directory are unavailable. It also checks separate schema/object identity, blocks cross-pipeline imports, and compares 60 staff ID SVG outputs with pre-isolation fingerprints. Existing QR fingerprints, scan tests, PDF geometry tests and report format/pagination tests remain in force. The printing-isolation change required no database migration and did not change saved QR selections, issued badges, QR tokens or report schedules. The separate twenty-five-design catalogue extension requires the additive migration below.

## Classic collection: designs 16–25

The following ten designs extend the QR-only catalogue in this order:

| Number | Design                 | ID                       |
| ------ | ---------------------- | ------------------------ |
| 16     | Imperial Crest         | `imperial_crest`         |
| 17     | Porcelain Court        | `porcelain_court`        |
| 18     | Regency Ribbon         | `regency_ribbon`         |
| 19     | Royal Meridian         | `royal_meridian`         |
| 20     | Heritage Ledger        | `heritage_ledger`        |
| 21     | Pearl Salon            | `pearl_salon`            |
| 22     | Botanical Conservatory | `botanical_conservatory` |
| 23     | Grand Colonnade        | `grand_colonnade`        |
| 24     | Onyx Atelier           | `onyx_atelier`           |
| 25     | Silk Residence         | `silk_residence`         |

The first fifteen catalogue entries, saved property default (`signature_evergreen`) and original 90 artwork fingerprints are preserved. Adding options does not activate one: a hotel super admin chooses the active design through the existing revision-checked, audited setting. Existing QR tokens and printed URLs remain valid. Staff ID cards retain their own fifteen-design catalogue, layouts and settings; report printing remains independent.

The new collection retains its approved 420 × 594 artwork coordinate system. The original fifteen retain 420 × 592. Preview and export obtain their geometry from the chosen artwork rather than forcing all compositions into a common aspect ratio. Full-resolution PNG/JPEG output is 4961 × 7016 pixels for the new collection and retains 4961 × 6993 pixels for the original designs, with 600dpi metadata. A4/A5/A6 PDFs keep the same proportional full-sheet placement rule, using the selected design's dimensions. Preview, image, individual PDF and batch PDF paths share the same outlined SVG composition. Preview sample text and QR values intentionally differ from issued location cards; the layout is shared.

### Rollout and verification

Apply `20261116100000_classic_qr_designs` before publishing the updated selector. It adds ten values to the PostgreSQL `QrCardDesign` enum without updating any property or token rows. Do not rewrite an earlier applied migration. Regenerate Prisma Client after updating the schema, including inside the production API image for its target platform. Package the complete migration directory, regenerated contracts, API renderer and QR Admin bundle together.

For the production deployment, retain the release checkout's existing startup/recovery and managed-branding fixes. Capture a database backup and the current service images, environment and mounts; use the existing production release lock and one-shot migration runner. Deploy API before the portal bundle so the selector cannot offer values the API rejects. Guest ordering and all data services do not require recreation for this change.

Before and after rollout, compare saved property QR selections/revisions, QR tokens and staff badge designs. Verify all twenty-five preview renders without changing the live active design. Run persistence and format acceptance against an isolated database; generate live renderer proofs in memory without issuing tokens or orders. Preserve the original fifteen golden comparisons and the approved Palm Pavilion PDF pixel comparison, and verify all sixty existing staff ID layouts plus report exports. New collection tests cover each destination, QR decoding, artwork bounds and shared preview/export composition.

The enum extension is additive and can remain in place during an application rollback. Once a hotel has saved a new design, rollback must retain support for that value; an older API that recognises only the original fifteen cannot read the newly selected setting. Do not silently change the hotel's selection as part of rollback.
