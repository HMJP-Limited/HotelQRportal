# QR artwork integrity

The approved artwork uses fifteen distinct compositions, captured in renderer revision `649b81b`. The user supplied two Palm Pavilion A5 PDFs: the approved file was generated on 2026-11-15; the drifted file on 2026-11-16. An independent comparison decoded the QR from the approved PDF, rendered the restored source using the same hotel logo, fonts, location and QR value, and compared all 13,099,680 first-page RGB bytes. There were zero differences.

The drift came from a later uniform print-legibility rewrite (`8cf69f0`, subsequently merged with brand work), which enlarged all supporting typography, rearranged text and illustrations, changed logo bounds, and moved/resized QR windows across all templates. The corresponding tests enforced a universal 12-point minimum and 5mm margin on every paper size; those constraints contradicted the approved compositions and could pass while the designs drifted.

The shared renderer now preserves the approved composition, original weight/letter spacing/capitalization, uploaded main/light logos and hotel typography. It outlines text and embeds only validated raster logos; it never fetches remote artwork. Preview, SVG, PNG/JPEG, individual PDF and batch exports all use the same renderer. QR values and active design selections are unchanged.

`single/apps/api/src/admin/fixtures/qr-approved-layouts.json` contains 90 independent SVG fingerprints generated from the archived approved renderer, covering fifteen designs × room/table/outlet × preview/export. Do not regenerate these from the implementation under test. Update approved references only when the user requests a design change. Machine-decoding tests verify all designs and destination types; existing export tests cover 300dpi PNG/JPEG, A4/A5/A6 PDF geometry and actual embedded main/light logo pixels. The shared badge text helper remains separate and unchanged.

Notification Settings uses the portal's paper, wash, ink, border and green action variables, with no separate dark theme or channel-specific backgrounds. Its responsive form layout remains independent of the QR artwork pipeline.
