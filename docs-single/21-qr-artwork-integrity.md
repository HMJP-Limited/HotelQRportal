# QR artwork integrity

The approved artwork uses fifteen distinct compositions, captured in renderer revision `649b81b`. The user supplied two Palm Pavilion A5 PDFs: the approved file was generated on 2026-11-15; the drifted file on 2026-11-16. An independent comparison decoded the QR from the approved PDF, rendered the restored source using the same hotel logo, fonts, location and QR value, and compared all 13,099,680 first-page RGB bytes. There were zero differences.

The drift came from a later uniform print-legibility rewrite (`8cf69f0`, subsequently merged with brand work), which enlarged all supporting typography, rearranged text and illustrations, changed logo bounds, and moved/resized QR windows across all templates. The corresponding tests enforced a universal 12-point minimum and 5mm margin on every paper size; those constraints contradicted the approved compositions and could pass while the designs drifted.

The shared renderer now preserves the approved composition, original weight/letter spacing/capitalization, uploaded main/light logos and hotel typography. It outlines text and embeds only validated raster logos; it never fetches remote artwork. Preview, SVG, PNG/JPEG, individual PDF and batch exports all use the same renderer. QR values and active design selections are unchanged.

`single/apps/api/src/admin/fixtures/qr-approved-layouts.json` contains 90 independent SVG fingerprints generated from the archived approved renderer, covering fifteen designs × room/table/outlet × preview/export. Do not regenerate these from the implementation under test. Update approved references only when the user requests a design change. Machine-decoding tests verify all designs and destination types; existing export tests cover 300dpi PNG/JPEG, A4/A5/A6 PDF geometry and actual embedded main/light logo pixels. Staff ID output is preserved and has its own text helper and assets, as described below.

Notification Settings uses the portal's paper, wash, ink, border and green action variables, with no separate dark theme or channel-specific backgrounds. Its responsive form layout remains independent of the QR artwork pipeline.

## Independent printing pipelines

QR cards, staff ID cards and reports own separate rendering modules, schemas/catalogues, text helpers and local font assets:

| Pipeline  | Renderer                                                     | Assets            | Design/settings ownership                                                              |
| --------- | ------------------------------------------------------------ | ----------------- | -------------------------------------------------------------------------------------- |
| QR cards  | `admin/qr-artwork.ts`, `admin/qr-text.ts`, `admin/qr-pdf.ts` | `assets/qr`       | `QrCardDesignSchema`, `QR_CARD_DESIGNS`, property QR design/revision                   |
| Staff IDs | `auth/staff-id-artwork.ts`, `auth/staff-id-text.ts`          | `assets/staff-id` | Independent `StaffIdDesignSchema`, `STAFF_ID_DESIGNS`, issued badge design/orientation |
| Reports   | `reports/report-renderer.ts`                                 | `assets/reports`  | Report formats, immutable snapshots and report schedules/settings                      |

The ID catalogue retains existing design IDs for compatibility but no longer aliases or imports the QR catalogue/schema. Font files are independently versioned copies, not symlinks. A QR font replacement therefore cannot change staff IDs or reports. No renderer imports another pipeline's renderer/text/layout defaults. QR and ID fonts are lazily loaded into feature-local caches; report fonts load inside its PDF operation. Missing or corrupt font assets fail that feature's export request instead of preventing unrelated renderer imports or API startup. Shared third-party infrastructure and the hotel's brand identity do not supply shared print layout settings.

`common/printing-independence.spec.ts` exercises each other pipeline while one renderer and its asset directory are unavailable. It also checks separate schema/object identity, blocks cross-pipeline imports, and compares 60 staff ID SVG outputs with pre-isolation fingerprints. Existing QR fingerprints, scan tests, PDF geometry tests and report format/pagination tests remain in force. Printing independence requires no database migration and does not change saved QR selections, issued badges, QR tokens or report schedules.
